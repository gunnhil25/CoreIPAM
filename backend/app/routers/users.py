from __future__ import annotations

import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.database import get_auth_db, open_workspace_session
from app.models import AppSetting, User
from app.routers.auth import SYSTEM_ALLOW_REG_KEY, is_self_registration_enabled
from app.schemas import (
    AdminResetPasswordRequest,
    RegistrationSettingsPayload,
    UserCreate,
    UserRead,
    UserUpdate,
    WorkspaceResetRequest,
)
from app.services.audit import log_change
from app.services.auth import hash_password, require_admin
from app.services.backup import delete_workspace_storage, export_backup, reset_workspace
from app.services.seed import seed_homelab_data

router = APIRouter(prefix="/users", tags=["users"])


def _active_admin_count(db: Session) -> int:
    return db.query(User).filter(User.role == "admin", User.is_active.is_(True)).count()


@router.get("/settings", response_model=RegistrationSettingsPayload)
def get_registration_settings(
    _: User = Depends(require_admin),
    db: Session = Depends(get_auth_db),
) -> RegistrationSettingsPayload:
    return RegistrationSettingsPayload(allow_registration=is_self_registration_enabled(db))


@router.put("/settings", response_model=RegistrationSettingsPayload)
def update_registration_settings(
    payload: RegistrationSettingsPayload,
    _: User = Depends(require_admin),
    db: Session = Depends(get_auth_db),
) -> RegistrationSettingsPayload:
    val = "true" if payload.allow_registration else "false"
    row = db.get(AppSetting, SYSTEM_ALLOW_REG_KEY)
    if row:
        row.value = val
    else:
        db.add(AppSetting(key=SYSTEM_ALLOW_REG_KEY, value=val))
    log_change(
        db,
        "update",
        "settings",
        None,
        f"Self-registration {'enabled' if payload.allow_registration else 'disabled'}",
    )
    db.commit()
    return RegistrationSettingsPayload(allow_registration=payload.allow_registration)


@router.get("", response_model=list[UserRead])
def list_users(
    _: User = Depends(require_admin),
    db: Session = Depends(get_auth_db),
) -> list[UserRead]:
    return [UserRead.model_validate(u) for u in db.query(User).order_by(User.username).all()]


@router.post("", response_model=UserRead, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: UserCreate,
    _: User = Depends(require_admin),
    db: Session = Depends(get_auth_db),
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
        session_version=1,
        workspace_key="",
    )
    db.add(user)
    db.flush()
    user.workspace_key = f"user_{user.id}"
    log_change(db, "create", "user", user.id, f"Created user '{user.username}' ({user.role})")
    db.commit()
    db.refresh(user)

    with open_workspace_session(user.workspace_key) as ws_db:
        if payload.seed_mode == "demo":
            seed_homelab_data(ws_db)

    return UserRead.model_validate(user)


@router.put("/{user_id}", response_model=UserRead)
def update_user(
    user_id: int,
    payload: UserUpdate,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_auth_db),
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

    if current_user.id == user.id and new_active is False:
        raise HTTPException(status_code=400, detail="You cannot suspend your own active account.")

    if user.role == "admin" and user.is_active and (new_role != "admin" or not new_active):
        if _active_admin_count(db) <= 1:
            raise HTTPException(status_code=400, detail="Cannot demote or deactivate the last active admin.")

    should_revoke = False
    if "role" in data and data["role"] != user.role:
        should_revoke = True
    if "is_active" in data and data["is_active"] is False and user.is_active is True:
        should_revoke = True

    if "password" in data and data["password"]:
        user.password_hash = hash_password(data.pop("password"))
        should_revoke = True
    else:
        data.pop("password", None)

    for k, v in data.items():
        setattr(user, k, v)

    if should_revoke:
        user.session_version = int(user.session_version or 1) + 1

    log_change(db, "update", "user", user.id, f"Updated user '{user.username}'")
    db.commit()
    db.refresh(user)
    return UserRead.model_validate(user)


@router.post("/{user_id}/reset-password")
def admin_reset_user_password(
    user_id: int,
    payload: AdminResetPasswordRequest,
    _: User = Depends(require_admin),
    db: Session = Depends(get_auth_db),
) -> dict[str, str]:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found.")
    user.password_hash = hash_password(payload.new_password)
    user.session_version = int(user.session_version or 1) + 1
    log_change(db, "update", "user", user.id, f"Admin reset password for '{user.username}'")
    db.commit()
    return {"status": "ok"}


@router.post("/{user_id}/reset-workspace")
def admin_reset_user_workspace(
    user_id: int,
    payload: WorkspaceResetRequest,
    _: User = Depends(require_admin),
    db: Session = Depends(get_auth_db),
) -> dict:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found.")
    ws_key = user.workspace_key or f"user_{user.id}"
    if not user.workspace_key:
        user.workspace_key = ws_key
        db.commit()
    with open_workspace_session(ws_key) as ws_db:
        result = reset_workspace(ws_db, mode=payload.mode, create_pre_snapshot=payload.create_pre_snapshot)
    log_change(db, "reset", "user", user.id, f"Admin reset workspace for '{user.username}' ({payload.mode})")
    db.commit()
    return result


@router.get("/{user_id}/export")
def admin_export_user_workspace(
    user_id: int,
    _: User = Depends(require_admin),
    db: Session = Depends(get_auth_db),
) -> Response:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found.")
    ws_key = user.workspace_key or f"user_{user.id}"
    if not user.workspace_key:
        user.workspace_key = ws_key
        db.commit()
    with open_workspace_session(ws_key) as ws_db:
        payload = export_backup(ws_db)
    date_tag = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    filename = f"coreipam_{user.username}_backup_{date_tag}.json"
    return Response(
        content=json.dumps(payload, indent=2),
        media_type="application/json; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(
    user_id: int,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_auth_db),
) -> None:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found.")
    if current_user.id == user_id:
        raise HTTPException(status_code=400, detail="You cannot delete your own account.")
    if user.role == "admin" and user.is_active and _active_admin_count(db) <= 1:
        raise HTTPException(status_code=400, detail="Cannot delete the last active admin.")
    name = user.username
    ws_key = user.workspace_key or f"user_{user.id}"
    db.delete(user)
    log_change(db, "delete", "user", user_id, f"Deleted user '{name}'")
    db.commit()
    delete_workspace_storage(ws_key, auth_db=db)
