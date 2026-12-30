from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy import String, cast, or_
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    Device,
    DeviceComponent,
    IPAddress,
    Rack,
    Site,
    StorageDrive,
    Subnet,
    Transaction,
    VLAN,
    VPN,
    WirelessSSID,
    WishlistItem,
)
from app.schemas import SearchResponse, SearchResultItem
from app.services.auth import get_current_user

router = APIRouter(tags=["search"])


def _escape_like(raw: str) -> str:
    return raw.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@router.get("/search", response_model=SearchResponse, dependencies=[Depends(get_current_user)])
def global_search(q: str = Query(..., min_length=1), db: Session = Depends(get_db)) -> SearchResponse:
    cleaned = q.strip()
    if not cleaned:
        return SearchResponse(query=q, results=[])
    term = f"%{_escape_like(cleaned)}%"
    results: list[SearchResultItem] = []

    for ip in (
        db.query(IPAddress)
        .filter(
            or_(
                IPAddress.ip_address.ilike(term, escape="\\"),
                IPAddress.hostname.ilike(term, escape="\\"),
                IPAddress.mac_address.ilike(term, escape="\\"),
                IPAddress.description.ilike(term, escape="\\"),
            )
        )
        .limit(10)
        .all()
    ):
        results.append(
            SearchResultItem(
                entity_type="ip",
                id=ip.id,
                title=ip.ip_address,
                subtitle=" · ".join(filter(None, [ip.hostname, ip.mac_address, ip.status])),
                href=f"/subnets/{ip.subnet_id}",
            )
        )

    for dev in (
        db.query(Device)
        .filter(
            or_(
                Device.name.ilike(term, escape="\\"),
                Device.model.ilike(term, escape="\\"),
                Device.manufacturer.ilike(term, escape="\\"),
                Device.serial_number.ilike(term, escape="\\"),
                Device.mac_address.ilike(term, escape="\\"),
            )
        )
        .limit(10)
        .all()
    ):
        results.append(
            SearchResultItem(
                entity_type="device",
                id=dev.id,
                title=dev.name,
                subtitle=" · ".join(filter(None, [dev.role, dev.mac_address, dev.manufacturer, dev.model])),
                href="/devices",
            )
        )

    for sub in (
        db.query(Subnet)
        .filter(or_(Subnet.cidr.ilike(term, escape="\\"), Subnet.description.ilike(term, escape="\\")))
        .limit(8)
        .all()
    ):
        results.append(
            SearchResultItem(
                entity_type="subnet",
                id=sub.id,
                title=sub.cidr,
                subtitle=sub.description or sub.status,
                href=f"/subnets/{sub.id}",
            )
        )

    vlan_num_candidate = cleaned.lower().removeprefix("vlan").strip()
    vlan_filters = [
        VLAN.name.ilike(term, escape="\\"),
        VLAN.description.ilike(term, escape="\\"),
        cast(VLAN.vlan_id, String).ilike(term, escape="\\"),
    ]
    if vlan_num_candidate.isdigit():
        vlan_filters.append(VLAN.vlan_id == int(vlan_num_candidate))

    for v in db.query(VLAN).filter(or_(*vlan_filters)).limit(8).all():
        results.append(
            SearchResultItem(
                entity_type="vlan",
                id=v.id,
                title=f"VLAN {v.vlan_id} · {v.name}",
                subtitle=v.description or "",
                href="/vlans",
            )
        )

    for r in (
        db.query(Rack)
        .filter(or_(Rack.name.ilike(term, escape="\\"), Rack.description.ilike(term, escape="\\")))
        .limit(5)
        .all()
    ):
        results.append(
            SearchResultItem(
                entity_type="rack",
                id=r.id,
                title=r.name,
                subtitle=r.description or f"{r.total_u_height}U rack",
                href="/racks",
            )
        )

    for s in (
        db.query(Site)
        .filter(or_(Site.name.ilike(term, escape="\\"), Site.location.ilike(term, escape="\\")))
        .limit(5)
        .all()
    ):
        results.append(
            SearchResultItem(
                entity_type="site",
                id=s.id,
                title=s.name,
                subtitle=s.location or "",
                href="/sites",
            )
        )

    for w in db.query(WirelessSSID).filter(WirelessSSID.ssid.ilike(term, escape="\\")).limit(5).all():
        results.append(
            SearchResultItem(
                entity_type="wireless",
                id=w.id,
                title=w.ssid,
                subtitle=w.security,
                href="/wireless",
            )
        )

    for vpn in (
        db.query(VPN)
        .filter(or_(VPN.name.ilike(term, escape="\\"), VPN.tunnel_subnet.ilike(term, escape="\\")))
        .limit(5)
        .all()
    ):
        results.append(
            SearchResultItem(
                entity_type="vpn",
                id=vpn.id,
                title=vpn.name,
                subtitle=f"{vpn.protocol} · {vpn.tunnel_subnet or ''}".strip(" ·"),
                href="/vpns",
            )
        )

    for comp in (
        db.query(DeviceComponent)
        .filter(
            or_(
                DeviceComponent.category.ilike(term, escape="\\"),
                DeviceComponent.model_spec.ilike(term, escape="\\"),
                DeviceComponent.summary.ilike(term, escape="\\"),
            )
        )
        .limit(6)
        .all()
    ):
        results.append(
            SearchResultItem(
                entity_type="component",
                id=comp.id,
                title=f"{comp.category}: {comp.model_spec or comp.summary}",
                subtitle=comp.summary if comp.model_spec else "",
                href=f"/hardware?device={comp.device_id}",
            )
        )

    for dr in (
        db.query(StorageDrive)
        .filter(
            or_(
                StorageDrive.name.ilike(term, escape="\\"),
                StorageDrive.model.ilike(term, escape="\\"),
                StorageDrive.serial_number.ilike(term, escape="\\"),
            )
        )
        .limit(6)
        .all()
    ):
        results.append(
            SearchResultItem(
                entity_type="drive",
                id=dr.id,
                title=dr.name,
                subtitle=" · ".join(filter(None, [dr.drive_type, dr.capacity_label, dr.model])),
                href="/storage",
            )
        )

    for tx in (
        db.query(Transaction)
        .filter(
            or_(
                Transaction.item_name.ilike(term, escape="\\"),
                Transaction.vendor.ilike(term, escape="\\"),
                Transaction.description.ilike(term, escape="\\"),
            )
        )
        .limit(6)
        .all()
    ):
        results.append(
            SearchResultItem(
                entity_type="purchase",
                id=tx.id,
                title=tx.item_name,
                subtitle=" · ".join(filter(None, [tx.category, tx.vendor, tx.status])),
                href="/purchases",
            )
        )

    for w in (
        db.query(WishlistItem)
        .filter(
            or_(
                WishlistItem.name.ilike(term, escape="\\"),
                WishlistItem.brand.ilike(term, escape="\\"),
                WishlistItem.model.ilike(term, escape="\\"),
                WishlistItem.role.ilike(term, escape="\\"),
            )
        )
        .limit(5)
        .all()
    ):
        results.append(
            SearchResultItem(
                entity_type="wishlist",
                id=w.id,
                title=w.name,
                subtitle=" · ".join(filter(None, [w.role, w.brand, w.model, w.priority])),
                href="/wishlist",
            )
        )

    return SearchResponse(query=q, results=results[:40])
