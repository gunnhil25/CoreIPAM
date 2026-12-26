from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditLog

AUDIT_RETENTION_LIMIT = 2000
_write_counter = 0


def prune_audit_logs(db: Session, max_rows: int = AUDIT_RETENTION_LIMIT) -> int:
    keep_ids = select(AuditLog.id).order_by(AuditLog.id.desc()).limit(max_rows)
    deleted = (
        db.query(AuditLog)
        .filter(AuditLog.id.notin_(keep_ids))
        .delete(synchronize_session=False)
    )
    return deleted


def log_change(db: Session, action: str, entity_type: str, entity_id: int | None, summary: str) -> None:
    global _write_counter
    db.add(AuditLog(action=action, entity_type=entity_type, entity_id=entity_id, summary=summary))
    _write_counter += 1
    if _write_counter >= 100:
        _write_counter = 0
        prune_audit_logs(db)
