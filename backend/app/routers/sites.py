from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Device, Rack, Site, Subnet, VLAN
from app.schemas import SiteCreate, SiteRead, SiteUpdate
from app.services.audit import log_change
from app.services.auth import get_current_user, require_editor

router = APIRouter(prefix="/sites", tags=["sites"])


def _counts_for_sites(db: Session) -> tuple[dict[int, int], dict[int, int], dict[int, int], dict[int, int]]:
    rack_counts = dict(db.query(Rack.site_id, func.count(Rack.id)).group_by(Rack.site_id).all())
    vlan_counts = dict(db.query(VLAN.site_id, func.count(VLAN.id)).group_by(VLAN.site_id).all())
    subnet_counts = dict(db.query(Subnet.site_id, func.count(Subnet.id)).group_by(Subnet.site_id).all())
    device_counts = dict(db.query(Device.site_id, func.count(Device.id)).group_by(Device.site_id).all())
    return rack_counts, vlan_counts, subnet_counts, device_counts


def _to_read(db: Session, site: Site) -> SiteRead:
    return SiteRead(
        id=site.id,
        name=site.name,
        location=site.location,
        description=site.description,
        custom_fields=site.custom_fields or {},
        created_at=site.created_at,
        updated_at=site.updated_at,
        rack_count=db.query(Rack).filter(Rack.site_id == site.id).count(),
        vlan_count=db.query(VLAN).filter(VLAN.site_id == site.id).count(),
        subnet_count=db.query(Subnet).filter(Subnet.site_id == site.id).count(),
        device_count=db.query(Device).filter(Device.site_id == site.id).count(),
    )


@router.get("", response_model=list[SiteRead], dependencies=[Depends(get_current_user)])
def list_sites(db: Session = Depends(get_db)) -> list[SiteRead]:
    sites = db.query(Site).order_by(Site.name).all()
    if not sites:
        return []
    rack_c, vlan_c, subnet_c, device_c = _counts_for_sites(db)
    return [
        SiteRead(
            id=s.id,
            name=s.name,
            location=s.location,
            description=s.description,
            custom_fields=s.custom_fields or {},
            created_at=s.created_at,
            updated_at=s.updated_at,
            rack_count=rack_c.get(s.id, 0),
            vlan_count=vlan_c.get(s.id, 0),
            subnet_count=subnet_c.get(s.id, 0),
            device_count=device_c.get(s.id, 0),
        )
        for s in sites
    ]


@router.post("", response_model=SiteRead, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_editor)])
def create_site(payload: SiteCreate, db: Session = Depends(get_db)) -> SiteRead:
    cleaned_name = payload.name.strip()
    if not cleaned_name:
        raise HTTPException(status_code=400, detail="Site name cannot be empty.")
    if db.query(Site).filter(Site.name == cleaned_name).first():
        raise HTTPException(status_code=409, detail=f"Site '{cleaned_name}' already exists.")
    data = payload.model_dump()
    data["name"] = cleaned_name
    site = Site(**data)
    db.add(site)
    db.flush()
    log_change(db, "create", "site", site.id, f"Created site '{site.name}'")
    db.commit()
    db.refresh(site)
    return _to_read(db, site)


@router.put("/{site_id}", response_model=SiteRead, dependencies=[Depends(require_editor)])
def update_site(site_id: int, payload: SiteUpdate, db: Session = Depends(get_db)) -> SiteRead:
    site = db.get(Site, site_id)
    if not site:
        raise HTTPException(status_code=404, detail="Site not found.")
    data = payload.model_dump(exclude_unset=True)
    if "name" in data and data["name"] is not None:
        cleaned_name = data["name"].strip()
        if not cleaned_name:
            raise HTTPException(status_code=400, detail="Site name cannot be empty.")
        if cleaned_name != site.name and db.query(Site).filter(Site.name == cleaned_name, Site.id != site_id).first():
            raise HTTPException(status_code=409, detail=f"Site '{cleaned_name}' already exists.")
        data["name"] = cleaned_name
    for k, v in data.items():
        setattr(site, k, v)
    log_change(db, "update", "site", site.id, f"Updated site '{site.name}'")
    db.commit()
    db.refresh(site)
    return _to_read(db, site)


@router.delete("/{site_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_editor)])
def delete_site(site_id: int, db: Session = Depends(get_db)) -> None:
    site = db.get(Site, site_id)
    if not site:
        raise HTTPException(status_code=404, detail="Site not found.")
    name = site.name
    db.delete(site)
    log_change(db, "delete", "site", site_id, f"Deleted site '{name}'")
    db.commit()
