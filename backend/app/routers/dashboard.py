from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.database import get_db
from app.models import AuditLog, Device, IPAddress, Link, Rack, Site, Subnet, VLAN, VPN, WirelessSSID
from app.schemas import AuditLogRead, DashboardResponse
from app.services.auth import get_current_user
from app.services.ipam import compute_subnet_read

router = APIRouter(tags=["dashboard"])


@router.get("/dashboard", response_model=DashboardResponse, dependencies=[Depends(get_current_user)])
def get_dashboard(db: Session = Depends(get_db)) -> DashboardResponse:
    subnets = (
        db.query(Subnet)
        .options(joinedload(Subnet.site), joinedload(Subnet.vlan), selectinload(Subnet.ip_addresses))
        .order_by(Subnet.cidr)
        .all()
    )
    recent = db.query(AuditLog).order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(15).all()
    counts = db.execute(
        select(
            select(func.count(Site.id)).scalar_subquery(),
            select(func.count(Rack.id)).scalar_subquery(),
            select(func.count(VLAN.id)).scalar_subquery(),
            select(func.count(IPAddress.id)).scalar_subquery(),
            select(func.count(Device.id)).scalar_subquery(),
            select(func.count(Link.id)).scalar_subquery(),
            select(func.count(WirelessSSID.id)).scalar_subquery(),
            select(func.count(VPN.id)).scalar_subquery(),
        )
    ).one()
    return DashboardResponse(
        total_sites=counts[0] or 0,
        total_racks=counts[1] or 0,
        total_vlans=counts[2] or 0,
        total_subnets=len(subnets),
        total_ips=counts[3] or 0,
        total_devices=counts[4] or 0,
        total_links=counts[5] or 0,
        total_ssids=counts[6] or 0,
        total_vpns=counts[7] or 0,
        subnets=[compute_subnet_read(s) for s in subnets],
        recent_changes=[AuditLogRead.model_validate(a) for a in recent],
    )
