from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session, joinedload, selectinload

from app.models import (
    Device,
    IPAddress,
    Link,
    Rack,
    Site,
    Subnet,
    TopologyAnnotation,
    TopologyLayout,
    VLAN,
    VPN,
    WirelessSSID,
)
from app.schemas import TopologyAnnotationRead, TopologyResponse


def _scope_key(mode: str, site_id: int | None, vlan_id: int | None, role: str | None) -> str:
    return f"site={site_id or 'all'}:vlan={vlan_id or 'all'}:role={role or 'all'}"


def _device_node_data(dev: Device) -> dict[str, Any]:
    primary_ip = dev.primary_ip.ip_address if dev.primary_ip else None
    ips = [
        {
            "id": ip.id,
            "ip_address": ip.ip_address,
            "ip_version": ip.ip_version,
            "status": ip.status,
            "interface_name": ip.interface_name,
            "access_url": ip.access_url,
            "hostname": ip.hostname,
            "subnet_cidr": ip.subnet.cidr if ip.subnet else None,
            "vlan_name": ip.subnet.vlan.name if (ip.subnet and ip.subnet.vlan) else None,
            "vlan_tag": ip.subnet.vlan.vlan_id if (ip.subnet and ip.subnet.vlan) else None,
            "vlan_color": ip.subnet.vlan.color if (ip.subnet and ip.subnet.vlan) else None,
        }
        for ip in dev.ip_addresses
    ]
    ip_versions = sorted({ip.ip_version for ip in dev.ip_addresses})
    ipv4_addresses = [ip.ip_address for ip in dev.ip_addresses if ip.ip_version == 4]
    ipv6_addresses = [ip.ip_address for ip in dev.ip_addresses if ip.ip_version == 6]

    vlans = []
    seen_vlan_ids = set()
    for ip in dev.ip_addresses:
        if ip.subnet and ip.subnet.vlan and ip.subnet.vlan.id not in seen_vlan_ids:
            v = ip.subnet.vlan
            seen_vlan_ids.add(v.id)
            vlans.append({"id": v.id, "vlan_id": v.vlan_id, "name": v.name, "color": v.color})

    rack_label = None
    if dev.rack:
        if dev.rack_u_position:
            end_u = dev.rack_u_position + dev.rack_u_height - 1
            rack_label = f"{dev.rack.name} · U{dev.rack_u_position}" + (f"–U{end_u}" if end_u > dev.rack_u_position else "")
        else:
            rack_label = dev.rack.name

    return {
        "kind": "device",
        "device_id": dev.id,
        "label": dev.name,
        "role": dev.role,
        "manufacturer": dev.manufacturer,
        "model": dev.model,
        "serial_number": dev.serial_number,
        "mac_address": dev.mac_address,
        "primary_ip": primary_ip,
        "ip_versions": ip_versions,
        "ipv4_addresses": ipv4_addresses,
        "ipv6_addresses": ipv6_addresses,
        "management_url": dev.management_url,
        "site_id": dev.site_id,
        "site_name": dev.site.name if dev.site else None,
        "rack_id": dev.rack_id,
        "rack_label": rack_label,
        "rack_u_position": dev.rack_u_position,
        "rack_u_height": dev.rack_u_height,
        "parent_device_id": dev.parent_device_id,
        "color": dev.color,
        "ips": ips,
        "vlans": vlans,
        "notes": dev.notes,
        "custom_fields": dev.custom_fields or {},
    }


