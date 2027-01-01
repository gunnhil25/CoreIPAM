from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_auth_db, open_workspace_session
from app.models import AppSetting, User
from app.schemas import (
    AuthStatusResponse,
    ChangePasswordRequest,
    LoginRequest,
    ProfileUpdateRequest,
    RegisterRequest,
    SetupRequest,
    TokenResponse,
    UserRead,
)
from app.services.audit import log_change
from app.services.auth import create_access_token, get_current_user, hash_password, verify_password
from app.services.seed import seed_homelab_data

router = APIRouter(prefix="/auth", tags=["auth"])

SYSTEM_ALLOW_REG_KEY = "_system.allow_self_registration"


def is_self_registration_enabled(db: Session) -> bool:
    row = db.get(AppSetting, SYSTEM_ALLOW_REG_KEY)
    return bool(row and row.value.lower() == "true")


@router.get("/status", response_model=AuthStatusResponse)
def auth_status(db: Session = Depends(get_auth_db)) -> AuthStatusResponse:
    needs_setup = settings.auth_enabled and db.query(User).count() == 0
    allow_reg = settings.auth_enabled and not needs_setup and is_self_registration_enabled(db)
    return AuthStatusResponse(
        auth_enabled=settings.auth_enabled,
        needs_setup=needs_setup,
        allow_registration=allow_reg,
    )


@router.post("/setup", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def initial_setup(payload: SetupRequest, db: Session = Depends(get_auth_db)) -> TokenResponse:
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
        session_version=1,
        workspace_key="primary",
        last_login_at=now,
    )
    db.add(user)
    db.flush()
    log_change(db, "create", "user", user.id, f"Completed initial setup with admin '{user.username}'")
    db.commit()
    db.refresh(user)
    token = create_access_token(user)
    return TokenResponse(access_token=token, user=UserRead.model_validate(user))


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register_account(payload: RegisterRequest, db: Session = Depends(get_auth_db)) -> TokenResponse:
    if not settings.auth_enabled:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Authentication is disabled.")
    if db.query(User).count() == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Complete initial admin setup before registering users.",
        )
    if not is_self_registration_enabled(db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Self-registration is disabled. Ask an administrator to create your account.",
        )
    username = payload.username.strip().lower()
    if len(username) < 3:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Username must be at least 3 characters.")
    email = payload.email.strip().lower() if payload.email and payload.email.strip() else None
    if db.query(User).filter(User.username == username).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Username '{username}' is already taken.")
    if email and db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Email '{email}' is already in use.")

    now = datetime.now(timezone.utc)
    user = User(
        username=username,
        email=email,
        full_name=payload.full_name.strip() if payload.full_name and payload.full_name.strip() else None,
        password_hash=hash_password(payload.password),
        role="user",
        is_active=True,
        session_version=1,
        workspace_key="",
        last_login_at=now,
    )
    db.add(user)
    db.flush()
    user.workspace_key = f"user_{user.id}"
    log_change(db, "create", "user", user.id, f"Registered new user '{user.username}'")
    db.commit()
    db.refresh(user)

    with open_workspace_session(user.workspace_key) as ws_db:
        if payload.seed_mode == "demo":
            seed_homelab_data(ws_db)

    token = create_access_token(user)
    return TokenResponse(access_token=token, user=UserRead.model_validate(user))


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_auth_db)) -> TokenResponse:
    username = payload.username.strip().lower()
    user = db.query(User).filter(User.username == username).first()
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been suspended. Contact an administrator.",
        )
    user.last_login_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(user)
    token = create_access_token(user)
    return TokenResponse(access_token=token, user=UserRead.model_validate(user))


@router.get("/me", response_model=UserRead)
def get_me(current_user: User = Depends(get_current_user)) -> UserRead:
    return UserRead.model_validate(current_user)


@router.put("/me", response_model=UserRead)
def update_me(
    payload: ProfileUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_auth_db),
) -> UserRead:
    if not settings.auth_enabled or current_user.id == 0:
        raise HTTPException(status_code=400, detail="Profile editing is unavailable when auth is disabled.")
    user = db.get(User, current_user.id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found.")

    data = payload.model_dump(exclude_unset=True)
    if "email" in data:
        new_email = data["email"].strip().lower() if data["email"] and data["email"].strip() else None
        if new_email and db.query(User).filter(User.email == new_email, User.id != user.id).first():
            raise HTTPException(status_code=409, detail=f"Email '{new_email}' is already in use.")
        user.email = new_email
    if "full_name" in data:
        user.full_name = data["full_name"].strip() if data["full_name"] and data["full_name"].strip() else None

    log_change(db, "update", "user", user.id, f"User '{user.username}' updated their profile")
    db.commit()
    db.refresh(user)
    return UserRead.model_validate(user)


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_auth_db),
) -> dict:
    if not settings.auth_enabled or current_user.id == 0:
        raise HTTPException(status_code=400, detail="Password change is unavailable when auth is disabled.")
    user = db.get(User, current_user.id)
    if user is None or not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    user.password_hash = hash_password(payload.new_password)
    user.session_version = int(user.session_version or 1) + 1
    log_change(db, "update", "user", user.id, f"User '{user.username}' changed their password")
    db.commit()
    db.refresh(user)
    return {
        "status": "ok",
        "access_token": create_access_token(user),
        "token_type": "bearer",
        "user": UserRead.model_validate(user).model_dump(mode="json"),
    }
