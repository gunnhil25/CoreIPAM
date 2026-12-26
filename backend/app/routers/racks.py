from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload, selectinload

from app.database import get_db
from app.models import Device, Rack, Site
from app.schemas import DeviceRead, RackCreate, RackRead, RackUpdate
from app.services.audit import log_change
from app.services.auth import get_current_user, require_editor

router = APIRouter(prefix="/racks", tags=["racks"])


def _to_read(rack: Rack) -> RackRead:
    occupied_slots: set[int] = set()
    for d in rack.devices:
        if d.rack_u_position is not None:
            for u in range(d.rack_u_position, d.rack_u_position + (d.rack_u_height or 1)):
                occupied_slots.add(u)
    used_u = len(occupied_slots)
    return RackRead(
        id=rack.id,
        name=rack.name,
        site_id=rack.site_id,
        total_u_height=rack.total_u_height,
        description=rack.description,
        custom_fields=rack.custom_fields or {},
        site_name=rack.site.name if rack.site else None,
        used_u=used_u,
        device_count=len(rack.devices),
    )


@router.get("", response_model=list[RackRead], dependencies=[Depends(get_current_user)])
def list_racks(site_id: int | None = Query(default=None), db: Session = Depends(get_db)) -> list[RackRead]:
    q = db.query(Rack).options(joinedload(Rack.site), selectinload(Rack.devices))
    if site_id is not None:
        q = q.filter(Rack.site_id == site_id)
    return [_to_read(r) for r in q.order_by(Rack.name).all()]


@router.post("", response_model=RackRead, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_editor)])
def create_rack(payload: RackCreate, db: Session = Depends(get_db)) -> RackRead:
    if not db.get(Site, payload.site_id):
        raise HTTPException(status_code=404, detail="Site not found.")
    cleaned_name = payload.name.strip()
    if not cleaned_name:
        raise HTTPException(status_code=400, detail="Rack name cannot be empty.")
    dup = db.query(Rack).filter(Rack.site_id == payload.site_id, Rack.name == cleaned_name).first()
    if dup:
        raise HTTPException(status_code=409, detail=f"Rack '{cleaned_name}' already exists in this site.")
    data = payload.model_dump()
    data["name"] = cleaned_name
    rack = Rack(**data)
    db.add(rack)
    db.flush()
    log_change(db, "create", "rack", rack.id, f"Created rack '{rack.name}'")
    db.commit()
    rack = db.query(Rack).options(joinedload(Rack.site), selectinload(Rack.devices)).filter(Rack.id == rack.id).one()
    return _to_read(rack)


@router.put("/{rack_id}", response_model=RackRead, dependencies=[Depends(require_editor)])
def update_rack(rack_id: int, payload: RackUpdate, db: Session = Depends(get_db)) -> RackRead:
    rack = db.query(Rack).options(selectinload(Rack.devices)).filter(Rack.id == rack_id).first()
    if not rack:
        raise HTTPException(status_code=404, detail="Rack not found.")
    data = payload.model_dump(exclude_unset=True)
    new_site_id = data.get("site_id", rack.site_id)
    if new_site_id != rack.site_id:
        if not db.get(Site, new_site_id):
            raise HTTPException(status_code=404, detail="Site not found.")
        if rack.devices:
            raise HTTPException(
                status_code=409,
                detail="Cannot move a rack to another site while devices are assigned to it.",
            )
    if "name" in data and data["name"] is not None:
        cleaned_name = data["name"].strip()
        if not cleaned_name:
            raise HTTPException(status_code=400, detail="Rack name cannot be empty.")
        data["name"] = cleaned_name
    new_name = data.get("name", rack.name)
    dup = (
        db.query(Rack)
        .filter(Rack.site_id == new_site_id, Rack.name == new_name, Rack.id != rack_id)
        .first()
    )
    if dup:
        raise HTTPException(status_code=409, detail=f"Rack '{new_name}' already exists in this site.")

    if "total_u_height" in data and data["total_u_height"] is not None:
        new_height = data["total_u_height"]
        max_occupied = max(
            (
                (d.rack_u_position or 0) + (d.rack_u_height or 1) - 1
                for d in rack.devices
                if d.rack_u_position is not None
            ),
            default=0,
        )
        if new_height < max_occupied:
            raise HTTPException(
                status_code=409,
                detail=f"Cannot shrink rack to {new_height}U while a device occupies up to U{max_occupied}.",
            )

    for k, v in data.items():
        setattr(rack, k, v)
    log_change(db, "update", "rack", rack.id, f"Updated rack '{rack.name}'")
    db.commit()
    rack = db.query(Rack).options(joinedload(Rack.site), selectinload(Rack.devices)).filter(Rack.id == rack_id).one()
    return _to_read(rack)


@router.get("/{rack_id}/elevation", dependencies=[Depends(get_current_user)])
def get_rack_elevation(rack_id: int, db: Session = Depends(get_db)) -> dict:
    rack = (
        db.query(Rack)
        .options(
            joinedload(Rack.site),
            selectinload(Rack.devices).joinedload(Device.primary_ip),
            selectinload(Rack.devices).joinedload(Device.parent_device),
            selectinload(Rack.devices).selectinload(Device.ip_addresses),
        )
        .filter(Rack.id == rack_id)
        .first()
    )
    if not rack:
        raise HTTPException(status_code=404, detail="Rack not found.")

    rack_dev_ids = [d.id for d in rack.devices]
    child_counts: dict[int, int] = {}
    if rack_dev_ids:
        child_counts = dict(
            db.query(Device.parent_device_id, func.count(Device.id))
            .filter(Device.parent_device_id.in_(rack_dev_ids))
            .group_by(Device.parent_device_id)
            .all()
        )

    def _serialize_dev(d: Device) -> dict:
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
            color=d.color,
            notes=d.notes,
            custom_fields=d.custom_fields or {},
            site_name=rack.site.name if rack.site else None,
            rack_name=rack.name,
            primary_ip_address=d.primary_ip.ip_address if d.primary_ip else None,
            parent_device_name=d.parent_device.name if d.parent_device else None,
            ip_count=len(d.ip_addresses),
            child_count=child_counts.get(d.id, 0),
        ).model_dump()

    mounted = [
        _serialize_dev(d)
        for d in sorted(
            [x for x in rack.devices if x.rack_u_position is not None],
            key=lambda x: x.rack_u_position or 0,
            reverse=True,
        )
    ]
    unmounted = [
        _serialize_dev(d)
        for d in sorted(
            [x for x in rack.devices if x.rack_u_position is None],
            key=lambda x: x.name,
        )
    ]
    return {"rack": _to_read(rack).model_dump(), "devices": mounted, "unmounted_devices": unmounted}


@router.delete("/{rack_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_editor)])
def delete_rack(rack_id: int, db: Session = Depends(get_db)) -> None:
    rack = db.get(Rack, rack_id)
    if not rack:
        raise HTTPException(status_code=404, detail="Rack not found.")
    name = rack.name
    db.delete(rack)
    log_change(db, "delete", "rack", rack_id, f"Deleted rack '{name}'")
    db.commit()
