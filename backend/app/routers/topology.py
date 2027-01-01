from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import TopologyAnnotation, TopologyLayout, TopologyView
from app.schemas import (
    TopologyAnnotationCreate,
    TopologyAnnotationRead,
    TopologyAnnotationUpdate,
    TopologyLayoutSave,
    TopologyMode,
    TopologyResponse,
    TopologyViewCreate,
    TopologyViewRead,
    TopologyViewUpdate,
)
from app.services.audit import log_change
from app.services.auth import get_current_user
from app.services.topology import build_topology

router = APIRouter(prefix="/topology", tags=["topology"])


@router.get("", response_model=TopologyResponse, dependencies=[Depends(get_current_user)])
def get_topology(
    mode: TopologyMode = Query(default="physical"),
    site_id: int | None = Query(default=None),
    vlan_id: int | None = Query(default=None),
    role: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> TopologyResponse:
    return build_topology(db, mode=mode, site_id=site_id, vlan_id=vlan_id, role=role)


@router.put("/layout", dependencies=[Depends(get_current_user)])
def save_topology_layout(payload: TopologyLayoutSave, db: Session = Depends(get_db)) -> dict[str, int]:
    existing_map = {
        row.node_id: row
        for row in db.query(TopologyLayout)
        .filter(
            TopologyLayout.view_mode == payload.mode,
            TopologyLayout.scope_key == payload.scope_key,
        )
        .all()
    }
    for pos in payload.positions:
        existing = existing_map.get(pos.node_id)
        if existing:
            existing.x = pos.x
            existing.y = pos.y
            existing.width = pos.width
            existing.height = pos.height
        else:
            row = TopologyLayout(
                view_mode=payload.mode,
                scope_key=payload.scope_key,
                node_id=pos.node_id,
                x=pos.x,
                y=pos.y,
                width=pos.width,
                height=pos.height,
            )
            db.add(row)
            existing_map[pos.node_id] = row
    db.commit()
    return {"saved": len(payload.positions)}


@router.delete("/layout", dependencies=[Depends(get_current_user)])
def reset_topology_layout(
    mode: TopologyMode = Query(default="physical"),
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


# --- Freeform Annotations (Zones & Sticky Notes) ---
@router.post(
    "/annotations",
    response_model=TopologyAnnotationRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(get_current_user)],
)
def create_annotation(payload: TopologyAnnotationCreate, db: Session = Depends(get_db)) -> TopologyAnnotationRead:
    ann = TopologyAnnotation(**payload.model_dump())
    db.add(ann)
    db.flush()
    log_change(db, "create", "topology_annotation", ann.id, f"Added canvas {ann.kind} '{ann.label}'")
    db.commit()
    db.refresh(ann)
    return TopologyAnnotationRead.model_validate(ann)


@router.put(
    "/annotations/{annotation_id}",
    response_model=TopologyAnnotationRead,
    dependencies=[Depends(get_current_user)],
)
def update_annotation(
    annotation_id: int,
    payload: TopologyAnnotationUpdate,
    db: Session = Depends(get_db),
) -> TopologyAnnotationRead:
    ann = db.get(TopologyAnnotation, annotation_id)
    if not ann:
        raise HTTPException(status_code=404, detail="Annotation not found.")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(ann, k, v)
    db.commit()
    db.refresh(ann)
    return TopologyAnnotationRead.model_validate(ann)


@router.delete(
    "/annotations/{annotation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(get_current_user)],
)
def delete_annotation(annotation_id: int, db: Session = Depends(get_db)) -> None:
    ann = db.get(TopologyAnnotation, annotation_id)
    if not ann:
        raise HTTPException(status_code=404, detail="Annotation not found.")
    label = ann.label
    db.delete(ann)
    log_change(db, "delete", "topology_annotation", annotation_id, f"Deleted canvas annotation '{label}'")
    db.commit()


# --- Saved Named Canvas Views ---
@router.get("/views", response_model=list[TopologyViewRead], dependencies=[Depends(get_current_user)])
def list_topology_views(db: Session = Depends(get_db)) -> list[TopologyViewRead]:
    rows = db.query(TopologyView).order_by(TopologyView.updated_at.desc(), TopologyView.name).all()
    return [TopologyViewRead.model_validate(r) for r in rows]


@router.post(
    "/views",
    response_model=TopologyViewRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(get_current_user)],
)
def create_topology_view(payload: TopologyViewCreate, db: Session = Depends(get_db)) -> TopologyViewRead:
    existing = db.query(TopologyView).filter(TopologyView.name == payload.name).first()
    if existing:
        raise HTTPException(status_code=409, detail=f"Canvas view '{payload.name}' already exists.")
    view = TopologyView(**payload.model_dump())
    db.add(view)
    db.flush()
    log_change(db, "create", "topology_view", view.id, f"Saved canvas view '{view.name}'")
    db.commit()
    db.refresh(view)
    return TopologyViewRead.model_validate(view)


@router.put("/views/{view_id}", response_model=TopologyViewRead, dependencies=[Depends(get_current_user)])
def update_topology_view(
    view_id: int,
    payload: TopologyViewUpdate,
    db: Session = Depends(get_db),
) -> TopologyViewRead:
    view = db.get(TopologyView, view_id)
    if not view:
        raise HTTPException(status_code=404, detail="Canvas view not found.")
    data = payload.model_dump(exclude_unset=True)
    if "name" in data and data["name"] != view.name:
        dup = db.query(TopologyView).filter(TopologyView.name == data["name"]).first()
        if dup:
            raise HTTPException(status_code=409, detail=f"Canvas view '{data['name']}' already exists.")
    for k, v in data.items():
        setattr(view, k, v)
    log_change(db, "update", "topology_view", view.id, f"Updated canvas view '{view.name}'")
    db.commit()
    db.refresh(view)
    return TopologyViewRead.model_validate(view)


@router.delete("/views/{view_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(get_current_user)])
def delete_topology_view(view_id: int, db: Session = Depends(get_db)) -> None:
    view = db.get(TopologyView, view_id)
    if not view:
        raise HTTPException(status_code=404, detail="Canvas view not found.")
    name = view.name
    db.delete(view)
    log_change(db, "delete", "topology_view", view_id, f"Deleted canvas view '{name}'")
    db.commit()
