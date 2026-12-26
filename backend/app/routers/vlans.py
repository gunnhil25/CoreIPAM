from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.services.auth import get_current_user, require_editor
from app.models import Site, VLAN, WirelessSSID
from app.schemas import VLANCreate, VLANRead, VLANUpdate
from app.services.audit import log_change

router = APIRouter(prefix="/vlans", tags=["vlans"])


def _to_read(v: VLAN) -> VLANRead:
    return VLANRead(
        id=v.id,
        vlan_id=v.vlan_id,
        name=v.name,
        description=v.description,
        site_id=v.site_id,
        color=v.color,
        custom_fields=v.custom_fields or {},
        site_name=v.site.name if v.site else None,
        subnet_count=len(v.subnets),
    )


@router.get("", response_model=list[VLANRead], dependencies=[Depends(get_current_user)])
def list_vlans(site_id: int | None = Query(default=None), db: Session = Depends(get_db)) -> list[VLANRead]:
    q = db.query(VLAN).options(joinedload(VLAN.site), joinedload(VLAN.subnets))
    if site_id is not None:
        q = q.filter(VLAN.site_id == site_id)
    return [_to_read(v) for v in q.order_by(VLAN.vlan_id).all()]


@router.post("", response_model=VLANRead, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_editor)])
def create_vlan(payload: VLANCreate, db: Session = Depends(get_db)) -> VLANRead:
    if not db.get(Site, payload.site_id):
        raise HTTPException(status_code=404, detail="Site not found.")
    dup = db.query(VLAN).filter(VLAN.site_id == payload.site_id, VLAN.vlan_id == payload.vlan_id).first()
    if dup:
        raise HTTPException(status_code=409, detail=f"VLAN {payload.vlan_id} already exists in this site.")
    v = VLAN(**payload.model_dump())
    db.add(v)
    db.flush()
    log_change(db, "create", "vlan", v.id, f"Created VLAN {v.vlan_id} ({v.name})")
    db.commit()
    v = db.query(VLAN).options(joinedload(VLAN.site), joinedload(VLAN.subnets)).filter(VLAN.id == v.id).one()
    return _to_read(v)


@router.put("/{vlan_pk}", response_model=VLANRead, dependencies=[Depends(require_editor)])
def update_vlan(vlan_pk: int, payload: VLANUpdate, db: Session = Depends(get_db)) -> VLANRead:
    v = db.query(VLAN).options(joinedload(VLAN.subnets)).filter(VLAN.id == vlan_pk).first()
    if not v:
        raise HTTPException(status_code=404, detail="VLAN not found.")
    data = payload.model_dump(exclude_unset=True)
    new_site_id = data.get("site_id", v.site_id)
    if new_site_id != v.site_id:
        if not db.get(Site, new_site_id):
            raise HTTPException(status_code=404, detail="Site not found.")
        ssid_attached = db.query(WirelessSSID.id).filter(WirelessSSID.vlan_id == vlan_pk).first() is not None
        if v.subnets or ssid_attached:
            raise HTTPException(
                status_code=409,
                detail="Cannot move a VLAN to another site while subnets or SSIDs are assigned to it.",
            )
    new_vlan_id = data.get("vlan_id", v.vlan_id)
    dup = db.query(VLAN).filter(VLAN.site_id == new_site_id, VLAN.vlan_id == new_vlan_id, VLAN.id != vlan_pk).first()
    if dup:
        raise HTTPException(status_code=409, detail=f"VLAN {new_vlan_id} already exists in this site.")
    for k, val in data.items():
        setattr(v, k, val)
    log_change(db, "update", "vlan", v.id, f"Updated VLAN {v.vlan_id} ({v.name})")
    db.commit()
    v = db.query(VLAN).options(joinedload(VLAN.site), joinedload(VLAN.subnets)).filter(VLAN.id == vlan_pk).one()
    return _to_read(v)


@router.delete("/{vlan_pk}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_editor)])
def delete_vlan(vlan_pk: int, db: Session = Depends(get_db)) -> None:
    v = db.get(VLAN, vlan_pk)
    if not v:
        raise HTTPException(status_code=404, detail="VLAN not found.")
    label = f"VLAN {v.vlan_id} ({v.name})"
    db.delete(v)
    log_change(db, "delete", "vlan", vlan_pk, f"Deleted {label}")
    db.commit()
