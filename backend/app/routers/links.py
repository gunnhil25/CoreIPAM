from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.services.auth import get_current_user, require_editor
from app.models import Device, Link, VLAN
from app.schemas import LinkCreate, LinkRead, LinkUpdate
from app.services.audit import log_change
from app.routers.options import ensure_option_item

router = APIRouter(prefix="/links", tags=["links"])


def _to_read(lk: Link) -> LinkRead:
    return LinkRead(
        id=lk.id,
        source_device_id=lk.source_device_id,
        source_device_name=lk.source_device.name if lk.source_device else None,
        source_interface=lk.source_interface,
        source_handle=lk.source_handle,  # type: ignore[arg-type]
        target_device_id=lk.target_device_id,
        target_device_name=lk.target_device.name if lk.target_device else None,
        target_interface=lk.target_interface,
        target_handle=lk.target_handle,  # type: ignore[arg-type]
        link_type=lk.link_type,  # type: ignore[arg-type]
        speed=lk.speed,
        untagged_vlan_id=lk.untagged_vlan_id,
        untagged_vlan_name=lk.untagged_vlan.name if lk.untagged_vlan else None,
        tagged_vlan_ids=[v.id for v in lk.tagged_vlans],
        tagged_vlan_tags=[v.vlan_id for v in lk.tagged_vlans],
        notes=lk.notes,
        custom_fields=lk.custom_fields or {},
    )


def _load_link(db: Session, link_id: int) -> Link:
    lk = (
        db.query(Link)
        .options(
            joinedload(Link.source_device),
            joinedload(Link.target_device),
            joinedload(Link.untagged_vlan),
            joinedload(Link.tagged_vlans),
        )
        .filter(Link.id == link_id)
        .first()
    )
    if not lk:
        raise HTTPException(status_code=404, detail="Link not found.")
    return lk


@router.get("", response_model=list[LinkRead], dependencies=[Depends(get_current_user)])
def list_links(db: Session = Depends(get_db)) -> list[LinkRead]:
    rows = (
        db.query(Link)
        .options(
            joinedload(Link.source_device),
            joinedload(Link.target_device),
            joinedload(Link.untagged_vlan),
            joinedload(Link.tagged_vlans),
        )
        .order_by(Link.id)
        .all()
    )
    return [_to_read(lk) for lk in rows]


@router.post("", response_model=LinkRead, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_editor)])
def create_link(payload: LinkCreate, db: Session = Depends(get_db)) -> LinkRead:
    if payload.source_device_id == payload.target_device_id:
        raise HTTPException(status_code=400, detail="Source and target device cannot be the same device.")
    if not db.get(Device, payload.source_device_id) or not db.get(Device, payload.target_device_id):
        raise HTTPException(status_code=404, detail="Source or target device not found.")
    if payload.untagged_vlan_id is not None and not db.get(VLAN, payload.untagged_vlan_id):
        raise HTTPException(status_code=404, detail="Untagged VLAN not found.")
    data = payload.model_dump(exclude={"tagged_vlan_ids"})
    data["link_type"] = data["link_type"].strip()
    ensure_option_item(db, "link_type", data["link_type"])
    lk = Link(**data)
    if payload.tagged_vlan_ids:
        clean_tagged = [vid for vid in dict.fromkeys(payload.tagged_vlan_ids) if vid != payload.untagged_vlan_id]
        lk.tagged_vlans = db.query(VLAN).filter(VLAN.id.in_(clean_tagged)).all() if clean_tagged else []
    db.add(lk)
    db.flush()
    log_change(db, "create", "link", lk.id, f"Created {lk.link_type} link #{lk.id}")
    db.commit()
    return _to_read(_load_link(db, lk.id))


@router.put("/{link_id}", response_model=LinkRead, dependencies=[Depends(require_editor)])
def update_link(link_id: int, payload: LinkUpdate, db: Session = Depends(get_db)) -> LinkRead:
    lk = db.get(Link, link_id)
    if not lk:
        raise HTTPException(status_code=404, detail="Link not found.")
    data = payload.model_dump(exclude_unset=True, exclude={"tagged_vlan_ids"})
    new_src = data.get("source_device_id", lk.source_device_id)
    new_dst = data.get("target_device_id", lk.target_device_id)
    if new_src == new_dst:
        raise HTTPException(status_code=400, detail="Source and target device cannot be the same device.")
    if not db.get(Device, new_src) or not db.get(Device, new_dst):
        raise HTTPException(status_code=404, detail="Source or target device not found.")
    new_untagged = data.get("untagged_vlan_id", lk.untagged_vlan_id)
    if new_untagged is not None and not db.get(VLAN, new_untagged):
        raise HTTPException(status_code=404, detail="Untagged VLAN not found.")
    if "link_type" in data and data["link_type"] is not None:
        data["link_type"] = data["link_type"].strip()
        ensure_option_item(db, "link_type", data["link_type"])
    for k, v in data.items():
        setattr(lk, k, v)
    if payload.tagged_vlan_ids is not None:
        clean_tagged = [vid for vid in dict.fromkeys(payload.tagged_vlan_ids) if vid != lk.untagged_vlan_id]
        lk.tagged_vlans = db.query(VLAN).filter(VLAN.id.in_(clean_tagged)).all() if clean_tagged else []
    elif lk.untagged_vlan_id is not None and lk.tagged_vlans:
        lk.tagged_vlans = [v for v in lk.tagged_vlans if v.id != lk.untagged_vlan_id]
    log_change(db, "update", "link", lk.id, f"Updated link #{lk.id}")
    db.commit()
    return _to_read(_load_link(db, link_id))


@router.delete("/{link_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_editor)])
def delete_link(link_id: int, db: Session = Depends(get_db)) -> None:
    lk = db.get(Link, link_id)
    if not lk:
        raise HTTPException(status_code=404, detail="Link not found.")
    db.delete(lk)
    log_change(db, "delete", "link", link_id, f"Deleted link #{link_id}")
    db.commit()
