from __future__ import annotations

import hashlib
import hmac
import secrets
import threading
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.config import get_secret_key, settings
from app.database import get_auth_db
from app.models import User

bearer_scheme = HTTPBearer(auto_error=False)
ALGORITHM = "HS256"
# Cap concurrent scrypt calls (~16 MB each) so login bursts cannot spike LXC RAM
_SCRYPT_SEMAPHORE = threading.Semaphore(2)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    with _SCRYPT_SEMAPHORE:
        dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=32)
    return f"scrypt${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, salt_hex, hash_hex = stored_hash.split("$", 2)
    except ValueError:
        return False
    if scheme != "scrypt":
        return False
    salt = bytes.fromhex(salt_hex)
    expected = bytes.fromhex(hash_hex)
    with _SCRYPT_SEMAPHORE:
        actual = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=32)
    return hmac.compare_digest(actual, expected)


def create_access_token(user: User) -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=settings.token_expire_minutes)
    normalized_role = "admin" if user.role == "admin" else "user"
    payload = {
        "sub": str(user.id),
        "username": user.username,
        "role": normalized_role,
        "sv": int(user.session_version or 1),
        "exp": expire,
    }
    return jwt.encode(payload, get_secret_key(), algorithm=ALGORITHM)


def _synthetic_admin() -> User:
    now = datetime.now(timezone.utc)
    return User(
        id=0,
        username="local-admin",
        email=None,
        full_name="Local Admin (Auth Disabled)",
        password_hash="",
        role="admin",
        is_active=True,
        session_version=1,
        workspace_key="primary",
        last_login_at=now,
        created_at=now,
        updated_at=now,
    )


def authenticate_from_token(token: str | None, auth_db: Session) -> User:
    if not settings.auth_enabled:
        return _synthetic_admin()

    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        payload = jwt.decode(token, get_secret_key(), algorithms=[ALGORITHM])
        user_id = int(payload.get("sub", ""))
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    user = auth_db.get(User, user_id)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account has been suspended.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    token_sv = int(payload.get("sv", 1))
    current_sv = int(user.session_version or 1)
    if token_sv != current_sv:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired or revoked. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    user.role = "admin" if user.role == "admin" else "user"
    return user


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_auth_db),
) -> User:
    token = credentials.credentials if credentials else None
    return authenticate_from_token(token, db)


def resolve_workspace_for_request(request: Request, auth_db: Session) -> tuple[str, int]:
    auth_header = request.headers.get("Authorization", "")
    token: str | None = None
    if auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip() or None

    current_user = authenticate_from_token(token, auth_db)
    raw_ws_uid = (request.headers.get("X-Workspace-User-Id") or "").strip()
    if raw_ws_uid:
        if current_user.role != "admin":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Administrator privileges required to access another user's workspace.",
            )
        try:
            target_id = int(raw_ws_uid)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid X-Workspace-User-Id header.",
            ) from exc

        if target_id == current_user.id:
            return (current_user.workspace_key or "primary", current_user.id)

        target = auth_db.get(User, target_id)
        if target is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Target workspace user not found.",
            )
        ws_key = target.workspace_key or f"user_{target.id}"
        if not target.workspace_key:
            target.workspace_key = ws_key
            auth_db.commit()
        return (ws_key, target.id)

    return (current_user.workspace_key or "primary", current_user.id)


# Temporary alias until Step 2 replaces router imports with get_current_user
require_editor = get_current_user


def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin role required.",
        )
    return user
