from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session, joinedload

from app.models import Device, IPAddress, Link, Subnet, TopologyLayout, VLAN, VPN, WirelessSSID
from app.schemas import TopologyResponse


def _scope_key(mode: str, site_id: int | None, vlan_id: int | None, role: str | None) -> str:
    return f"site={site_id or 'all'}:vlan={vlan_id or 'all'}:role={role or 'all'}"


def _device_node_data(dev: Device) -> dict[str, Any]:
    primary_ip = dev.primary_ip.ip_address if dev.primary_ip else None
    ips = [
        {
            "id": ip.id,
            "ip_address": ip.ip_address,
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
        "primary_ip": primary_ip,
        "management_url": dev.management_url,
        "site_name": dev.site.name if dev.site else None,
        "rack_label": rack_label,
        "parent_device_id": dev.parent_device_id,
        "ips": ips,
        "vlans": vlans,
        "notes": dev.notes,
    }


def build_topology(
    db: Session,
    mode: str = "physical",
    site_id: int | None = None,
    vlan_id: int | None = None,
    role: str | None = None,
) -> TopologyResponse:
    scope = _scope_key(mode, site_id, vlan_id, role)
    saved_rows = (
        db.query(TopologyLayout)
        .filter(TopologyLayout.view_mode == mode, TopologyLayout.scope_key == scope)
        .all()
    )
    saved_pos: dict[str, dict[str, float]] = {
        r.node_id: {"x": r.x, "y": r.y} for r in saved_rows
    }

    dev_q = db.query(Device).options(
        joinedload(Device.site),
        joinedload(Device.rack),
        joinedload(Device.primary_ip),
        joinedload(Device.ip_addresses).joinedload(IPAddress.subnet).joinedload(Subnet.vlan),
    )
    if site_id is not None:
        dev_q = dev_q.filter(Device.site_id == site_id)
    if role:
        dev_q = dev_q.filter(Device.role == role)
    devices = dev_q.all()

    if vlan_id is not None:
        devices = [
            d for d in devices
            if any(ip.subnet and ip.subnet.vlan_id == vlan_id for ip in d.ip_addresses)
        ]

    device_ids = {d.id for d in devices}
    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []

    if mode == "physical":
        for dev in devices:
            nid = f"device-{dev.id}"
            pos = saved_pos.get(nid, {"x": 0, "y": 0})
            nodes.append({
                "id": nid,
                "type": "deviceNode",
                "position": pos,
                "data": _device_node_data(dev),
            })

        links = db.query(Link).all()
        for lk in links:
            if lk.source_device_id in device_ids and lk.target_device_id in device_ids:
                label_parts = []
                if lk.speed:
                    label_parts.append(lk.speed)
                if lk.source_interface or lk.target_interface:
                    label_parts.append(f"{lk.source_interface} ↔ {lk.target_interface}".strip(" ↔"))
                edges.append({
                    "id": f"link-{lk.id}",
                    "source": f"device-{lk.source_device_id}",
                    "target": f"device-{lk.target_device_id}",
                    "label": " · ".join(label_parts) if label_parts else lk.link_type,
                    "type": "smoothstep",
                    "animated": lk.link_type == "vpn",
                    "data": {
                        "link_type": lk.link_type,
                        "speed": lk.speed,
                        "source_interface": lk.source_interface,
                        "target_interface": lk.target_interface,
                    },
                })

        ssids = db.query(WirelessSSID).options(joinedload(WirelessSSID.broadcasting_aps), joinedload(WirelessSSID.vlan)).all()
        for s in ssids:
            if site_id is not None and s.site_id != site_id:
                continue
            if vlan_id is not None and s.vlan_id != vlan_id:
                continue
            matching_aps = [ap for ap in s.broadcasting_aps if ap.id in device_ids]
            if not matching_aps and role:
                continue
            nid = f"ssid-{s.id}"
            nodes.append({
                "id": nid,
                "type": "wirelessNode",
                "position": saved_pos.get(nid, {"x": 0, "y": 0}),
                "data": {
                    "kind": "wireless",
                    "label": s.ssid,
                    "security": s.security,
                    "bands": s.bands,
                    "vlan_tag": s.vlan.vlan_id if s.vlan else None,
                    "vlan_color": s.vlan.color if s.vlan else "#8b5cf6",
                    "hidden": s.hidden,
                    "notes": s.notes,
                },
            })
            for ap in matching_aps:
                edges.append({
                    "id": f"ssid-{s.id}-ap-{ap.id}",
                    "source": f"device-{ap.id}",
                    "target": nid,
                    "label": "Wi-Fi",
                    "type": "smoothstep",
                    "data": {"link_type": "wireless"},
                })

        vpns = db.query(VPN).all()
        for v in vpns:
            if v.gateway_device_id is not None and v.gateway_device_id not in device_ids and (site_id or role or vlan_id):
                continue
            nid = f"vpn-{v.id}"
            nodes.append({
                "id": nid,
                "type": "vpnNode",
                "position": saved_pos.get(nid, {"x": 0, "y": 0}),
                "data": {
                    "kind": "vpn",
                    "label": v.name,
                    "protocol": v.protocol,
                    "tunnel_subnet": v.tunnel_subnet,
                    "endpoint": v.endpoint,
                    "peer_count": len(v.peers or []),
                    "notes": v.notes,
                },
            })
            if v.gateway_device_id and v.gateway_device_id in device_ids:
                edges.append({
                    "id": f"vpn-{v.id}-gw-{v.gateway_device_id}",
                    "source": f"device-{v.gateway_device_id}",
                    "target": nid,
                    "label": v.protocol,
                    "type": "smoothstep",
                    "animated": True,
                    "data": {"link_type": "vpn"},
                })
    else:
        # Logical mode: group by VLAN/Subnet, nest VMs/LXCs under hypervisors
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

        for v in vlan_groups.values():
            gid = f"vlan-group-{v.id}"
            nodes.append({
                "id": gid,
                "type": "groupNode",
                "position": saved_pos.get(gid, {"x": 0, "y": 0}),
                "data": {
                    "kind": "group",
                    "label": f"VLAN {v.vlan_id} · {v.name}",
                    "color": v.color,
                    "vlan_id": v.vlan_id,
                    "description": v.description,
                },
            })

        # Add hypervisor/parent device nodes first
        for dev in devices:
            nid = f"device-{dev.id}"
            node: dict[str, Any] = {
                "id": nid,
                "type": "deviceNode",
                "position": saved_pos.get(nid, {"x": 0, "y": 0}),
                "data": _device_node_data(dev),
            }
            if dev.parent_device_id and dev.parent_device_id in device_ids:
                node["parentId"] = f"device-{dev.parent_device_id}"
                node["data"]["is_nested_child"] = True
            elif dev.id in dev_to_group:
                node["parentId"] = dev_to_group[dev.id]
            nodes.append(node)

        links = db.query(Link).all()
        for lk in links:
            if lk.source_device_id in device_ids and lk.target_device_id in device_ids:
                edges.append({
                    "id": f"link-{lk.id}",
                    "source": f"device-{lk.source_device_id}",
                    "target": f"device-{lk.target_device_id}",
                    "label": lk.speed or lk.link_type,
                    "type": "smoothstep",
                    "animated": lk.link_type in ("vpn", "virtual"),
                    "data": {"link_type": lk.link_type, "speed": lk.speed},
                })

        for dev in devices:
            if dev.parent_device_id and dev.parent_device_id in device_ids:
                edges.append({
                    "id": f"host-{dev.parent_device_id}-child-{dev.id}",
                    "source": f"device-{dev.parent_device_id}",
                    "target": f"device-{dev.id}",
                    "label": "virtual",
                    "type": "smoothstep",
                    "animated": True,
                    "data": {"link_type": "virtual"},
                })

    return TopologyResponse(
        mode="physical" if mode == "physical" else "logical",
        scope_key=scope,
        has_saved_layout=len(saved_pos) > 0,
        nodes=nodes,
        edges=edges,
    )
