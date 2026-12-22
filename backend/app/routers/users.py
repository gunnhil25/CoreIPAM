from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.schemas import UserCreate, UserRead, UserUpdate
from app.services.audit import log_change
from app.services.auth import hash_password, require_admin

router = APIRouter(prefix="/users", tags=["users"])


def _active_admin_count(db: Session) -> int:
    return db.query(User).filter(User.role == "admin", User.is_active.is_(True)).count()


@router.get("", response_model=list[UserRead])
def list_users(
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[UserRead]:
    return [UserRead.model_validate(u) for u in db.query(User).order_by(User.username).all()]


@router.post("", response_model=UserRead, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: UserCreate,
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> UserRead:
    username = payload.username.strip().lower()
    email = payload.email.strip().lower() if payload.email and payload.email.strip() else None

    if db.query(User).filter(User.username == username).first():
        raise HTTPException(status_code=409, detail=f"Username '{username}' is already taken.")
    if email and db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail=f"Email '{email}' is already in use.")

    user = User(
        username=username,
        email=email,
        full_name=payload.full_name.strip() if payload.full_name and payload.full_name.strip() else None,
        password_hash=hash_password(payload.password),
        role=payload.role,
        is_active=payload.is_active,
    )
    db.add(user)
    db.flush()
    log_change(db, "create", "user", user.id, f"Created user '{user.username}' ({user.role})")
    db.commit()
    db.refresh(user)
    return UserRead.model_validate(user)


@router.put("/{user_id}", response_model=UserRead)
def update_user(
    user_id: int,
    payload: UserUpdate,
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> UserRead:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found.")

    data = payload.model_dump(exclude_unset=True)
    if "email" in data:
        new_email = data["email"].strip().lower() if data["email"] and data["email"].strip() else None
        if new_email and db.query(User).filter(User.email == new_email, User.id != user_id).first():
            raise HTTPException(status_code=409, detail=f"Email '{new_email}' is already in use.")
        data["email"] = new_email

    new_role = data.get("role", user.role)
    new_active = data.get("is_active", user.is_active)
    if user.role == "admin" and user.is_active and (new_role != "admin" or not new_active):
        if _active_admin_count(db) <= 1:
            raise HTTPException(status_code=400, detail="Cannot demote or deactivate the last active admin.")

    if "password" in data and data["password"]:
        user.password_hash = hash_password(data.pop("password"))
    else:
        data.pop("password", None)

    for k, v in data.items():
        setattr(user, k, v)

    log_change(db, "update", "user", user.id, f"Updated user '{user.username}'")
    db.commit()
    db.refresh(user)
    return UserRead.model_validate(user)


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(
    user_id: int,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> None:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found.")
    if current_user.id == user_id:
        raise HTTPException(status_code=400, detail="You cannot delete your own account.")
    if user.role == "admin" and user.is_active and _active_admin_count(db) <= 1:
        raise HTTPException(status_code=400, detail="Cannot delete the last active admin.")
    name = user.username
    db.delete(user)
    log_change(db, "delete", "user", user_id, f"Deleted user '{name}'")
    db.commit()
