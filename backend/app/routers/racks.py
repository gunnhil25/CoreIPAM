from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.services.auth import get_current_user, require_editor
from app.models import Device, Rack, Site
from app.schemas import DeviceRead, RackCreate, RackRead, RackUpdate
from app.services.audit import log_change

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
    q = db.query(Rack).options(joinedload(Rack.site), joinedload(Rack.devices))
    if site_id is not None:
        q = q.filter(Rack.site_id == site_id)
    return [_to_read(r) for r in q.order_by(Rack.name).all()]


@router.post("", response_model=RackRead, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_editor)])
def create_rack(payload: RackCreate, db: Session = Depends(get_db)) -> RackRead:
    if not db.get(Site, payload.site_id):
        raise HTTPException(status_code=404, detail="Site not found.")
    dup = db.query(Rack).filter(Rack.site_id == payload.site_id, Rack.name == payload.name).first()
    if dup:
        raise HTTPException(status_code=409, detail=f"Rack '{payload.name}' already exists in this site.")
    rack = Rack(**payload.model_dump())
    db.add(rack)
    db.flush()
    log_change(db, "create", "rack", rack.id, f"Created rack '{rack.name}'")
    db.commit()
    rack = db.query(Rack).options(joinedload(Rack.site), joinedload(Rack.devices)).filter(Rack.id == rack.id).one()
    return _to_read(rack)


@router.put("/{rack_id}", response_model=RackRead, dependencies=[Depends(require_editor)])
def update_rack(rack_id: int, payload: RackUpdate, db: Session = Depends(get_db)) -> RackRead:
    rack = db.get(Rack, rack_id)
    if not rack:
        raise HTTPException(status_code=404, detail="Rack not found.")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(rack, k, v)
    log_change(db, "update", "rack", rack.id, f"Updated rack '{rack.name}'")
    db.commit()
    rack = db.query(Rack).options(joinedload(Rack.site), joinedload(Rack.devices)).filter(Rack.id == rack_id).one()
    return _to_read(rack)


@router.get("/{rack_id}/elevation", dependencies=[Depends(get_current_user)])
def get_rack_elevation(rack_id: int, db: Session = Depends(get_db)) -> dict:
    rack = (
        db.query(Rack)
        .options(
            joinedload(Rack.site),
            joinedload(Rack.devices).joinedload(Device.primary_ip),
        )
        .filter(Rack.id == rack_id)
        .first()
    )
    if not rack:
        raise HTTPException(status_code=404, detail="Rack not found.")
    devices = [
        DeviceRead(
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
            site_name=rack.site.name if rack.site else None,
            rack_name=rack.name,
            primary_ip_address=d.primary_ip.ip_address if d.primary_ip else None,
        ).model_dump()
        for d in sorted(
            [x for x in rack.devices if x.rack_u_position is not None],
            key=lambda x: x.rack_u_position or 0,
            reverse=True,
        )
    ]
    return {"rack": _to_read(rack).model_dump(), "devices": devices}


@router.delete("/{rack_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_editor)])
def delete_rack(rack_id: int, db: Session = Depends(get_db)) -> None:
    rack = db.get(Rack, rack_id)
    if not rack:
        raise HTTPException(status_code=404, detail="Rack not found.")
    name = rack.name
    db.delete(rack)
    log_change(db, "delete", "rack", rack_id, f"Deleted rack '{name}'")
    db.commit()
