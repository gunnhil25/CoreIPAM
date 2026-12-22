from __future__ import annotations

from sqlalchemy.orm import Session

from app.models import AuditLog


def log_change(db: Session, action: str, entity_type: str, entity_id: int | None, summary: str) -> None:
    db.add(AuditLog(action=action, entity_type=entity_type, entity_id=entity_id, summary=summary))
