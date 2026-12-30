from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.database import get_db
from app.models import (
    AuditLog,
    Device,
    DeviceComponent,
    IPAddress,
    Link,
    Rack,
    Site,
    SmartSnapshot,
    StorageDrive,
    Subnet,
    Transaction,
    TransactionSubitem,
    VLAN,
    VPN,
    WirelessSSID,
    WishlistItem,
)
from app.routers.settings_prefs import get_app_settings_map
from app.schemas import AuditLogRead, DashboardHardwareSummary, DashboardResponse, StorageBreakdownItem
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

    # Hardware, storage, SMART, ledger & wishlist KPIs
    tracked_devices = db.query(func.count(Device.id)).filter(Device.hardware_tracked.is_(True)).scalar() or 0
    active_devices = (
        db.query(func.count(Device.id))
        .filter(Device.hardware_tracked.is_(True), Device.status == "Active")
        .scalar()
        or 0
    )
    total_components = db.query(func.count(DeviceComponent.id)).scalar() or 0

    drives = db.query(StorageDrive).all()
    total_capacity_gb = sum(float(d.capacity_gb or 0.0) for d in drives)
    drives_in_use = sum(1 for d in drives if d.status == "In Use")
    drives_spare = sum(1 for d in drives if d.status == "Spare" or d.device_id is None)
    by_type_map: dict[str, tuple[int, float]] = {}
    for d in drives:
        c, cap = by_type_map.get(d.drive_type, (0, 0.0))
        by_type_map[d.drive_type] = (c + 1, cap + float(d.capacity_gb or 0.0))
    storage_by_type = [
        StorageBreakdownItem(drive_type=k, count=v[0], capacity_gb=v[1])
        for k, v in sorted(by_type_map.items(), key=lambda kv: kv[1][1], reverse=True)
    ]

    latest_health: dict[int, str] = {}
    for sn in db.query(SmartSnapshot).order_by(SmartSnapshot.recorded_at.desc(), SmartSnapshot.id.desc()).all():
        if sn.drive_id not in latest_health:
            latest_health[sn.drive_id] = sn.health_status
    health_counts = {"PASSED": 0, "WARNING": 0, "FAILED": 0, "UNKNOWN": 0}
    for d in drives:
        h = latest_health.get(d.id, "UNKNOWN")
        health_counts[h if h in health_counts else "UNKNOWN"] += 1

    total_transactions = db.query(func.count(Transaction.id)).scalar() or 0
    total_spent = float(db.query(func.coalesce(func.sum(Transaction.cost), 0.0)).scalar() or 0.0)
    tx_sold = float(db.query(func.coalesce(func.sum(func.coalesce(Transaction.sold_price, 0.0)), 0.0)).scalar() or 0.0)
    sub_sold = float(
        db.query(func.coalesce(func.sum(func.coalesce(TransactionSubitem.sold_price, 0.0)), 0.0)).scalar() or 0.0
    )
    total_sold = tx_sold + sub_sold

    wishlist_rows = db.query(WishlistItem).all()
    wishlist_active_budget = sum(float(w.estimated_cost or 0.0) for w in wishlist_rows if w.status != "Purchased")
    wishlist_high_priority = sum(1 for w in wishlist_rows if w.priority == "High" and w.status != "Purchased")
    app_settings = get_app_settings_map(db)

    hw_summary = DashboardHardwareSummary(
        tracked_devices=tracked_devices,
        active_devices=active_devices,
        total_components=total_components,
        total_drives=len(drives),
        total_capacity_gb=total_capacity_gb,
        drives_in_use=drives_in_use,
        drives_spare=drives_spare,
        storage_by_type=storage_by_type,
        health_counts=health_counts,
        total_transactions=total_transactions,
        total_spent=total_spent,
        total_sold=total_sold,
        net_cost=total_spent - total_sold,
        wishlist_count=sum(1 for w in wishlist_rows if w.status != "Purchased"),
        wishlist_active_budget=wishlist_active_budget,
        wishlist_high_priority=wishlist_high_priority,
        currency_symbol=app_settings.get("currency_symbol", "$"),
        currency_code=app_settings.get("currency_code", "AUD"),
    )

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
        hardware_summary=hw_summary,
    )
