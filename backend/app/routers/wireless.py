from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.services.auth import get_current_user, require_editor
from app.models import Device, Site, VLAN, WirelessSSID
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


def _validate_wireless_refs(
    db: Session,
    site_id: int,
    vlan_id: int | None,
    ap_device_ids: list[int] | None,
) -> list[Device] | None:
    if not db.get(Site, site_id):
        raise HTTPException(status_code=404, detail="Site not found.")
    if vlan_id is not None:
        vlan = db.get(VLAN, vlan_id)
        if not vlan:
            raise HTTPException(status_code=404, detail="VLAN not found.")
        if vlan.site_id != site_id:
            raise HTTPException(status_code=400, detail="SSID and VLAN must belong to the same site.")
    if ap_device_ids is None:
        return None
    if not ap_device_ids:
        return []
    aps = db.query(Device).filter(Device.id.in_(ap_device_ids)).all()
    if any(ap.site_id != site_id for ap in aps):
        raise HTTPException(status_code=400, detail="Broadcasting APs must belong to the same site as the SSID.")
    return aps


@router.post("", response_model=WirelessRead, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_editor)])
def create_wireless(payload: WirelessCreate, db: Session = Depends(get_db)) -> WirelessRead:
    aps = _validate_wireless_refs(db, payload.site_id, payload.vlan_id, payload.ap_device_ids)
    data = payload.model_dump(exclude={"ap_device_ids"})
    data["ssid"] = data["ssid"].strip()
    if not data["ssid"]:
        raise HTTPException(status_code=400, detail="SSID cannot be empty.")
    data["security"] = data["security"].strip()
    ensure_option_item(db, "wireless_security", data["security"])
    w = WirelessSSID(**data)
    if aps:
        w.broadcasting_aps = aps
    db.add(w)
    db.flush()
    log_change(db, "create", "wireless", w.id, f"Created SSID '{w.ssid}'")
    db.commit()
    return _to_read(_load(db, w.id))


@router.put("/{ssid_id}", response_model=WirelessRead, dependencies=[Depends(require_editor)])
def update_wireless(ssid_id: int, payload: WirelessUpdate, db: Session = Depends(get_db)) -> WirelessRead:
    w = db.query(WirelessSSID).options(joinedload(WirelessSSID.broadcasting_aps)).filter(WirelessSSID.id == ssid_id).first()
    if not w:
        raise HTTPException(status_code=404, detail="Wireless SSID not found.")
    data = payload.model_dump(exclude_unset=True, exclude={"ap_device_ids"})
    new_site_id = data.get("site_id", w.site_id)
    new_vlan_id = data.get("vlan_id", w.vlan_id)
    aps = _validate_wireless_refs(db, new_site_id, new_vlan_id, payload.ap_device_ids)
    if "ssid" in data and data["ssid"] is not None:
        data["ssid"] = data["ssid"].strip()
        if not data["ssid"]:
            raise HTTPException(status_code=400, detail="SSID cannot be empty.")
    if "security" in data and data["security"] is not None:
        data["security"] = data["security"].strip()
        ensure_option_item(db, "wireless_security", data["security"])
    for k, v in data.items():
        setattr(w, k, v)
    if aps is not None:
        w.broadcasting_aps = aps
    elif new_site_id != w.site_id:
        w.broadcasting_aps = [ap for ap in w.broadcasting_aps if ap.site_id == new_site_id]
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
