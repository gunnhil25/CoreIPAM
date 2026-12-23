from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.services.auth import get_current_user, require_editor
from app.models import Device, Rack, Site, Subnet, VLAN
from app.schemas import SiteCreate, SiteRead, SiteUpdate
from app.services.audit import log_change

router = APIRouter(prefix="/sites", tags=["sites"])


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
    return [_to_read(db, s) for s in db.query(Site).order_by(Site.name).all()]


@router.post("", response_model=SiteRead, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_editor)])
def create_site(payload: SiteCreate, db: Session = Depends(get_db)) -> SiteRead:
    if db.query(Site).filter(Site.name == payload.name).first():
        raise HTTPException(status_code=409, detail=f"Site '{payload.name}' already exists.")
    site = Site(**payload.model_dump())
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
    for k, v in payload.model_dump(exclude_unset=True).items():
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
