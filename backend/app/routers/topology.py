from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.services.auth import get_current_user, require_editor
from app.models import TopologyLayout
from app.schemas import TopologyLayoutSave, TopologyResponse
from app.services.topology import build_topology

router = APIRouter(prefix="/topology", tags=["topology"])


@router.get("", response_model=TopologyResponse, dependencies=[Depends(get_current_user)])
def get_topology(
    mode: Literal["physical", "logical"] = Query(default="physical"),
    site_id: int | None = Query(default=None),
    vlan_id: int | None = Query(default=None),
    role: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> TopologyResponse:
    return build_topology(db, mode=mode, site_id=site_id, vlan_id=vlan_id, role=role)


@router.put("/layout", dependencies=[Depends(require_editor)])
def save_topology_layout(payload: TopologyLayoutSave, db: Session = Depends(get_db)) -> dict[str, int]:
    for pos in payload.positions:
        existing = (
            db.query(TopologyLayout)
            .filter(
                TopologyLayout.view_mode == payload.mode,
                TopologyLayout.scope_key == payload.scope_key,
                TopologyLayout.node_id == pos.node_id,
            )
            .first()
        )
        if existing:
            existing.x = pos.x
            existing.y = pos.y
        else:
            db.add(
                TopologyLayout(
                    view_mode=payload.mode,
                    scope_key=payload.scope_key,
                    node_id=pos.node_id,
                    x=pos.x,
                    y=pos.y,
                )
            )
    db.commit()
    return {"saved": len(payload.positions)}


@router.delete("/layout", dependencies=[Depends(require_editor)])
def reset_topology_layout(
    mode: Literal["physical", "logical"] = Query(default="physical"),
    scope_key: str = Query(...),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    deleted = (
        db.query(TopologyLayout)
        .filter(TopologyLayout.view_mode == mode, TopologyLayout.scope_key == scope_key)
        .delete()
    )
    db.commit()
    return {"deleted": deleted}
