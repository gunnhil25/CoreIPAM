from __future__ import annotations

import ipaddress
import math

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models import Device, IPAddress, Rack, Subnet
from app.schemas import SubnetGridResponse, SubnetGridSlot, SubnetRead

IPNetwork = ipaddress.IPv4Network | ipaddress.IPv6Network
IPAddr = ipaddress.IPv4Address | ipaddress.IPv6Address

MAX_SAFE_JS_INT = (1 << 53) - 1


def make_ip_sort_key(ip_obj: IPAddr) -> str:
    return f"{ip_obj.version}:{int(ip_obj):032x}"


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


def parse_ip_network(cidr: str) -> IPNetwork:
    try:
        return ipaddress.ip_network(cidr.strip(), strict=True)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid IPv4/IPv6 CIDR '{cidr}': {exc}") from exc


def validate_subnet_cidr(
    db: Session,
    site_id: int,
    cidr: str,
    gateway_ip: str | None = None,
    dhcp_start: str | None = None,
    dhcp_end: str | None = None,
    exclude_id: int | None = None,
) -> tuple[str, int]:
    net = parse_ip_network(cidr)

    existing_q = db.query(Subnet).filter(Subnet.site_id == site_id, Subnet.ip_version == net.version)
    if exclude_id is not None:
        existing_q = existing_q.filter(Subnet.id != exclude_id)
    for other in existing_q.all():
        other_net = ipaddress.ip_network(other.cidr, strict=False)
        if other_net.version == net.version and net.overlaps(other_net):
            raise HTTPException(
                status_code=409,
                detail=f"CIDR {net} overlaps with existing subnet {other.cidr} in this site.",
            )

    gw_clean = gateway_ip.strip() if gateway_ip and gateway_ip.strip() else None
    ds_clean = dhcp_start.strip() if dhcp_start and dhcp_start.strip() else None
    de_clean = dhcp_end.strip() if dhcp_end and dhcp_end.strip() else None

    def _reject_net_bcast(addr: IPAddr, label: str) -> None:
        if isinstance(net, ipaddress.IPv4Network) and net.prefixlen <= 30:
            if addr == net.network_address:
                raise HTTPException(status_code=400, detail=f"{label} {addr} cannot be the network address of {net}.")
            if addr == net.broadcast_address:
                raise HTTPException(status_code=400, detail=f"{label} {addr} cannot be the broadcast address of {net}.")

    if gw_clean:
        try:
            gw = ipaddress.ip_address(gw_clean)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=f"Invalid gateway IP '{gateway_ip}'.") from exc
        if gw.version != net.version or gw not in net:
            raise HTTPException(status_code=400, detail=f"Gateway IP {gw} must be inside {net}.")
        _reject_net_bcast(gw, "Gateway IP")

    if (ds_clean is None) != (de_clean is None):
        raise HTTPException(status_code=400, detail="Both DHCP start and DHCP end IPs must be set together.")

    start_obj: IPAddr | None = None
    end_obj: IPAddr | None = None
    if ds_clean:
        try:
            start_obj = ipaddress.ip_address(ds_clean)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=f"Invalid DHCP start IP '{dhcp_start}'.") from exc
        if start_obj.version != net.version or start_obj not in net:
            raise HTTPException(status_code=400, detail=f"DHCP start IP {start_obj} must be inside {net}.")
        _reject_net_bcast(start_obj, "DHCP start IP")

    if de_clean:
        try:
            end_obj = ipaddress.ip_address(de_clean)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=f"Invalid DHCP end IP '{dhcp_end}'.") from exc
        if end_obj.version != net.version or end_obj not in net:
            raise HTTPException(status_code=400, detail=f"DHCP end IP {end_obj} must be inside {net}.")
        _reject_net_bcast(end_obj, "DHCP end IP")

    if start_obj and end_obj and int(start_obj) > int(end_obj):
        raise HTTPException(status_code=400, detail="DHCP start IP must be less than or equal to DHCP end IP.")

    return str(net), net.version


