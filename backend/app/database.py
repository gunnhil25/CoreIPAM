from __future__ import annotations

from collections.abc import Generator
from pathlib import Path

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.config import settings


def _ensure_db_dir(db_path: str) -> None:
    if db_path and db_path != ":memory:":
        Path(db_path).resolve().parent.mkdir(parents=True, exist_ok=True)


def make_engine(db_path: str | None = None) -> Engine:
    path = db_path if db_path is not None else settings.db_path
    _ensure_db_dir(path)
    is_memory = path == ":memory:"
    url = "sqlite:///:memory:" if is_memory else f"sqlite:///{Path(path).resolve().as_posix()}"

    pool_kwargs = (
        {"poolclass": StaticPool}
        if is_memory
        else {"pool_size": 2, "max_overflow": 3}
    )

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
        cursor.execute("PRAGMA cache_size=-8000")
        if not is_memory:
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA synchronous=NORMAL")
            cursor.execute("PRAGMA wal_autocheckpoint=1000")
        cursor.close()

    return eng


engine = make_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False, future=True)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
