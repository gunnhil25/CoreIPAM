from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.services.auth import get_current_user, require_editor
from app.models import Device, IPAddress, Subnet
from app.schemas import IPAddressCreate, IPAddressRead, IPAddressUpdate
from app.services.audit import log_change
from app.services.ipam import normalize_web_url, validate_ip_in_subnet

router = APIRouter(prefix="/ips", tags=["ip-addresses"])


def _to_read(ip: IPAddress) -> IPAddressRead:
    return IPAddressRead(
        id=ip.id,
        ip_address=ip.ip_address,
        ip_int=ip.ip_int,
        ip_version=ip.ip_version,  # type: ignore[arg-type]
        subnet_id=ip.subnet_id,
        status=ip.status,  # type: ignore[arg-type]
        hostname=ip.hostname,
        mac_address=ip.mac_address,
        device_id=ip.device_id,
        interface_name=ip.interface_name,
        access_url=ip.access_url,
        description=ip.description,
        custom_fields=ip.custom_fields or {},
        subnet_cidr=ip.subnet.cidr if ip.subnet else None,
        site_name=ip.subnet.site.name if (ip.subnet and ip.subnet.site) else None,
        device_name=ip.device.name if ip.device else None,
    )


def _load_ip(db: Session, ip_id: int) -> IPAddress:
    rec = (
        db.query(IPAddress)
        .options(joinedload(IPAddress.subnet).joinedload(Subnet.site), joinedload(IPAddress.device))
        .filter(IPAddress.id == ip_id)
        .first()
    )
    if not rec:
        raise HTTPException(status_code=404, detail="IP address not found.")
    return rec


@router.get("", response_model=list[IPAddressRead], dependencies=[Depends(get_current_user)])
def list_ips(
    subnet_id: int | None = Query(default=None),
    device_id: int | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    ip_version: int | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[IPAddressRead]:
    q = db.query(IPAddress).options(joinedload(IPAddress.subnet).joinedload(Subnet.site), joinedload(IPAddress.device))
    if subnet_id is not None:
        q = q.filter(IPAddress.subnet_id == subnet_id)
    if device_id is not None:
        q = q.filter(IPAddress.device_id == device_id)
    if status_filter:
        q = q.filter(IPAddress.status == status_filter)
    if ip_version in (4, 6):
        q = q.filter(IPAddress.ip_version == ip_version)
    return [_to_read(ip) for ip in q.order_by(IPAddress.ip_sort_key, IPAddress.id).all()]


@router.post("", response_model=IPAddressRead, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_editor)])
def create_ip(payload: IPAddressCreate, db: Session = Depends(get_db)) -> IPAddressRead:
    subnet = db.get(Subnet, payload.subnet_id)
    if not subnet:
        raise HTTPException(status_code=404, detail="Subnet not found.")
    if payload.device_id is not None and not db.get(Device, payload.device_id):
        raise HTTPException(status_code=404, detail="Device not found.")
    canonical_ip, ip_int, ip_version, ip_sort_key = validate_ip_in_subnet(subnet, payload.ip_address)
    dup = db.query(IPAddress).filter(IPAddress.subnet_id == payload.subnet_id, IPAddress.ip_address == canonical_ip).first()
    if dup:
        raise HTTPException(status_code=409, detail=f"IP {canonical_ip} is already allocated in {subnet.cidr}.")
    data = payload.model_dump()
    data["ip_address"] = canonical_ip
    data["ip_int"] = ip_int
    data["ip_version"] = ip_version
    data["ip_sort_key"] = ip_sort_key
    data["access_url"] = normalize_web_url(data.get("access_url"))
    rec = IPAddress(**data)
    db.add(rec)
    db.flush()
    log_change(db, "create", "ip", rec.id, f"Allocated IP {rec.ip_address} ({rec.hostname or rec.status})")
    db.commit()
    return _to_read(_load_ip(db, rec.id))


@router.put("/{ip_id}", response_model=IPAddressRead, dependencies=[Depends(require_editor)])
def update_ip(ip_id: int, payload: IPAddressUpdate, db: Session = Depends(get_db)) -> IPAddressRead:
    rec = db.get(IPAddress, ip_id)
    if not rec:
        raise HTTPException(status_code=404, detail="IP address not found.")
    old_device_id = rec.device_id
    data = payload.model_dump(exclude_unset=True)
    if "device_id" in data and data["device_id"] is not None:
        if not db.get(Device, data["device_id"]):
            raise HTTPException(status_code=404, detail="Device not found.")
    new_subnet_id = data.get("subnet_id", rec.subnet_id)
    subnet = db.get(Subnet, new_subnet_id)
    if not subnet:
        raise HTTPException(status_code=404, detail="Subnet not found.")
    new_ip = data.get("ip_address", rec.ip_address)
    canonical_ip, ip_int, ip_version, ip_sort_key = validate_ip_in_subnet(subnet, new_ip)
    dup = (
        db.query(IPAddress)
        .filter(IPAddress.subnet_id == new_subnet_id, IPAddress.ip_address == canonical_ip, IPAddress.id != ip_id)
        .first()
    )
    if dup:
        raise HTTPException(status_code=409, detail=f"IP {canonical_ip} is already allocated in {subnet.cidr}.")
    data["ip_address"] = canonical_ip
    data["ip_int"] = ip_int
    data["ip_version"] = ip_version
    data["ip_sort_key"] = ip_sort_key
    if "access_url" in data:
        data["access_url"] = normalize_web_url(data["access_url"])
    for k, v in data.items():
        setattr(rec, k, v)
    if old_device_id is not None and rec.device_id != old_device_id:
        old_dev = db.get(Device, old_device_id)
        if old_dev and old_dev.primary_ip_id == rec.id:
            old_dev.primary_ip_id = None
    log_change(db, "update", "ip", rec.id, f"Updated IP {rec.ip_address}")
    db.commit()
    return _to_read(_load_ip(db, ip_id))


@router.delete("/{ip_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_editor)])
def delete_ip(ip_id: int, db: Session = Depends(get_db)) -> None:
    rec = db.get(IPAddress, ip_id)
    if not rec:
        raise HTTPException(status_code=404, detail="IP address not found.")
    if rec.device_id is not None:
        dev = db.get(Device, rec.device_id)
        if dev and dev.primary_ip_id == rec.id:
            dev.primary_ip_id = None
            db.flush()
    addr = rec.ip_address
    db.delete(rec)
    log_change(db, "delete", "ip", ip_id, f"Released IP {addr}")
    db.commit()
