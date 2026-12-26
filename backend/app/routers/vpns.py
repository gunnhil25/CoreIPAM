from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.services.auth import get_current_user, require_editor
from app.models import Device, VPN
from app.schemas import VPNCreate, VPNRead, VPNUpdate
from app.services.audit import log_change
from app.routers.options import ensure_option_item

router = APIRouter(prefix="/vpns", tags=["vpns"])


def _to_read(v: VPN) -> VPNRead:
    return VPNRead(
        id=v.id,
        name=v.name,
        protocol=v.protocol,  # type: ignore[arg-type]
        tunnel_subnet=v.tunnel_subnet,
        endpoint=v.endpoint,
        listen_port=v.listen_port,
        gateway_device_id=v.gateway_device_id,
        peers=v.peers or [],
        notes=v.notes,
        custom_fields=v.custom_fields or {},
        gateway_device_name=v.gateway_device.name if v.gateway_device else None,
    )


@router.get("", response_model=list[VPNRead], dependencies=[Depends(get_current_user)])
def list_vpns(db: Session = Depends(get_db)) -> list[VPNRead]:
    rows = db.query(VPN).options(joinedload(VPN.gateway_device)).order_by(VPN.name).all()
    return [_to_read(v) for v in rows]


@router.post("", response_model=VPNRead, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_editor)])
def create_vpn(payload: VPNCreate, db: Session = Depends(get_db)) -> VPNRead:
    if payload.gateway_device_id is not None and not db.get(Device, payload.gateway_device_id):
        raise HTTPException(status_code=404, detail="Gateway device not found.")
    data = payload.model_dump()
    data["name"] = data["name"].strip()
    if not data["name"]:
        raise HTTPException(status_code=400, detail="VPN name cannot be empty.")
    data["protocol"] = data["protocol"].strip()
    ensure_option_item(db, "vpn_protocol", data["protocol"])
    data["peers"] = [p.model_dump() for p in payload.peers]
    v = VPN(**data)
    db.add(v)
    db.flush()
    log_change(db, "create", "vpn", v.id, f"Created VPN '{v.name}' ({v.protocol})")
    db.commit()
    v = db.query(VPN).options(joinedload(VPN.gateway_device)).filter(VPN.id == v.id).one()
    return _to_read(v)


@router.put("/{vpn_id}", response_model=VPNRead, dependencies=[Depends(require_editor)])
def update_vpn(vpn_id: int, payload: VPNUpdate, db: Session = Depends(get_db)) -> VPNRead:
    v = db.get(VPN, vpn_id)
    if not v:
        raise HTTPException(status_code=404, detail="VPN not found.")
    data = payload.model_dump(exclude_unset=True)
    if "gateway_device_id" in data and data["gateway_device_id"] is not None:
        if not db.get(Device, data["gateway_device_id"]):
            raise HTTPException(status_code=404, detail="Gateway device not found.")
    if "name" in data and data["name"] is not None:
        data["name"] = data["name"].strip()
        if not data["name"]:
            raise HTTPException(status_code=400, detail="VPN name cannot be empty.")
    if "protocol" in data and data["protocol"] is not None:
        data["protocol"] = data["protocol"].strip()
        ensure_option_item(db, "vpn_protocol", data["protocol"])
    if "peers" in data and data["peers"] is not None:
        data["peers"] = [p.model_dump() if hasattr(p, "model_dump") else p for p in data["peers"]]
    for k, val in data.items():
        setattr(v, k, val)
    log_change(db, "update", "vpn", v.id, f"Updated VPN '{v.name}'")
    db.commit()
    v = db.query(VPN).options(joinedload(VPN.gateway_device)).filter(VPN.id == vpn_id).one()
    return _to_read(v)


@router.delete("/{vpn_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_editor)])
def delete_vpn(vpn_id: int, db: Session = Depends(get_db)) -> None:
    v = db.get(VPN, vpn_id)
    if not v:
        raise HTTPException(status_code=404, detail="VPN not found.")
    name = v.name
    db.delete(v)
    log_change(db, "delete", "vpn", vpn_id, f"Deleted VPN '{name}'")
    db.commit()
