from __future__ import annotations

import ipaddress
import math

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models import Device, IPAddress, Rack, Subnet
from app.schemas import SubnetGridResponse, SubnetGridSlot, SubnetRead


def normalize_web_url(url: str | None) -> str | None:
    if url is None:
        return None
    cleaned = url.strip()
    if not cleaned:
        return None
    lower = cleaned.lower()
    if "://" in cleaned:
        if not (lower.startswith("http://") or lower.startswith("https://")):
            raise HTTPException(status_code=400, detail="Only http:// and https:// access URLs are allowed.")
        return cleaned
    if ":" in cleaned.split("/", 1)[0]:
        scheme_candidate = cleaned.split(":", 1)[0].lower()
        if scheme_candidate in ("javascript", "data", "vbscript", "file"):
            raise HTTPException(status_code=400, detail="Only http:// and https:// access URLs are allowed.")
    return f"http://{cleaned}"


def parse_ipv4_network(cidr: str) -> ipaddress.IPv4Network:
    try:
        net = ipaddress.ip_network(cidr.strip(), strict=True)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid IPv4 CIDR '{cidr}': {exc}") from exc
    if not isinstance(net, ipaddress.IPv4Network):
        raise HTTPException(status_code=400, detail="Only IPv4 CIDRs are supported in v1.")
    return net


def validate_subnet_cidr(
    db: Session,
    site_id: int,
    cidr: str,
    gateway_ip: str | None = None,
    dhcp_start: str | None = None,
    dhcp_end: str | None = None,
    exclude_id: int | None = None,
) -> str:
    net = parse_ipv4_network(cidr)

    existing_q = db.query(Subnet).filter(Subnet.site_id == site_id)
    if exclude_id is not None:
        existing_q = existing_q.filter(Subnet.id != exclude_id)
    for other in existing_q.all():
        other_net = ipaddress.ip_network(other.cidr, strict=False)
        if net.overlaps(other_net):
            raise HTTPException(
                status_code=409,
                detail=f"CIDR {net} overlaps with existing subnet {other.cidr} in this site.",
            )

    if gateway_ip:
        try:
            gw = ipaddress.IPv4Address(gateway_ip.strip())
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=f"Invalid gateway IP '{gateway_ip}'.") from exc
        if gw not in net:
            raise HTTPException(status_code=400, detail=f"Gateway IP {gw} must be inside {net}.")

    start_obj = None
    end_obj = None
    if dhcp_start:
        try:
            start_obj = ipaddress.IPv4Address(dhcp_start.strip())
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=f"Invalid DHCP start IP '{dhcp_start}'.") from exc
        if start_obj not in net:
            raise HTTPException(status_code=400, detail=f"DHCP start IP {start_obj} must be inside {net}.")

    if dhcp_end:
        try:
            end_obj = ipaddress.IPv4Address(dhcp_end.strip())
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=f"Invalid DHCP end IP '{dhcp_end}'.") from exc
        if end_obj not in net:
            raise HTTPException(status_code=400, detail=f"DHCP end IP {end_obj} must be inside {net}.")

    if start_obj and end_obj and start_obj > end_obj:
        raise HTTPException(status_code=400, detail="DHCP start IP must be less than or equal to DHCP end IP.")

    return str(net)


def validate_ip_in_subnet(subnet: Subnet, ip_str: str) -> tuple[str, int]:
    net = ipaddress.ip_network(subnet.cidr, strict=False)
    try:
        ip_obj = ipaddress.IPv4Address(ip_str.strip())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid IPv4 address '{ip_str}'.") from exc

    if ip_obj not in net:
        raise HTTPException(status_code=400, detail=f"IP address {ip_obj} is outside subnet {net}.")

    if net.prefixlen <= 30:
        if ip_obj == net.network_address:
            raise HTTPException(status_code=400, detail=f"IP address {ip_obj} is the network address of {net}.")
        if ip_obj == net.broadcast_address:
            raise HTTPException(status_code=400, detail=f"IP address {ip_obj} is the broadcast address of {net}.")

    return str(ip_obj), int(ip_obj)


def compute_subnet_read(subnet: Subnet) -> SubnetRead:
    net = ipaddress.ip_network(subnet.cidr, strict=False)
    if net.prefixlen <= 30:
        total_usable = net.num_addresses - 2
    else:
        total_usable = net.num_addresses

    allocated_ips = {ip.ip_address for ip in subnet.ip_addresses}
    allocated_count = len(allocated_ips)
    utilization_pct = round((allocated_count / total_usable) * 100, 1) if total_usable > 0 else 0.0

    gw = subnet.gateway_ip.strip() if subnet.gateway_ip else None
    next_available = None
    hosts_iter = net.hosts() if net.prefixlen <= 30 else iter(net)
    for host in hosts_iter:
        h_str = str(host)
        if h_str == gw or h_str in allocated_ips:
            continue
        next_available = h_str
        break

    return SubnetRead(
        id=subnet.id,
        cidr=subnet.cidr,
        site_id=subnet.site_id,
        vlan_id=subnet.vlan_id,
        gateway_ip=subnet.gateway_ip,
        dhcp_start=subnet.dhcp_start,
        dhcp_end=subnet.dhcp_end,
        status=subnet.status,  # type: ignore[arg-type]
        description=subnet.description,
        site_name=subnet.site.name if subnet.site else None,
        vlan_name=subnet.vlan.name if subnet.vlan else None,
        vlan_tag=subnet.vlan.vlan_id if subnet.vlan else None,
        vlan_color=subnet.vlan.color if subnet.vlan else None,
        total_usable=total_usable,
        allocated_count=allocated_count,
        utilization_pct=utilization_pct,
        next_available_ip=next_available,
        network_address=str(net.network_address),
        broadcast_address=str(net.broadcast_address),
        prefix_len=net.prefixlen,
    )