def validate_ip_in_subnet(subnet: Subnet, ip_str: str) -> tuple[str, int, int, str]:
    net = ipaddress.ip_network(subnet.cidr, strict=False)
    try:
        ip_obj = ipaddress.ip_address(ip_str.strip())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid IP address '{ip_str}'.") from exc

    if ip_obj.version != net.version:
        raise HTTPException(
            status_code=400,
            detail=f"IPv{ip_obj.version} address {ip_obj} does not match IPv{net.version} subnet {net}.",
        )

    if ip_obj not in net:
        raise HTTPException(status_code=400, detail=f"IP address {ip_obj} is outside subnet {net}.")

    if isinstance(net, ipaddress.IPv4Network) and net.prefixlen <= 30:
        if ip_obj == net.network_address:
            raise HTTPException(status_code=400, detail=f"IP address {ip_obj} is the network address of {net}.")
        if ip_obj == net.broadcast_address:
            raise HTTPException(status_code=400, detail=f"IP address {ip_obj} is the broadcast address of {net}.")

    ip_int_db = int(ip_obj) if ip_obj.version == 4 else 0
    return str(ip_obj), ip_int_db, ip_obj.version, make_ip_sort_key(ip_obj)


def _format_usable_display(net: IPNetwork, raw_usable: int) -> str:
    if isinstance(net, ipaddress.IPv4Network) or raw_usable <= 1_000_000:
        return f"{raw_usable:,}"
    host_bits = net.max_prefixlen - net.prefixlen
    return f"2^{host_bits}"


def compute_subnet_read(subnet: Subnet) -> SubnetRead:
    net = ipaddress.ip_network(subnet.cidr, strict=False)
    if isinstance(net, ipaddress.IPv4Network):
        raw_usable = net.num_addresses - 2 if net.prefixlen <= 30 else net.num_addresses
        supports_grid = True
        broadcast_str: str | None = str(net.broadcast_address)
    else:
        raw_usable = net.num_addresses
        supports_grid = net.prefixlen >= 120
        broadcast_str = None

    allocated_ips = {ip.ip_address for ip in subnet.ip_addresses}
    allocated_count = len(allocated_ips)
    if raw_usable <= 0:
        utilization_pct = 0.0
    elif raw_usable > 1_000_000_000:
        utilization_pct = 0.0
    else:
        utilization_pct = round((allocated_count / raw_usable) * 100, 1)

    gw = str(ipaddress.ip_address(subnet.gateway_ip.strip())) if subnet.gateway_ip and subnet.gateway_ip.strip() else None
    dhcp_start_int = (
        int(ipaddress.ip_address(subnet.dhcp_start.strip()))
        if subnet.dhcp_start and subnet.dhcp_start.strip()
        else None
    )
    dhcp_end_int = (
        int(ipaddress.ip_address(subnet.dhcp_end.strip()))
        if subnet.dhcp_end and subnet.dhcp_end.strip()
        else None
    )

    def _make_hosts_iter():
        if isinstance(net, ipaddress.IPv4Network):
            return net.hosts() if net.prefixlen <= 30 else iter(net)
        if net.prefixlen <= 126:
            first_host = int(net.network_address) + 1
            last_host = int(net.broadcast_address)
            return (ipaddress.IPv6Address(addr) for addr in range(first_host, last_host + 1))
        return iter(net)

    next_available = None
    fallback_in_dhcp = None
    for host in _make_hosts_iter():
        h_str = str(host)
        if h_str == gw or h_str in allocated_ips:
            continue
        if dhcp_start_int is not None and dhcp_end_int is not None and dhcp_start_int <= int(host) <= dhcp_end_int:
            if fallback_in_dhcp is None:
                fallback_in_dhcp = h_str
            continue
        next_available = h_str
        break

    if next_available is None:
        next_available = fallback_in_dhcp

    safe_total_usable = raw_usable if raw_usable <= MAX_SAFE_JS_INT else 0

    return SubnetRead(
        id=subnet.id,
        cidr=subnet.cidr,
        ip_version=net.version,  # type: ignore[arg-type]
        site_id=subnet.site_id,
        vlan_id=subnet.vlan_id,
        gateway_ip=subnet.gateway_ip,
        dhcp_start=subnet.dhcp_start,
        dhcp_end=subnet.dhcp_end,
        status=subnet.status,  # type: ignore[arg-type]
        description=subnet.description,
        custom_fields=subnet.custom_fields or {},
        site_name=subnet.site.name if subnet.site else None,
        vlan_name=subnet.vlan.name if subnet.vlan else None,
        vlan_tag=subnet.vlan.vlan_id if subnet.vlan else None,
        vlan_color=subnet.vlan.color if subnet.vlan else None,
        total_usable=safe_total_usable,
        total_usable_display=_format_usable_display(net, raw_usable),
        supports_grid=supports_grid,
        allocated_count=allocated_count,
        utilization_pct=utilization_pct,
        next_available_ip=next_available,
        network_address=str(net.network_address),
        broadcast_address=broadcast_str,
        prefix_len=net.prefixlen,
    )


