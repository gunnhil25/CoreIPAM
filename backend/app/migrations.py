from __future__ import annotations

import threading
from pathlib import Path

from alembic import command
from alembic.config import Config

from app.config import settings

_MIGRATION_LOCK = threading.Lock()


def run_migrations(db_path: str | Path | None = None) -> None:
    backend_dir = Path(__file__).resolve().parent.parent
    alembic_ini = backend_dir / "alembic.ini"
    with _MIGRATION_LOCK:
        cfg = Config(str(alembic_ini))
        cfg.set_main_option("script_location", str(backend_dir / "alembic"))
        if db_path is not None:
            resolved = Path(db_path).resolve()
            resolved.parent.mkdir(parents=True, exist_ok=True)
            cfg.set_main_option("coreipam.db_url", f"sqlite:///{resolved.as_posix()}")
        command.upgrade(cfg, "head")


def run_all_migrations() -> None:
    run_migrations(settings.db_path)
    ws_dir = Path(settings.db_path).resolve().parent / "workspaces"
    if ws_dir.is_dir():
        for ws_db in sorted(ws_dir.glob("*.db")):
            run_migrations(ws_db)
