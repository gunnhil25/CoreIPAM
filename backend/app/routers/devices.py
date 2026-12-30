from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload, selectinload

from app.database import get_db
from app.services.auth import get_current_user, require_editor
from app.models import Device, DeviceComponent, DeviceRoleOption, IPAddress, Site, StorageDrive, Transaction
from app.routers.options import ensure_option_item
from app.schemas import (
    DeviceCreate,
    DeviceRead,
    DeviceRoleOptionCreate,
    DeviceRoleOptionRead,
    DeviceRoleOptionUpdate,
    DeviceUpdate,
)
from app.services.audit import log_change
from app.services.ipam import normalize_web_url, validate_rack_placement

router = APIRouter(prefix="/devices", tags=["devices"])


def _to_read(
    db: Session,
    d: Device,
    child_count_override: int | None = None,
    component_count_override: int | None = None,
    drive_count_override: int | None = None,
    linked_cost_override: float | None = None,
) -> DeviceRead:
    parent_name = d.parent_device.name if d.parent_device else None
    child_count = (
        child_count_override
        if child_count_override is not None
        else db.query(Device).filter(Device.parent_device_id == d.id).count()
    )
    component_count = (
        component_count_override
        if component_count_override is not None
        else db.query(func.count(DeviceComponent.id)).filter(DeviceComponent.device_id == d.id).scalar() or 0
    )
    drive_count = (
        drive_count_override
        if drive_count_override is not None
        else db.query(func.count(StorageDrive.id)).filter(StorageDrive.device_id == d.id).scalar() or 0
    )
    total_linked_cost = (
        linked_cost_override
        if linked_cost_override is not None
        else float(
            db.query(func.coalesce(func.sum(Transaction.cost), 0.0))
            .filter(Transaction.linked_device_id == d.id)
            .scalar()
            or 0.0
        )
    )
    return DeviceRead(
        id=d.id,
        name=d.name,
        role=d.role,  # type: ignore[arg-type]
        manufacturer=d.manufacturer,
        model=d.model,
        serial_number=d.serial_number,
        mac_address=d.mac_address,
        site_id=d.site_id,
        rack_id=d.rack_id,
        rack_u_position=d.rack_u_position,
        rack_u_height=d.rack_u_height,
        primary_ip_id=d.primary_ip_id,
        management_url=d.management_url,
        parent_device_id=d.parent_device_id,
        color=d.color,
        notes=d.notes,
        custom_fields=d.custom_fields or {},
        status=d.status or "Active",
        hardware_type=d.hardware_type,
        os=d.os,
        location=d.location,
        hardware_tracked=bool(d.hardware_tracked),
        hardware_sort_order=d.hardware_sort_order or 0,
        site_name=d.site.name if d.site else None,
        rack_name=d.rack.name if d.rack else None,
        primary_ip_address=d.primary_ip.ip_address if d.primary_ip else None,
        parent_device_name=parent_name,
        ip_count=len(d.ip_addresses),
        child_count=child_count,
        component_count=component_count,
        drive_count=drive_count,
        total_linked_cost=total_linked_cost,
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


def _ensure_role_option(db: Session, role_name: str) -> None:
    cleaned = role_name.strip()
    if not cleaned:
        return
    exists = db.query(DeviceRoleOption).filter(DeviceRoleOption.name == cleaned).first()
    if not exists:
        db.add(DeviceRoleOption(name=cleaned))


# --- Device Role Options CRUD ---
@router.get("/roles", response_model=list[DeviceRoleOptionRead], dependencies=[Depends(get_current_user)])
def list_device_roles(db: Session = Depends(get_db)) -> list[DeviceRoleOptionRead]:
    rows = db.query(DeviceRoleOption).order_by(DeviceRoleOption.name).all()
    return [DeviceRoleOptionRead.model_validate(r) for r in rows]


@router.post(
    "/roles",
    response_model=DeviceRoleOptionRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_editor)],
)
def create_device_role(payload: DeviceRoleOptionCreate, db: Session = Depends(get_db)) -> DeviceRoleOptionRead:
    cleaned = payload.name.strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="Role name cannot be empty.")
    dup = db.query(DeviceRoleOption).filter(DeviceRoleOption.name == cleaned).first()
    if dup:
        raise HTTPException(status_code=409, detail=f"Role '{cleaned}' already exists.")
    role_opt = DeviceRoleOption(name=cleaned)
    db.add(role_opt)
    db.flush()
    log_change(db, "create", "device_role", role_opt.id, f"Added device role '{cleaned}'")
    db.commit()
    db.refresh(role_opt)
    return DeviceRoleOptionRead.model_validate(role_opt)