def _record_to_slot(rec: IPAddress) -> SubnetGridSlot:
    return SubnetGridSlot(
        ip=rec.ip_address,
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


def build_subnet_grid(subnet: Subnet, page: int = 0) -> SubnetGridResponse:
    net = ipaddress.ip_network(subnet.cidr, strict=False)
    subnet_read = compute_subnet_read(subnet)
    allocated_slots = [_record_to_slot(rec) for rec in subnet.ip_addresses]

    # Large IPv6 prefixes (< /120, e.g. /64) use sparse allocation view instead of a 256-slot grid
    if isinstance(net, ipaddress.IPv6Network) and net.prefixlen < 120:
        return SubnetGridResponse(
            subnet=subnet_read,
            supports_grid=False,
            page=0,
            total_pages=0,
            page_cidr=str(net),
            slots=[],
            allocated_ips=allocated_slots,
        )

    page_size = 256
    total_addresses = net.num_addresses
    total_pages = max(1, math.ceil(total_addresses / page_size))
    safe_page = max(0, min(page, total_pages - 1))

    start_int = int(net.network_address) + safe_page * page_size
    end_int = min(int(net.broadcast_address), start_int + page_size - 1)

    if total_addresses <= page_size:
        page_cidr = str(net)
    elif isinstance(net, ipaddress.IPv4Network):
        page_cidr = str(ipaddress.ip_network((start_int, 24), strict=False))
    else:
        page_cidr = str(ipaddress.ip_network((start_int, 120), strict=False))

    records_by_ip: dict[str, IPAddress] = {r.ip_address: r for r in subnet.ip_addresses}
    gw_str = str(ipaddress.ip_address(subnet.gateway_ip.strip())) if subnet.gateway_ip else None
    dhcp_start_int = int(ipaddress.ip_address(subnet.dhcp_start.strip())) if subnet.dhcp_start else None
    dhcp_end_int = int(ipaddress.ip_address(subnet.dhcp_end.strip())) if subnet.dhcp_end else None

    net_addr_int = int(net.network_address)
    bcast_addr_int = int(net.broadcast_address)
    addr_cls = ipaddress.IPv4Address if isinstance(net, ipaddress.IPv4Network) else ipaddress.IPv6Address

    slots: list[SubnetGridSlot] = []
    for ip_int in range(start_int, end_int + 1):
        ip_str = str(addr_cls(ip_int))
        rec = records_by_ip.get(ip_str)
        if rec is not None:
            slots.append(_record_to_slot(rec))
        elif isinstance(net, ipaddress.IPv4Network) and net.prefixlen <= 30 and ip_int == net_addr_int:
            slots.append(SubnetGridSlot(ip=ip_str, status="network"))
        elif isinstance(net, ipaddress.IPv4Network) and net.prefixlen <= 30 and ip_int == bcast_addr_int:
            slots.append(SubnetGridSlot(ip=ip_str, status="broadcast"))
        elif gw_str and ip_str == gw_str:
            slots.append(SubnetGridSlot(ip=ip_str, status="gateway"))
        elif dhcp_start_int is not None and dhcp_end_int is not None and dhcp_start_int <= ip_int <= dhcp_end_int:
            slots.append(SubnetGridSlot(ip=ip_str, status="dhcp_pool"))
        else:
            slots.append(SubnetGridSlot(ip=ip_str, status="free"))

    return SubnetGridResponse(
        subnet=subnet_read,
        supports_grid=True,
        page=safe_page,
        total_pages=total_pages,
        page_cidr=page_cidr,
        slots=slots,
        allocated_ips=allocated_slots,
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
        if u_pos is not None:
            raise HTTPException(status_code=400, detail="Cannot set a rack U position without assigning a rack.")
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
