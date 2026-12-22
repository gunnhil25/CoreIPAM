from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.database import get_db
from app.services.auth import get_current_user
from app.models import Device, IPAddress, Site, Subnet, VLAN, VPN, WirelessSSID
from app.schemas import SearchResponse, SearchResultItem

router = APIRouter(tags=["search"])


@router.get("/search", response_model=SearchResponse, dependencies=[Depends(get_current_user)])
def global_search(q: str = Query(..., min_length=1), db: Session = Depends(get_db)) -> SearchResponse:
    term = f"%{q.strip()}%"
    results: list[SearchResultItem] = []

    for ip in (
        db.query(IPAddress)
        .filter(
            or_(
                IPAddress.ip_address.ilike(term),
                IPAddress.hostname.ilike(term),
                IPAddress.mac_address.ilike(term),
                IPAddress.description.ilike(term),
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
                Device.name.ilike(term),
                Device.model.ilike(term),
                Device.manufacturer.ilike(term),
                Device.serial_number.ilike(term),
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
                subtitle=" · ".join(filter(None, [dev.role, dev.manufacturer, dev.model])),
                href="/devices",
            )
        )

    for sub in db.query(Subnet).filter(or_(Subnet.cidr.ilike(term), Subnet.description.ilike(term))).limit(8).all():
        results.append(
            SearchResultItem(
                entity_type="subnet",
                id=sub.id,
                title=sub.cidr,
                subtitle=sub.description or sub.status,
                href=f"/subnets/{sub.id}",
            )
        )

    for v in db.query(VLAN).filter(or_(VLAN.name.ilike(term), VLAN.description.ilike(term))).limit(8).all():
        results.append(
            SearchResultItem(
                entity_type="vlan",
                id=v.id,
                title=f"VLAN {v.vlan_id} · {v.name}",
                subtitle=v.description or "",
                href="/vlans",
            )
        )

    for s in db.query(Site).filter(or_(Site.name.ilike(term), Site.location.ilike(term))).limit(5).all():
        results.append(
            SearchResultItem(
                entity_type="site",
                id=s.id,
                title=s.name,
                subtitle=s.location or "",
                href="/sites",
            )
        )

    for w in db.query(WirelessSSID).filter(WirelessSSID.ssid.ilike(term)).limit(5).all():
        results.append(
            SearchResultItem(
                entity_type="wireless",
                id=w.id,
                title=w.ssid,
                subtitle=w.security,
                href="/wireless",
            )
        )

    for vpn in db.query(VPN).filter(or_(VPN.name.ilike(term), VPN.tunnel_subnet.ilike(term))).limit(5).all():
        results.append(
            SearchResultItem(
                entity_type="vpn",
                id=vpn.id,
                title=vpn.name,
                subtitle=f"{vpn.protocol} · {vpn.tunnel_subnet or ''}".strip(" ·"),
                href="/vpns",
            )
        )

    return SearchResponse(query=q, results=results[:30])