def _build_link_edge(lk: Link, compact_label: bool = False) -> dict[str, Any]:
    label_parts = []
    if lk.speed:
        label_parts.append(lk.speed)
    if not compact_label and (lk.source_interface or lk.target_interface):
        label_parts.append(f"{lk.source_interface} ↔ {lk.target_interface}".strip(" ↔"))
    edge: dict[str, Any] = {
        "id": f"link-{lk.id}",
        "source": f"device-{lk.source_device_id}",
        "target": f"device-{lk.target_device_id}",
        "label": " · ".join(label_parts) if label_parts else lk.link_type,
        "type": "default",
        "animated": lk.link_type in ("vpn", "virtual"),
        "data": {
            "kind": "link",
            "link_id": lk.id,
            "link_type": lk.link_type,
            "speed": lk.speed,
            "source_device_id": lk.source_device_id,
            "target_device_id": lk.target_device_id,
            "source_interface": lk.source_interface,
            "target_interface": lk.target_interface,
            "source_handle": lk.source_handle,
            "target_handle": lk.target_handle,
            "untagged_vlan_id": lk.untagged_vlan_id,
            "untagged_vlan_tag": lk.untagged_vlan.vlan_id if lk.untagged_vlan else None,
            "untagged_vlan_name": lk.untagged_vlan.name if lk.untagged_vlan else None,
            "untagged_vlan_color": lk.untagged_vlan.color if lk.untagged_vlan else None,
            "tagged_vlan_ids": [v.id for v in lk.tagged_vlans],
            "tagged_vlan_tags": [v.vlan_id for v in lk.tagged_vlans],
            "notes": lk.notes,
            "custom_fields": lk.custom_fields or {},
        },
    }
    if lk.source_handle:
        edge["sourceHandle"] = lk.source_handle
    if lk.target_handle:
        edge["targetHandle"] = lk.target_handle
    return edge


def _append_wireless_and_vpns(
    db: Session,
    nodes: list[dict[str, Any]],
    edges: list[dict[str, Any]],
    saved_pos: dict[str, dict[str, float]],
    device_ids: set[int],
    site_id: int | None,
    vlan_id: int | None,
    role: str | None,
    site_group_map: dict[int, str] | None = None,
) -> None:
    ssids = (
        db.query(WirelessSSID)
        .options(joinedload(WirelessSSID.broadcasting_aps), joinedload(WirelessSSID.vlan))
        .all()
    )
    for s in ssids:
        if site_id is not None and s.site_id != site_id:
            continue
        if vlan_id is not None and s.vlan_id != vlan_id:
            continue
        matching_aps = [ap for ap in s.broadcasting_aps if ap.id in device_ids]
        if not matching_aps and role:
            continue
        nid = f"ssid-{s.id}"
        node: dict[str, Any] = {
            "id": nid,
            "type": "wirelessNode",
            "position": saved_pos.get(nid, {"x": 0, "y": 0}),
            "data": {
                "kind": "wireless",
                "ssid_id": s.id,
                "label": s.ssid,
                "security": s.security,
                "bands": s.bands,
                "vlan_tag": s.vlan.vlan_id if s.vlan else None,
                "vlan_color": s.vlan.color if s.vlan else "#8b5cf6",
                "hidden": s.hidden,
                "notes": s.notes,
            },
        }
        if site_group_map and s.site_id in site_group_map:
            node["parentId"] = site_group_map[s.site_id]
        nodes.append(node)
        for ap in matching_aps:
            edges.append({
                "id": f"ssid-{s.id}-ap-{ap.id}",
                "source": f"device-{ap.id}",
                "target": nid,
                "label": "Wi-Fi",
                "type": "default",
                "data": {"kind": "wireless", "link_type": "wireless"},
            })

    vpns = db.query(VPN).options(joinedload(VPN.gateway_device)).all()
    for v in vpns:
        if site_id is not None or role or vlan_id is not None:
            if v.gateway_device_id is None or v.gateway_device_id not in device_ids:
                continue
        nid = f"vpn-{v.id}"
        vpn_node: dict[str, Any] = {
            "id": nid,
            "type": "vpnNode",
            "position": saved_pos.get(nid, {"x": 0, "y": 0}),
            "data": {
                "kind": "vpn",
                "vpn_id": v.id,
                "label": v.name,
                "protocol": v.protocol,
                "tunnel_subnet": v.tunnel_subnet,
                "endpoint": v.endpoint,
                "peer_count": len(v.peers or []),
                "notes": v.notes,
            },
        }
        if (
            site_group_map
            and v.gateway_device is not None
            and v.gateway_device.site_id in site_group_map
        ):
            vpn_node["parentId"] = site_group_map[v.gateway_device.site_id]
        nodes.append(vpn_node)
        if v.gateway_device_id and v.gateway_device_id in device_ids:
            edges.append({
                "id": f"vpn-{v.id}-gw-{v.gateway_device_id}",
                "source": f"device-{v.gateway_device_id}",
                "target": nid,
                "label": v.protocol,
                "type": "default",
                "animated": True,
                "data": {"kind": "vpn", "link_type": "vpn"},
            })


