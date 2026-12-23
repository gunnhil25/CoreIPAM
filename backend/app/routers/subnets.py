from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.services.auth import get_current_user, require_editor
from app.models import IPAddress, Site, Subnet, VLAN
from app.schemas import SubnetCreate, SubnetGridResponse, SubnetRead, SubnetUpdate
from app.services.audit import log_change
from app.services.ipam import build_subnet_grid, compute_subnet_read, validate_subnet_cidr

router = APIRouter(prefix="/subnets", tags=["subnets"])


def _load_subnet(db: Session, subnet_id: int) -> Subnet:
    s = (
        db.query(Subnet)
        .options(
            joinedload(Subnet.site),
            joinedload(Subnet.vlan),
            joinedload(Subnet.ip_addresses).joinedload(IPAddress.device),
        )
        .filter(Subnet.id == subnet_id)
        .first()
    )
    if not s:
        raise HTTPException(status_code=404, detail="Subnet not found.")
    return s


@router.get("", response_model=list[SubnetRead], dependencies=[Depends(get_current_user)])
def list_subnets(
    site_id: int | None = Query(default=None),
    vlan_id: int | None = Query(default=None),
    ip_version: int | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[SubnetRead]:
    q = db.query(Subnet).options(joinedload(Subnet.site), joinedload(Subnet.vlan), joinedload(Subnet.ip_addresses))
    if site_id is not None:
        q = q.filter(Subnet.site_id == site_id)
    if vlan_id is not None:
        q = q.filter(Subnet.vlan_id == vlan_id)
    if ip_version in (4, 6):
        q = q.filter(Subnet.ip_version == ip_version)
    return [compute_subnet_read(s) for s in q.order_by(Subnet.ip_version, Subnet.cidr).all()]


@router.get("/{subnet_id}", response_model=SubnetRead, dependencies=[Depends(get_current_user)])
def get_subnet(subnet_id: int, db: Session = Depends(get_db)) -> SubnetRead:
    return compute_subnet_read(_load_subnet(db, subnet_id))


@router.get("/{subnet_id}/grid", response_model=SubnetGridResponse, dependencies=[Depends(get_current_user)])
def get_subnet_grid(subnet_id: int, page: int = Query(default=0, ge=0), db: Session = Depends(get_db)) -> SubnetGridResponse:
    return build_subnet_grid(_load_subnet(db, subnet_id), page=page)


@router.post("", response_model=SubnetRead, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_editor)])
def create_subnet(payload: SubnetCreate, db: Session = Depends(get_db)) -> SubnetRead:
    if not db.get(Site, payload.site_id):
        raise HTTPException(status_code=404, detail="Site not found.")
    if payload.vlan_id is not None and not db.get(VLAN, payload.vlan_id):
        raise HTTPException(status_code=404, detail="VLAN not found.")
    canonical_cidr, ip_version = validate_subnet_cidr(
        db,
        site_id=payload.site_id,
        cidr=payload.cidr,
        gateway_ip=payload.gateway_ip,
        dhcp_start=payload.dhcp_start,
        dhcp_end=payload.dhcp_end,
    )
    data = payload.model_dump()
    data["cidr"] = canonical_cidr
    data["ip_version"] = ip_version
    s = Subnet(**data)
    db.add(s)
    db.flush()
    log_change(db, "create", "subnet", s.id, f"Created subnet {s.cidr}")
    db.commit()
    return compute_subnet_read(_load_subnet(db, s.id))


@router.put("/{subnet_id}", response_model=SubnetRead, dependencies=[Depends(require_editor)])
def update_subnet(subnet_id: int, payload: SubnetUpdate, db: Session = Depends(get_db)) -> SubnetRead:
    s = db.get(Subnet, subnet_id)
    if not s:
        raise HTTPException(status_code=404, detail="Subnet not found.")
    data = payload.model_dump(exclude_unset=True)
    new_site_id = data.get("site_id", s.site_id)
    new_cidr = data.get("cidr", s.cidr)
    new_gw = data.get("gateway_ip", s.gateway_ip)
    new_ds = data.get("dhcp_start", s.dhcp_start)
    new_de = data.get("dhcp_end", s.dhcp_end)
    canonical_cidr, ip_version = validate_subnet_cidr(
        db,
        site_id=new_site_id,
        cidr=new_cidr,
        gateway_ip=new_gw,
        dhcp_start=new_ds,
        dhcp_end=new_de,
        exclude_id=subnet_id,
    )
    data["cidr"] = canonical_cidr
    data["ip_version"] = ip_version
    for k, v in data.items():
        setattr(s, k, v)
    log_change(db, "update", "subnet", s.id, f"Updated subnet {s.cidr}")
    db.commit()
    return compute_subnet_read(_load_subnet(db, subnet_id))


@router.delete("/{subnet_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_editor)])
def delete_subnet(subnet_id: int, db: Session = Depends(get_db)) -> None:
    s = db.get(Subnet, subnet_id)
    if not s:
        raise HTTPException(status_code=404, detail="Subnet not found.")
    cidr = s.cidr
    db.delete(s)
    log_change(db, "delete", "subnet", subnet_id, f"Deleted subnet {cidr}")
    db.commit()
