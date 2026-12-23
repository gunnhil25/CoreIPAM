from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.services.auth import get_current_user, require_editor
from app.models import Device, Site, WirelessSSID
from app.schemas import WirelessCreate, WirelessRead, WirelessUpdate
from app.services.audit import log_change
from app.routers.options import ensure_option_item

router = APIRouter(prefix="/wireless", tags=["wireless"])


def _to_read(w: WirelessSSID) -> WirelessRead:
    return WirelessRead(
        id=w.id,
        ssid=w.ssid,
        security=w.security,  # type: ignore[arg-type]
        bands=w.bands or [],
        vlan_id=w.vlan_id,
        vlan_name=w.vlan.name if w.vlan else None,
        vlan_tag=w.vlan.vlan_id if w.vlan else None,
        site_id=w.site_id,
        site_name=w.site.name if w.site else None,
        ap_device_ids=[ap.id for ap in w.broadcasting_aps],
        ap_device_names=[ap.name for ap in w.broadcasting_aps],
        hidden=w.hidden,
        notes=w.notes,
        custom_fields=w.custom_fields or {},
    )


def _load(db: Session, ssid_id: int) -> WirelessSSID:
    w = (
        db.query(WirelessSSID)
        .options(joinedload(WirelessSSID.site), joinedload(WirelessSSID.vlan), joinedload(WirelessSSID.broadcasting_aps))
        .filter(WirelessSSID.id == ssid_id)
        .first()
    )
    if not w:
        raise HTTPException(status_code=404, detail="Wireless SSID not found.")
    return w


@router.get("", response_model=list[WirelessRead], dependencies=[Depends(get_current_user)])
def list_wireless(site_id: int | None = Query(default=None), db: Session = Depends(get_db)) -> list[WirelessRead]:
    q = db.query(WirelessSSID).options(
        joinedload(WirelessSSID.site),
        joinedload(WirelessSSID.vlan),
        joinedload(WirelessSSID.broadcasting_aps),
    )
    if site_id is not None:
        q = q.filter(WirelessSSID.site_id == site_id)
    return [_to_read(w) for w in q.order_by(WirelessSSID.ssid).all()]


@router.post("", response_model=WirelessRead, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_editor)])
def create_wireless(payload: WirelessCreate, db: Session = Depends(get_db)) -> WirelessRead:
    if not db.get(Site, payload.site_id):
        raise HTTPException(status_code=404, detail="Site not found.")
    data = payload.model_dump(exclude={"ap_device_ids"})
    data["security"] = data["security"].strip()
    ensure_option_item(db, "wireless_security", data["security"])
    w = WirelessSSID(**data)
    if payload.ap_device_ids:
        w.broadcasting_aps = db.query(Device).filter(Device.id.in_(payload.ap_device_ids)).all()
    db.add(w)
    db.flush()
    log_change(db, "create", "wireless", w.id, f"Created SSID '{w.ssid}'")
    db.commit()
    return _to_read(_load(db, w.id))


@router.put("/{ssid_id}", response_model=WirelessRead, dependencies=[Depends(require_editor)])
def update_wireless(ssid_id: int, payload: WirelessUpdate, db: Session = Depends(get_db)) -> WirelessRead:
    w = db.get(WirelessSSID, ssid_id)
    if not w:
        raise HTTPException(status_code=404, detail="Wireless SSID not found.")
    data = payload.model_dump(exclude_unset=True, exclude={"ap_device_ids"})
    if "security" in data and data["security"] is not None:
        data["security"] = data["security"].strip()
        ensure_option_item(db, "wireless_security", data["security"])
    for k, v in data.items():
        setattr(w, k, v)
    if payload.ap_device_ids is not None:
        w.broadcasting_aps = db.query(Device).filter(Device.id.in_(payload.ap_device_ids)).all()
    log_change(db, "update", "wireless", w.id, f"Updated SSID '{w.ssid}'")
    db.commit()
    return _to_read(_load(db, ssid_id))


@router.delete("/{ssid_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_editor)])
def delete_wireless(ssid_id: int, db: Session = Depends(get_db)) -> None:
    w = db.get(WirelessSSID, ssid_id)
    if not w:
        raise HTTPException(status_code=404, detail="Wireless SSID not found.")
    name = w.ssid
    db.delete(w)
    log_change(db, "delete", "wireless", ssid_id, f"Deleted SSID '{name}'")
    db.commit()