def build_topology(
    db: Session,
    mode: str = "physical",
    site_id: int | None = None,
    vlan_id: int | None = None,
    role: str | None = None,
) -> TopologyResponse:
    valid_mode = mode if mode in ("physical", "logical", "rack", "site") else "physical"
    scope = _scope_key(valid_mode, site_id, vlan_id, role)
    saved_rows = (
        db.query(TopologyLayout)
        .filter(TopologyLayout.view_mode == valid_mode, TopologyLayout.scope_key == scope)
        .all()
    )
    saved_pos: dict[str, dict[str, float]] = {
        r.node_id: {"x": r.x, "y": r.y} for r in saved_rows
    }
    saved_size: dict[str, dict[str, float]] = {
        r.node_id: {
            **({"width": r.width} if r.width is not None else {}),
            **({"height": r.height} if r.height is not None else {}),
        }
        for r in saved_rows
        if r.width is not None or r.height is not None
    }
    annotations = (
        db.query(TopologyAnnotation)
        .filter(TopologyAnnotation.view_mode == valid_mode, TopologyAnnotation.scope_key == scope)
        .order_by(TopologyAnnotation.id)
        .all()
    )

    dev_q = db.query(Device).options(
        joinedload(Device.site),
        joinedload(Device.rack),
        joinedload(Device.primary_ip),
        selectinload(Device.ip_addresses).joinedload(IPAddress.subnet).joinedload(Subnet.vlan),
    )
    if site_id is not None:
        dev_q = dev_q.filter(Device.site_id == site_id)
    if role:
        dev_q = dev_q.filter(Device.role == role)
    devices = dev_q.all()

    links = (
        db.query(Link)
        .options(joinedload(Link.untagged_vlan), selectinload(Link.tagged_vlans))
        .all()
    )

    if vlan_id is not None:
        l2_vlan_device_ids: set[int] = set()
        for lk in links:
            carries_vlan = lk.untagged_vlan_id == vlan_id or any(tv.id == vlan_id for tv in lk.tagged_vlans)
            if carries_vlan:
                l2_vlan_device_ids.add(lk.source_device_id)
                l2_vlan_device_ids.add(lk.target_device_id)
        for ws in db.query(WirelessSSID).options(selectinload(WirelessSSID.broadcasting_aps)).filter(WirelessSSID.vlan_id == vlan_id).all():
            for ap in ws.broadcasting_aps:
                l2_vlan_device_ids.add(ap.id)

        devices = [
            d for d in devices
            if d.id in l2_vlan_device_ids
            or any(ip.subnet and ip.subnet.vlan_id == vlan_id for ip in d.ip_addresses)
        ]

    device_ids = {d.id for d in devices}

    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []

    if valid_mode == "physical":
        for dev in devices:
            nid = f"device-{dev.id}"
            nodes.append({
                "id": nid,
                "type": "deviceNode",
                "position": saved_pos.get(nid, {"x": 0, "y": 0}),
                **saved_size.get(nid, {}),
                "data": _device_node_data(dev),
            })

        for lk in links:
            if lk.source_device_id in device_ids and lk.target_device_id in device_ids:
                edges.append(_build_link_edge(lk, compact_label=False))

        _append_wireless_and_vpns(db, nodes, edges, saved_pos, device_ids, site_id, vlan_id, role)

    elif valid_mode == "logical":
        vlan_groups: dict[int, VLAN] = {}
        dev_to_group: dict[int, str] = {}

        for dev in devices:
            primary_vlan = None
            if dev.primary_ip and dev.primary_ip.subnet and dev.primary_ip.subnet.vlan:
                primary_vlan = dev.primary_ip.subnet.vlan
            else:
                for ip in dev.ip_addresses:
                    if ip.subnet and ip.subnet.vlan:
                        primary_vlan = ip.subnet.vlan
                        break
            if primary_vlan is not None:
                vlan_groups[primary_vlan.id] = primary_vlan
                dev_to_group[dev.id] = f"vlan-group-{primary_vlan.id}"

        group_counts: dict[str, int] = {}
        for gid in dev_to_group.values():
            group_counts[gid] = group_counts.get(gid, 0) + 1

        for v in vlan_groups.values():
            gid = f"vlan-group-{v.id}"
            nodes.append({
                "id": gid,
                "type": "groupNode",
                "position": saved_pos.get(gid, {"x": 0, "y": 0}),
                "data": {
                    "kind": "group",
                    "group_type": "vlan",
                    "label": f"VLAN {v.vlan_id} · {v.name}",
                    "subtitle": f"{group_counts.get(gid, 0)} devices",
                    "color": v.color,
                    "vlan_id": v.vlan_id,
                    "description": v.description,
                },
            })

        # Emit parent devices before child devices so React Flow resolves parentId cleanly
        dev_by_id = {d.id: d for d in devices}
        emitted_devs: set[int] = set()
        ordered_logical_devs: list[Device] = []

        def _visit_dev(d: Device, visiting: set[int]) -> None:
            if d.id in emitted_devs or d.id in visiting:
                return
            visiting.add(d.id)
            if d.parent_device_id and d.parent_device_id in dev_by_id:
                _visit_dev(dev_by_id[d.parent_device_id], visiting)
            visiting.discard(d.id)
            emitted_devs.add(d.id)
            ordered_logical_devs.append(d)

        for d in devices:
            _visit_dev(d, set())

        for dev in ordered_logical_devs:
            nid = f"device-{dev.id}"
            node: dict[str, Any] = {
                "id": nid,
                "type": "deviceNode",
                "position": saved_pos.get(nid, {"x": 0, "y": 0}),
                **saved_size.get(nid, {}),
                "data": _device_node_data(dev),
            }
            if dev.parent_device_id and dev.parent_device_id in device_ids and dev.parent_device_id != dev.id:
                node["parentId"] = f"device-{dev.parent_device_id}"
                node["data"]["is_nested_child"] = True
            elif dev.id in dev_to_group:
                node["parentId"] = dev_to_group[dev.id]
            nodes.append(node)

        for lk in links:
            if lk.source_device_id in device_ids and lk.target_device_id in device_ids:
                edges.append(_build_link_edge(lk, compact_label=True))

        for dev in devices:
            if dev.parent_device_id and dev.parent_device_id in device_ids:
                edges.append({
                    "id": f"host-{dev.parent_device_id}-child-{dev.id}",
                    "source": f"device-{dev.parent_device_id}",
                    "target": f"device-{dev.id}",
                    "label": "virtual",
                    "type": "default",
                    "animated": True,
                    "data": {"kind": "virtual", "link_type": "virtual"},
                })

    elif valid_mode == "rack":
        racks_by_id: dict[int, Rack] = {}
        rack_dev_counts: dict[int, int] = {}
        rack_used_u: dict[int, int] = {}
        for dev in devices:
            if dev.rack_id and dev.rack:
                racks_by_id[dev.rack_id] = dev.rack
                rack_dev_counts[dev.rack_id] = rack_dev_counts.get(dev.rack_id, 0) + 1
                rack_used_u[dev.rack_id] = rack_used_u.get(dev.rack_id, 0) + (dev.rack_u_height or 1)

        for rid, rack in racks_by_id.items():
            gid = f"rack-group-{rid}"
            nodes.append({
                "id": gid,
                "type": "groupNode",
                "position": saved_pos.get(gid, {"x": 0, "y": 0}),
                "data": {
                    "kind": "group",
                    "group_type": "rack",
                    "label": rack.name,
                    "subtitle": f"{rack_used_u.get(rid, 0)}/{rack.total_u_height}U · {rack_dev_counts.get(rid, 0)} devices",
                    "color": "#0ea5e9",
                    "description": rack.description,
                },
            })

        # Sort devices by rack U position descending for cleaner top-down ordering
        sorted_devices = sorted(
            devices,
            key=lambda d: (0 if d.rack_id else 1, -(d.rack_u_position or 0), d.name),
        )
        for dev in sorted_devices:
            nid = f"device-{dev.id}"
            node = {
                "id": nid,
                "type": "deviceNode",
                "position": saved_pos.get(nid, {"x": 0, "y": 0}),
                **saved_size.get(nid, {}),
                "data": _device_node_data(dev),
            }
            if dev.rack_id and dev.rack_id in racks_by_id:
                node["parentId"] = f"rack-group-{dev.rack_id}"
            nodes.append(node)

        for lk in links:
            if lk.source_device_id in device_ids and lk.target_device_id in device_ids:
                edges.append(_build_link_edge(lk, compact_label=True))

    else:
        # Site grouping mode: hawk's-eye multi-site view
        sites_by_id: dict[int, Site] = {}
        site_dev_counts: dict[int, int] = {}
        for dev in devices:
            if dev.site:
                sites_by_id[dev.site_id] = dev.site
                site_dev_counts[dev.site_id] = site_dev_counts.get(dev.site_id, 0) + 1

        site_colors = ["#6366f1", "#10b981", "#f59e0b", "#06b6d4", "#ec4899", "#8b5cf6"]
        site_group_map: dict[int, str] = {}
        for idx, (sid, site) in enumerate(sites_by_id.items()):
            gid = f"site-group-{sid}"
            site_group_map[sid] = gid
            nodes.append({
                "id": gid,
                "type": "groupNode",
                "position": saved_pos.get(gid, {"x": 0, "y": 0}),
                "data": {
                    "kind": "group",
                    "group_type": "site",
                    "label": site.name,
                    "subtitle": f"{site.location or 'Site'} · {site_dev_counts.get(sid, 0)} devices",
                    "color": site_colors[idx % len(site_colors)],
                    "description": site.description,
                },
            })

        for dev in devices:
            nid = f"device-{dev.id}"
            node = {
                "id": nid,
                "type": "deviceNode",
                "position": saved_pos.get(nid, {"x": 0, "y": 0}),
                **saved_size.get(nid, {}),
                "data": _device_node_data(dev),
            }
            if dev.site_id in site_group_map:
                node["parentId"] = site_group_map[dev.site_id]
            nodes.append(node)

        for lk in links:
            if lk.source_device_id in device_ids and lk.target_device_id in device_ids:
                edges.append(_build_link_edge(lk, compact_label=True))

        _append_wireless_and_vpns(
            db, nodes, edges, saved_pos, device_ids, site_id, vlan_id, role, site_group_map=site_group_map
        )

    return TopologyResponse(
        mode=valid_mode,  # type: ignore[arg-type]
        scope_key=scope,
        has_saved_layout=len(saved_pos) > 0,
        nodes=nodes,
        edges=edges,
        annotations=[TopologyAnnotationRead.model_validate(a) for a in annotations],
    )