def build_subnet_grid(subnet: Subnet, page: int = 0) -> SubnetGridResponse:
    net = ipaddress.ip_network(subnet.cidr, strict=False)
    page_size = 256
    total_addresses = net.num_addresses
    total_pages = max(1, math.ceil(total_addresses / page_size))
    safe_page = max(0, min(page, total_pages - 1))

    start_int = int(net.network_address) + safe_page * page_size
    end_int = min(int(net.broadcast_address), start_int + page_size - 1)

    if total_addresses <= page_size:
        page_cidr = str(net)
    else:
        page_cidr = str(ipaddress.ip_network((start_int, 24), strict=False))

    records_by_ip: dict[str, IPAddress] = {r.ip_address: r for r in subnet.ip_addresses}
    gw_str = subnet.gateway_ip.strip() if subnet.gateway_ip else None
    dhcp_start_int = int(ipaddress.IPv4Address(subnet.dhcp_start.strip())) if subnet.dhcp_start else None
    dhcp_end_int = int(ipaddress.IPv4Address(subnet.dhcp_end.strip())) if subnet.dhcp_end else None

    net_addr_int = int(net.network_address)
    bcast_addr_int = int(net.broadcast_address)

    slots: list[SubnetGridSlot] = []
    for ip_int in range(start_int, end_int + 1):
        ip_str = str(ipaddress.IPv4Address(ip_int))
        rec = records_by_ip.get(ip_str)
        if rec is not None:
            slots.append(
                SubnetGridSlot(
                    ip=ip_str,
                    status=rec.status,  # type: ignore[arg-type]
                    ip_record_id=rec.id,
                    hostname=rec.hostname,
                    mac_address=rec.mac_address,
                    device_id=rec.device_id,
                    device_name=rec.device.name if rec.device else None,
                    interface_name=rec.interface_name,
                    access_url=rec.access_url,
                    description=rec.description,
                )
            )
        elif net.prefixlen <= 30 and ip_int == net_addr_int:
            slots.append(SubnetGridSlot(ip=ip_str, status="network"))
        elif net.prefixlen <= 30 and ip_int == bcast_addr_int:
            slots.append(SubnetGridSlot(ip=ip_str, status="broadcast"))
        elif gw_str and ip_str == gw_str:
            slots.append(SubnetGridSlot(ip=ip_str, status="gateway"))
        elif dhcp_start_int is not None and dhcp_end_int is not None and dhcp_start_int <= ip_int <= dhcp_end_int:
            slots.append(SubnetGridSlot(ip=ip_str, status="dhcp_pool"))
        else:
            slots.append(SubnetGridSlot(ip=ip_str, status="free"))

    return SubnetGridResponse(
        subnet=compute_subnet_read(subnet),
        page=safe_page,
        total_pages=total_pages,
        page_cidr=page_cidr,
        slots=slots,
    )


def validate_rack_placement(
    db: Session,
    site_id: int,
    rack_id: int | None,
    u_pos: int | None,
    u_height: int,
    exclude_device_id: int | None = None,
) -> None:
    if rack_id is None:
        return
    rack = db.get(Rack, rack_id)
    if rack is None:
        raise HTTPException(status_code=404, detail=f"Rack {rack_id} not found.")
    if rack.site_id != site_id:
        raise HTTPException(status_code=400, detail="Device and rack must belong to the same site.")
    if u_pos is None:
        return
    if u_pos < 1 or u_pos + u_height - 1 > rack.total_u_height:
        raise HTTPException(
            status_code=400,
            detail=f"Device occupies U{u_pos}–U{u_pos + u_height - 1}, outside rack range 1–{rack.total_u_height}U.",
        )

    other_q = db.query(Device).filter(Device.rack_id == rack_id, Device.rack_u_position.isnot(None))
    if exclude_device_id is not None:
        other_q = other_q.filter(Device.id != exclude_device_id)

    new_start = u_pos
    new_end = u_pos + u_height - 1
    for other in other_q.all():
        assert other.rack_u_position is not None
        o_start = other.rack_u_position
        o_end = other.rack_u_position + other.rack_u_height - 1
        if not (new_end < o_start or new_start > o_end):
            raise HTTPException(
                status_code=409,
                detail=f"Rack U-slot U{new_start}–U{new_end} overlaps with '{other.name}' (U{o_start}–U{o_end}).",
            )
