from __future__ import annotations

import re
import threading
from collections import OrderedDict
from collections.abc import Generator
from pathlib import Path

from fastapi import Depends, Request
from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.config import settings

_MAX_CACHED_ENGINES = 10
_SAFE_WORKSPACE_KEY_RE = re.compile(r"^user_[0-9]+$")
_ENGINE_CACHE_LOCK = threading.Lock()
_ENGINE_CACHE: OrderedDict[str, tuple[Engine, sessionmaker]] = OrderedDict()


def _ensure_db_dir(db_path: str) -> None:
    if db_path and db_path != ":memory:":
        Path(db_path).resolve().parent.mkdir(parents=True, exist_ok=True)


def make_engine(db_path: str | None = None, is_secondary: bool = False) -> Engine:
    path = db_path if db_path is not None else settings.db_path
    _ensure_db_dir(path)
    is_memory = path == ":memory:"
    url = "sqlite:///:memory:" if is_memory else f"sqlite:///{Path(path).resolve().as_posix()}"

    if is_memory:
        pool_kwargs = {"poolclass": StaticPool}
    elif is_secondary:
        pool_kwargs = {"pool_size": 1, "max_overflow": 2}
    else:
        pool_kwargs = {"pool_size": 2, "max_overflow": 3}

    cache_kb = -4000 if is_secondary else -8000

    eng = create_engine(
        url,
        connect_args={"check_same_thread": False, "timeout": 10.0},
        future=True,
        **pool_kwargs,
    )

    @event.listens_for(eng, "connect")
    def _set_sqlite_pragma(dbapi_connection, connection_record) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA busy_timeout=5000")
        cursor.execute("PRAGMA temp_store=MEMORY")
        cursor.execute(f"PRAGMA cache_size={cache_kb}")
        if not is_memory:
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA synchronous=NORMAL")
            cursor.execute("PRAGMA wal_autocheckpoint=1000")
        cursor.close()

    return eng


def _primary_db_path() -> Path:
    return Path(settings.db_path).resolve()


def workspaces_dir() -> Path:
    return _primary_db_path().parent / "workspaces"


def resolve_workspace_db_path(workspace_key: str) -> Path:
    if not workspace_key or workspace_key == "primary":
        return _primary_db_path()
    if not _SAFE_WORKSPACE_KEY_RE.match(workspace_key):
        raise ValueError(f"Invalid workspace key: {workspace_key}")
    ws_root = workspaces_dir().resolve()
    target = (ws_root / f"{workspace_key}.db").resolve()
    if ws_root not in target.parents:
        raise ValueError(f"Invalid workspace path for key: {workspace_key}")
    return target


def get_sessionmaker_for_path(db_path: str | Path, is_secondary: bool = False) -> sessionmaker:
    key = str(Path(db_path).resolve())
    primary_key = str(_primary_db_path())
    with _ENGINE_CACHE_LOCK:
        cached = _ENGINE_CACHE.get(key)
        if cached is not None:
            _ENGINE_CACHE.move_to_end(key)
            return cached[1]

        eng = make_engine(key, is_secondary=is_secondary)
        sm = sessionmaker(bind=eng, autoflush=False, autocommit=False, expire_on_commit=False, future=True)
        _ENGINE_CACHE[key] = (eng, sm)
        _ENGINE_CACHE.move_to_end(key)

        while len(_ENGINE_CACHE) > _MAX_CACHED_ENGINES:
            evict_key = next((k for k in _ENGINE_CACHE.keys() if k != primary_key and k != key), None)
            if evict_key is None:
                break
            evict_eng, _ = _ENGINE_CACHE.pop(evict_key)
            evict_eng.dispose()
        return sm


def dispose_engine_for_path(db_path: str | Path) -> None:
    key = str(Path(db_path).resolve())
    with _ENGINE_CACHE_LOCK:
        entry = _ENGINE_CACHE.pop(key, None)
        if entry is not None:
            entry[0].dispose()


def dispose_all_engines() -> None:
    with _ENGINE_CACHE_LOCK:
        entries = list(_ENGINE_CACHE.values())
        _ENGINE_CACHE.clear()
    for eng, _ in entries:
        eng.dispose()


def ensure_workspace_db(workspace_key: str) -> Path:
    db_path = resolve_workspace_db_path(workspace_key)
    if workspace_key and workspace_key != "primary" and not db_path.exists():
        from app.migrations import run_migrations

        db_path.parent.mkdir(parents=True, exist_ok=True)
        run_migrations(db_path)
    return db_path


def open_auth_session() -> Session:
    sm = get_sessionmaker_for_path(_primary_db_path(), is_secondary=False)
    db = sm()
    db.info["workspace_key"] = "primary"
    return db


def open_workspace_session(workspace_key: str) -> Session:
    effective_key = workspace_key or "primary"
    db_path = ensure_workspace_db(effective_key)
    is_secondary = effective_key != "primary"
    sm = get_sessionmaker_for_path(db_path, is_secondary=is_secondary)
    db = sm()
    db.info["workspace_key"] = effective_key
    return db


engine = make_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False, future=True)


class Base(DeclarativeBase):
    pass


def get_auth_db() -> Generator[Session, None, None]:
    db = open_auth_session()
    try:
        yield db
    finally:
        db.close()


def get_db(
    request: Request,
    auth_db: Session = Depends(get_auth_db),
) -> Generator[Session, None, None]:
    from app.services.auth import resolve_workspace_for_request

    ws_key, target_user_id = resolve_workspace_for_request(request, auth_db)
    ws_db = open_workspace_session(ws_key)
    ws_db.info["workspace_key"] = ws_key
    ws_db.info["workspace_user_id"] = target_user_id
    try:
        yield ws_db
    finally:
        ws_db.close()
