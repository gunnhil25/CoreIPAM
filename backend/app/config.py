from __future__ import annotations

import os
import secrets
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


def _default_db_path() -> str:
    env_path = os.getenv("COREIPAM_DB_PATH")
    if env_path:
        return env_path
    if Path("/data").is_dir():
        return "/data/coreipam.db"
    return str(Path(__file__).resolve().parent.parent / "data" / "coreipam.db")


def _default_static_dir() -> str:
    env_dir = os.getenv("COREIPAM_STATIC_DIR")
    if env_dir:
        return env_dir
    local_dist = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
    if local_dist.is_dir():
        return str(local_dist)
    return "/app/static"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="COREIPAM_", case_sensitive=False)

    app_name: str = "CoreIPAM"
    app_version: str = "1.0.0"
    db_path: str = _default_db_path()
    static_dir: str = _default_static_dir()
    auth_enabled: bool = True
    secret_key: str = ""
    token_expire_minutes: int = 60 * 24 * 7


settings = Settings()

_cached_secret: str | None = None


def get_secret_key() -> str:
    global _cached_secret
    if settings.secret_key:
        return settings.secret_key
    if _cached_secret:
        return _cached_secret
    secret_file = Path(settings.db_path).resolve().parent / ".secret_key"
    secret_file.parent.mkdir(parents=True, exist_ok=True)
    if secret_file.is_file():
        val = secret_file.read_text(encoding="utf-8").strip()
        if val:
            _cached_secret = val
            return val
    generated = secrets.token_hex(32)
    secret_file.write_text(generated, encoding="utf-8")
    _cached_secret = generated
    return generated
