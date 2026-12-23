from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.services.auth import get_current_user, require_editor
from app.models import Device, Site
from app.schemas import DeviceCreate, DeviceRead, DeviceUpdate
from app.services.audit import log_change
from app.services.ipam import normalize_web_url, validate_rack_placement

router = APIRouter(prefix="/devices", tags=["devices"])


def _to_read(db: Session, d: Device) -> DeviceRead:
    parent_name = d.parent_device.name if d.parent_device else None
    child_count = db.query(Device).filter(Device.parent_device_id == d.id).count()
    return DeviceRead(
        id=d.id,
        name=d.name,
        role=d.role,  # type: ignore[arg-type]
        manufacturer=d.manufacturer,
        model=d.model,
        serial_number=d.serial_number,
        site_id=d.site_id,
        rack_id=d.rack_id,
        rack_u_position=d.rack_u_position,
        rack_u_height=d.rack_u_height,
        primary_ip_id=d.primary_ip_id,
        management_url=d.management_url,
        parent_device_id=d.parent_device_id,
        notes=d.notes,
        custom_fields=d.custom_fields or {},
        site_name=d.site.name if d.site else None,
        rack_name=d.rack.name if d.rack else None,
        primary_ip_address=d.primary_ip.ip_address if d.primary_ip else None,
        parent_device_name=parent_name,
        ip_count=len(d.ip_addresses),
        child_count=child_count,
    )


def _load_device(db: Session, device_id: int) -> Device:
    d = (
        db.query(Device)
        .options(
            joinedload(Device.site),
            joinedload(Device.rack),
            joinedload(Device.primary_ip),
            joinedload(Device.ip_addresses),
            joinedload(Device.parent_device),
        )
        .filter(Device.id == device_id)
        .first()
    )
    if not d:
        raise HTTPException(status_code=404, detail="Device not found.")
    return d


@router.get("", response_model=list[DeviceRead], dependencies=[Depends(get_current_user)])
def list_devices(
    site_id: int | None = Query(default=None),
    role: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[DeviceRead]:
    q = db.query(Device).options(
        joinedload(Device.site),
        joinedload(Device.rack),
        joinedload(Device.primary_ip),
        joinedload(Device.ip_addresses),
        joinedload(Device.parent_device),
    )
    if site_id is not None:
        q = q.filter(Device.site_id == site_id)
    if role:
        q = q.filter(Device.role == role)
    return [_to_read(db, d) for d in q.order_by(Device.name).all()]


@router.post("", response_model=DeviceRead, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_editor)])
def create_device(payload: DeviceCreate, db: Session = Depends(get_db)) -> DeviceRead:
    if not db.get(Site, payload.site_id):
        raise HTTPException(status_code=404, detail="Site not found.")
    validate_rack_placement(db, payload.site_id, payload.rack_id, payload.rack_u_position, payload.rack_u_height)
    data = payload.model_dump()
    data["management_url"] = normalize_web_url(data.get("management_url"))
    d = Device(**data)
    db.add(d)
    db.flush()
    log_change(db, "create", "device", d.id, f"Created device '{d.name}' ({d.role})")
    db.commit()
    return _to_read(db, _load_device(db, d.id))


@router.put("/{device_id}", response_model=DeviceRead, dependencies=[Depends(require_editor)])
def update_device(device_id: int, payload: DeviceUpdate, db: Session = Depends(get_db)) -> DeviceRead:
    d = db.get(Device, device_id)
    if not d:
        raise HTTPException(status_code=404, detail="Device not found.")
    data = payload.model_dump(exclude_unset=True)
    if data.get("parent_device_id") == device_id:
        raise HTTPException(status_code=400, detail="A device cannot be its own parent.")
    validate_rack_placement(
        db,
        site_id=data.get("site_id", d.site_id),
        rack_id=data.get("rack_id", d.rack_id),
        u_pos=data.get("rack_u_position", d.rack_u_position),
        u_height=data.get("rack_u_height", d.rack_u_height),
        exclude_device_id=device_id,
    )
    if "management_url" in data:
        data["management_url"] = normalize_web_url(data["management_url"])
    for k, v in data.items():
        setattr(d, k, v)
    log_change(db, "update", "device", d.id, f"Updated device '{d.name}'")
    db.commit()
    return _to_read(db, _load_device(db, device_id))


@router.delete("/{device_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_editor)])
def delete_device(device_id: int, db: Session = Depends(get_db)) -> None:
    d = db.get(Device, device_id)
    if not d:
        raise HTTPException(status_code=404, detail="Device not found.")
    name = d.name
    db.delete(d)
    log_change(db, "delete", "device", device_id, f"Deleted device '{name}'")
    db.commit()
