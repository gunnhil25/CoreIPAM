from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.services.auth import get_current_user
from app.models import AuditLog, Device, IPAddress, Link, Rack, Site, Subnet, VLAN, VPN, WirelessSSID
from app.schemas import AuditLogRead, DashboardResponse
from app.services.ipam import compute_subnet_read

router = APIRouter(tags=["dashboard"])


@router.get("/dashboard", response_model=DashboardResponse, dependencies=[Depends(get_current_user)])
def get_dashboard(db: Session = Depends(get_db)) -> DashboardResponse:
    subnets = (
        db.query(Subnet)
        .options(joinedload(Subnet.site), joinedload(Subnet.vlan), joinedload(Subnet.ip_addresses))
        .order_by(Subnet.cidr)
        .all()
    )
    recent = db.query(AuditLog).order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(15).all()
    return DashboardResponse(
        total_sites=db.query(Site).count(),
        total_racks=db.query(Rack).count(),
        total_vlans=db.query(VLAN).count(),
        total_subnets=len(subnets),
        total_ips=db.query(IPAddress).count(),
        total_devices=db.query(Device).count(),
        total_links=db.query(Link).count(),
        total_ssids=db.query(WirelessSSID).count(),
        total_vpns=db.query(VPN).count(),
        subnets=[compute_subnet_read(s) for s in subnets],
        recent_changes=[AuditLogRead.model_validate(a) for a in recent],
    )