@router.put("/roles/{role_id}", response_model=DeviceRoleOptionRead, dependencies=[Depends(require_editor)])
def update_device_role(
    role_id: int,
    payload: DeviceRoleOptionUpdate,
    db: Session = Depends(get_db),
) -> DeviceRoleOptionRead:
    role_opt = db.get(DeviceRoleOption, role_id)
    if not role_opt:
        raise HTTPException(status_code=404, detail="Device role not found.")
    cleaned = payload.name.strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="Role name cannot be empty.")
    if cleaned != role_opt.name:
        dup = db.query(DeviceRoleOption).filter(DeviceRoleOption.name == cleaned).first()
        if dup:
            raise HTTPException(status_code=409, detail=f"Role '{cleaned}' already exists.")
        old_name = role_opt.name
        role_opt.name = cleaned
        # Keep existing devices with the old role name in sync
        db.query(Device).filter(Device.role == old_name).update({Device.role: cleaned})
        log_change(db, "update", "device_role", role_opt.id, f"Renamed device role '{old_name}' → '{cleaned}'")
    db.commit()
    db.refresh(role_opt)
    return DeviceRoleOptionRead.model_validate(role_opt)


@router.delete("/roles/{role_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_editor)])
def delete_device_role(role_id: int, db: Session = Depends(get_db)) -> None:
    role_opt = db.get(DeviceRoleOption, role_id)
    if not role_opt:
        raise HTTPException(status_code=404, detail="Device role not found.")
    name = role_opt.name
    db.delete(role_opt)
    log_change(db, "delete", "device_role", role_id, f"Deleted device role '{name}'")
    db.commit()


def _validate_parent_hierarchy(db: Session, device_id: int | None, parent_device_id: int | None) -> None:
    if parent_device_id is None:
        return
    if device_id is not None and parent_device_id == device_id:
        raise HTTPException(status_code=400, detail="A device cannot be its own parent.")
    parent = db.get(Device, parent_device_id)
    if not parent:
        raise HTTPException(status_code=404, detail="Parent device not found.")
    if device_id is None:
        return
    visited: set[int] = {device_id}
    curr: Device | None = parent
    while curr is not None:
        if curr.id in visited:
            raise HTTPException(status_code=400, detail="Cyclic parent device hierarchy is not allowed.")
        visited.add(curr.id)
        curr = db.get(Device, curr.parent_device_id) if curr.parent_device_id is not None else None


def _validate_and_bind_primary_ip(db: Session, device_id: int | None, primary_ip_id: int | None) -> IPAddress | None:
    if primary_ip_id is None:
        return None
    ip_rec = db.get(IPAddress, primary_ip_id)
    if not ip_rec:
        raise HTTPException(status_code=404, detail="Primary IP address not found.")
    if ip_rec.device_id is not None and ip_rec.device_id != device_id:
        raise HTTPException(
            status_code=409,
            detail=f"IP {ip_rec.ip_address} is already assigned to another device.",
        )
    return ip_rec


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
        selectinload(Device.ip_addresses),
        joinedload(Device.parent_device),
    )
    if site_id is not None:
        q = q.filter(Device.site_id == site_id)
    if role:
        q = q.filter(Device.role == role)
    devices = q.order_by(Device.name).all()
    if not devices:
        return []
    child_counts = dict(
        db.query(Device.parent_device_id, func.count(Device.id))
        .filter(Device.parent_device_id.isnot(None))
        .group_by(Device.parent_device_id)
        .all()
    )
    component_counts = dict(
        db.query(DeviceComponent.device_id, func.count(DeviceComponent.id))
        .group_by(DeviceComponent.device_id)
        .all()
    )
    drive_counts = dict(
        db.query(StorageDrive.device_id, func.count(StorageDrive.id))
        .filter(StorageDrive.device_id.isnot(None))
        .group_by(StorageDrive.device_id)
        .all()
    )
    linked_costs = {
        dev_id: float(total or 0.0)
        for dev_id, total in db.query(Transaction.linked_device_id, func.coalesce(func.sum(Transaction.cost), 0.0))
        .filter(Transaction.linked_device_id.isnot(None))
        .group_by(Transaction.linked_device_id)
        .all()
    }
    return [
        _to_read(
            db,
            d,
            child_count_override=child_counts.get(d.id, 0),
            component_count_override=component_counts.get(d.id, 0),
            drive_count_override=drive_counts.get(d.id, 0),
            linked_cost_override=linked_costs.get(d.id, 0.0),
        )
        for d in devices
    ]


