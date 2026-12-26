from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models import User
from app.schemas import (
    AuthStatusResponse,
    ChangePasswordRequest,
    LoginRequest,
    SetupRequest,
    TokenResponse,
    UserRead,
)
from app.services.audit import log_change
from app.services.auth import create_access_token, get_current_user, hash_password, verify_password

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/status", response_model=AuthStatusResponse)
def auth_status(db: Session = Depends(get_db)) -> AuthStatusResponse:
    needs_setup = settings.auth_enabled and db.query(User).count() == 0
    return AuthStatusResponse(auth_enabled=settings.auth_enabled, needs_setup=needs_setup)


@router.post("/setup", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def initial_setup(payload: SetupRequest, db: Session = Depends(get_db)) -> TokenResponse:
    if not settings.auth_enabled:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Authentication is disabled.")
    if db.query(User).count() > 0:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Initial setup has already been completed.",
        )
    username = payload.username.strip().lower()
    if len(username) < 3:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Username must be at least 3 characters.")
    email = payload.email.strip().lower() if payload.email and payload.email.strip() else None
    now = datetime.now(timezone.utc)
    user = User(
        username=username,
        email=email,
        full_name=payload.full_name.strip() if payload.full_name and payload.full_name.strip() else None,
        password_hash=hash_password(payload.password),
        role="admin",
        is_active=True,
        last_login_at=now,
    )
    db.add(user)
    db.flush()
    log_change(db, "create", "user", user.id, f"Completed initial setup with admin '{user.username}'")
    db.commit()
    db.refresh(user)
    token = create_access_token(user)
    return TokenResponse(access_token=token, user=UserRead.model_validate(user))


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)) -> TokenResponse:
    username = payload.username.strip().lower()
    user = db.query(User).filter(User.username == username).first()
    if user is None or not user.is_active or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password.",
        )
    user.last_login_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(user)
    token = create_access_token(user)
    return TokenResponse(access_token=token, user=UserRead.model_validate(user))


@router.get("/me", response_model=UserRead)
def get_me(current_user: User = Depends(get_current_user)) -> UserRead:
    return UserRead.model_validate(current_user)


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    if not settings.auth_enabled or current_user.id == 0:
        raise HTTPException(status_code=400, detail="Password change is unavailable when auth is disabled.")
    user = db.get(User, current_user.id)
    if user is None or not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    user.password_hash = hash_password(payload.new_password)
    log_change(db, "update", "user", user.id, f"User '{user.username}' changed their password")
    db.commit()
    return {"status": "ok"}