@router.post("", response_model=DeviceRead, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_editor)])
def create_device(payload: DeviceCreate, db: Session = Depends(get_db)) -> DeviceRead:
    if not db.get(Site, payload.site_id):
        raise HTTPException(status_code=404, detail="Site not found.")
    _validate_parent_hierarchy(db, None, payload.parent_device_id)
    primary_ip = _validate_and_bind_primary_ip(db, None, payload.primary_ip_id)
    rack_u_pos = payload.rack_u_position if payload.rack_id is not None else None
    validate_rack_placement(db, payload.site_id, payload.rack_id, rack_u_pos, payload.rack_u_height)
    data = payload.model_dump()
    data["name"] = data["name"].strip()
    if not data["name"]:
        raise HTTPException(status_code=400, detail="Device name cannot be empty.")
    data["rack_u_position"] = rack_u_pos
    data["role"] = data["role"].strip()
    data["management_url"] = normalize_web_url(data.get("management_url"))
    if data.get("mac_address") is not None:
        data["mac_address"] = data["mac_address"].strip() or None
    if data.get("color") is not None:
        data["color"] = data["color"].strip() or None
    if data.get("status"):
        data["status"] = data["status"].strip() or "Active"
        ensure_option_item(db, "device_status", data["status"])
    if data.get("hardware_type"):
        data["hardware_type"] = data["hardware_type"].strip() or None
        ensure_option_item(db, "hardware_type", data["hardware_type"])
    _ensure_role_option(db, data["role"])
    d = Device(**data)
    db.add(d)
    db.flush()
    if primary_ip is not None and primary_ip.device_id is None:
        primary_ip.device_id = d.id
    log_change(db, "create", "device", d.id, f"Created device '{d.name}' ({d.role})")
    db.commit()
    return _to_read(db, _load_device(db, d.id))


@router.put("/{device_id}", response_model=DeviceRead, dependencies=[Depends(require_editor)])
def update_device(device_id: int, payload: DeviceUpdate, db: Session = Depends(get_db)) -> DeviceRead:
    d = db.get(Device, device_id)
    if not d:
        raise HTTPException(status_code=404, detail="Device not found.")
    data = payload.model_dump(exclude_unset=True)
    new_site_id = data.get("site_id", d.site_id)
    if "site_id" in data and not db.get(Site, new_site_id):
        raise HTTPException(status_code=404, detail="Site not found.")
    if "name" in data and data["name"] is not None:
        data["name"] = data["name"].strip()
        if not data["name"]:
            raise HTTPException(status_code=400, detail="Device name cannot be empty.")
    if "parent_device_id" in data:
        _validate_parent_hierarchy(db, device_id, data["parent_device_id"])
    primary_ip = None
    if "primary_ip_id" in data:
        primary_ip = _validate_and_bind_primary_ip(db, device_id, data["primary_ip_id"])
    effective_rack_id = data.get("rack_id", d.rack_id)
    if effective_rack_id is None:
        data["rack_u_position"] = None
    effective_u_pos = data.get("rack_u_position", d.rack_u_position)
    validate_rack_placement(
        db,
        site_id=new_site_id,
        rack_id=effective_rack_id,
        u_pos=effective_u_pos,
        u_height=data.get("rack_u_height", d.rack_u_height),
        exclude_device_id=device_id,
    )
    if "role" in data and data["role"] is not None:
        data["role"] = data["role"].strip()
        _ensure_role_option(db, data["role"])
    if "management_url" in data:
        data["management_url"] = normalize_web_url(data["management_url"])
    if "mac_address" in data and data["mac_address"] is not None:
        data["mac_address"] = data["mac_address"].strip() or None
    if "color" in data and data["color"] is not None:
        data["color"] = data["color"].strip() or None
    if "status" in data and data["status"] is not None:
        data["status"] = data["status"].strip() or "Active"
        ensure_option_item(db, "device_status", data["status"])
    if "hardware_type" in data and data["hardware_type"] is not None:
        data["hardware_type"] = data["hardware_type"].strip() or None
        ensure_option_item(db, "hardware_type", data["hardware_type"])
    for k, v in data.items():
        setattr(d, k, v)
    if primary_ip is not None and primary_ip.device_id is None:
        primary_ip.device_id = d.id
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
