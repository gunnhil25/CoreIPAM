from __future__ import annotations

import csv
import io
import ipaddress
import json
import re
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.config import settings
from app.database import dispose_engine_for_path, resolve_workspace_db_path
from app.models import (
    AppSetting,
    AuditLog,
    CustomFieldDef,
    Device,
    DeviceComponent,
    DeviceRoleOption,
    IPAddress,
    Link,
    OptionItem,
    Rack,
    Site,
    SmartSnapshot,
    StorageDrive,
    Subnet,
    TopologyAnnotation,
    TopologyLayout,
    TopologyView,
    Transaction,
    TransactionSubitem,
    VLAN,
    VPN,
    WirelessSSID,
    WishlistItem,
    link_tagged_vlans,
    wireless_ssid_aps,
)
from app.services.audit import log_change
from app.services.ipam import compute_subnet_read, make_ip_sort_key, normalize_web_url

SAFE_FILENAME_RE = re.compile(r"^[a-zA-Z0-9._-]+\.json$")
SAFE_WORKSPACE_KEY_RE = re.compile(r"^user_[0-9]+$")


def _validate_ws_key(workspace_key: str | None) -> str:
    if not workspace_key or workspace_key == "primary":
        return "primary"
    if not SAFE_WORKSPACE_KEY_RE.match(workspace_key):
        raise HTTPException(status_code=400, detail="Invalid workspace key.")
    return workspace_key


def _backup_dir(workspace_key: str | None = "primary") -> Path:
    ws_key = _validate_ws_key(workspace_key)
    base = Path(settings.db_path).resolve().parent / "backups"
    d = base if ws_key == "primary" else (base / ws_key)
    d.mkdir(parents=True, exist_ok=True)
    return d


def _safe_snapshot_path(filename: str, workspace_key: str | None = "primary") -> Path:
    if not SAFE_FILENAME_RE.match(filename):
        raise HTTPException(status_code=400, detail="Invalid snapshot filename.")
    root = _backup_dir(workspace_key).resolve()
    target = (root / filename).resolve()
    if root not in target.parents:
        raise HTTPException(status_code=400, detail="Invalid snapshot path.")
    return target


def export_backup(db: Session) -> dict[str, Any]:
    sites = [
        {"id": s.id, "name": s.name, "location": s.location, "description": s.description, "custom_fields": s.custom_fields or {}}
        for s in db.query(Site).order_by(Site.id).all()
    ]
    racks = [
        {
            "id": r.id,
            "name": r.name,
            "site_id": r.site_id,
            "total_u_height": r.total_u_height,
            "description": r.description,
            "custom_fields": r.custom_fields or {},
        }
        for r in db.query(Rack).order_by(Rack.id).all()
    ]
    vlans = [
        {
            "id": v.id,
            "vlan_id": v.vlan_id,
            "name": v.name,
            "description": v.description,
            "site_id": v.site_id,
            "color": v.color,
            "custom_fields": v.custom_fields or {},
        }
        for v in db.query(VLAN).order_by(VLAN.id).all()
    ]
    subnets = [
        {
            "id": s.id,
            "cidr": s.cidr,
            "ip_version": s.ip_version,
            "site_id": s.site_id,
            "vlan_id": s.vlan_id,
            "gateway_ip": s.gateway_ip,
            "dhcp_start": s.dhcp_start,
            "dhcp_end": s.dhcp_end,
            "status": s.status,
            "description": s.description,
            "custom_fields": s.custom_fields or {},
        }
        for s in db.query(Subnet).order_by(Subnet.id).all()
    ]
    devices = [
        {
            "id": d.id,
            "name": d.name,
            "role": d.role,
            "manufacturer": d.manufacturer,
            "model": d.model,
            "serial_number": d.serial_number,
            "mac_address": d.mac_address,
            "site_id": d.site_id,
            "rack_id": d.rack_id,
            "rack_u_position": d.rack_u_position,
            "rack_u_height": d.rack_u_height,
            "primary_ip_id": d.primary_ip_id,
            "management_url": d.management_url,
            "parent_device_id": d.parent_device_id,
            "color": d.color,
            "notes": d.notes,
            "custom_fields": d.custom_fields or {},
            "status": d.status or "Active",
            "hardware_type": d.hardware_type,
            "os": d.os,
            "location": d.location,
            "hardware_tracked": bool(d.hardware_tracked),
            "hardware_sort_order": d.hardware_sort_order or 0,
        }
        for d in db.query(Device).order_by(Device.id).all()
    ]
    ips = [
        {
            "id": i.id,
            "ip_address": i.ip_address,
            "ip_int": i.ip_int,
            "ip_version": i.ip_version,
            "ip_sort_key": i.ip_sort_key,
            "subnet_id": i.subnet_id,
            "status": i.status,
            "hostname": i.hostname,
            "mac_address": i.mac_address,
            "device_id": i.device_id,
            "interface_name": i.interface_name,
            "access_url": i.access_url,
            "description": i.description,
            "custom_fields": i.custom_fields or {},
        }
        for i in db.query(IPAddress).order_by(IPAddress.id).all()
    ]
    links = [
        {
            "id": lk.id,
            "source_device_id": lk.source_device_id,
            "source_interface": lk.source_interface,
            "source_handle": lk.source_handle,
            "target_device_id": lk.target_device_id,
            "target_interface": lk.target_interface,
            "target_handle": lk.target_handle,
            "link_type": lk.link_type,
            "speed": lk.speed,
            "untagged_vlan_id": lk.untagged_vlan_id,
            "tagged_vlan_ids": [v.id for v in lk.tagged_vlans],
            "notes": lk.notes,
            "custom_fields": lk.custom_fields or {},
        }
        for lk in db.query(Link).options(selectinload(Link.tagged_vlans)).order_by(Link.id).all()
    ]
    wireless = [
        {
            "id": w.id,
            "ssid": w.ssid,
            "security": w.security,
            "bands": w.bands,
            "vlan_id": w.vlan_id,
            "site_id": w.site_id,
            "ap_device_ids": [ap.id for ap in w.broadcasting_aps],
            "hidden": w.hidden,
            "notes": w.notes,
            "custom_fields": w.custom_fields or {},
        }
        for w in db.query(WirelessSSID).options(selectinload(WirelessSSID.broadcasting_aps)).order_by(WirelessSSID.id).all()
    ]
    vpns = [
        {
            "id": v.id,
            "name": v.name,
            "protocol": v.protocol,
            "tunnel_subnet": v.tunnel_subnet,
            "endpoint": v.endpoint,
            "listen_port": v.listen_port,
            "gateway_device_id": v.gateway_device_id,
            "peers": v.peers,
            "notes": v.notes,
            "custom_fields": v.custom_fields or {},
        }
        for v in db.query(VPN).order_by(VPN.id).all()
    ]
    layouts = [
        {
            "view_mode": tl.view_mode,
            "scope_key": tl.scope_key,
            "node_id": tl.node_id,
            "x": tl.x,
            "y": tl.y,
            "width": tl.width,
            "height": tl.height,
        }
        for tl in db.query(TopologyLayout).all()
    ]
    annotations = [
        {
            "id": a.id,
            "view_mode": a.view_mode,
            "scope_key": a.scope_key,
            "kind": a.kind,
            "label": a.label,
            "text": a.text,
            "color": a.color,
            "x": a.x,
            "y": a.y,
            "width": a.width,
            "height": a.height,
        }
        for a in db.query(TopologyAnnotation).order_by(TopologyAnnotation.id).all()
    ]
    views = [
        {
            "id": tv.id,
            "name": tv.name,
            "description": tv.description,
            "view_mode": tv.view_mode,
            "layout_direction": tv.layout_direction,
            "filters": tv.filters,
            "positions": tv.positions,
            "annotations": tv.annotations,
        }
        for tv in db.query(TopologyView).order_by(TopologyView.id).all()
    ]
    device_roles = [
        {"id": dr.id, "name": dr.name}
        for dr in db.query(DeviceRoleOption).order_by(DeviceRoleOption.id).all()
    ]
    option_items = [
        {
            "id": oi.id,
            "category": oi.category,
            "name": oi.name,
            "color": oi.color,
            "line_style": oi.line_style,
            "sort_order": oi.sort_order or 0,
        }
        for oi in db.query(OptionItem).order_by(OptionItem.id).all()
    ]
    device_components = [
        {
            "id": c.id,
            "device_id": c.device_id,
            "category": c.category,
            "model_spec": c.model_spec,
            "summary": c.summary,
            "quantity": c.quantity,
            "custom_fields": c.custom_fields or {},
            "sort_order": c.sort_order,
        }
        for c in db.query(DeviceComponent).order_by(DeviceComponent.id).all()
    ]
    transactions = [
        {
            "id": t.id,
            "item_name": t.item_name,
            "category": t.category,
            "quantity": t.quantity,
            "cost": t.cost,
            "sold_price": t.sold_price,
            "purchase_date": t.purchase_date,
            "sold_date": t.sold_date,
            "vendor": t.vendor,
            "status": t.status,
            "description": t.description,
            "linked_device_id": t.linked_device_id,
            "linked_component_id": t.linked_component_id,
            "custom_fields": t.custom_fields or {},
            "sort_order": t.sort_order,
        }
        for t in db.query(Transaction).order_by(Transaction.id).all()
    ]
    transaction_subitems = [
        {
            "id": s.id,
            "transaction_id": s.transaction_id,
            "name": s.name,
            "category": s.category,
            "quantity": s.quantity,
            "sold_price": s.sold_price,
            "sold_date": s.sold_date,
            "buyer_notes": s.buyer_notes,
            "status": s.status,
            "linked_device_id": s.linked_device_id,
            "linked_component_id": s.linked_component_id,
            "sort_order": s.sort_order,
        }
        for s in db.query(TransactionSubitem).order_by(TransactionSubitem.id).all()
    ]
    storage_drives = [
        {
            "id": dr.id,
            "name": dr.name,
            "model": dr.model,
            "drive_type": dr.drive_type,
            "interface": dr.interface,
            "capacity_gb": dr.capacity_gb,
            "capacity_label": dr.capacity_label,
            "serial_number": dr.serial_number,
            "device_id": dr.device_id,
            "linked_transaction_id": dr.linked_transaction_id,
            "linked_subitem_id": dr.linked_subitem_id,
            "status": dr.status,
            "description": dr.description,
            "custom_fields": dr.custom_fields or {},
        }
        for dr in db.query(StorageDrive).order_by(StorageDrive.id).all()
    ]
    smart_snapshots = [
        {
            "id": sn.id,
            "drive_id": sn.drive_id,
            "recorded_at": sn.recorded_at.isoformat() if sn.recorded_at else None,
            "health_status": sn.health_status,
            "temperature_c": sn.temperature_c,
            "power_on_hours": sn.power_on_hours,
            "power_cycle_count": sn.power_cycle_count,
            "wear_level_pct": sn.wear_level_pct,
            "reallocated_sectors": sn.reallocated_sectors,
            "pending_sectors": sn.pending_sectors,
            "data_units_written_tb": sn.data_units_written_tb,
            "raw_format": sn.raw_format,
            "raw_payload": sn.raw_payload,
            "parsed_attributes": sn.parsed_attributes or [],
        }
        for sn in db.query(SmartSnapshot).order_by(SmartSnapshot.id).all()
    ]
    wishlist_items = [
        {
            "id": w.id,
            "name": w.name,
            "role": w.role,
            "brand": w.brand,
            "model": w.model,
            "estimated_cost": w.estimated_cost,
            "priority": w.priority,
            "status": w.status,
            "url": w.url,
            "description": w.description,
            "custom_fields": w.custom_fields or {},
        }
        for w in db.query(WishlistItem).order_by(WishlistItem.id).all()
    ]
    custom_field_defs = [
        {
            "id": fd.id,
            "entity_type": fd.entity_type,
            "field_name": fd.field_name,
            "field_type": fd.field_type,
            "unit": fd.unit,
            "sort_order": fd.sort_order,
        }
        for fd in db.query(CustomFieldDef).order_by(CustomFieldDef.id).all()
    ]
    app_settings = [
        {"key": a.key, "value": a.value}
        for a in db.query(AppSetting).filter(~AppSetting.key.startswith("_system.")).all()
    ]

    return {
        "schema_version": "coreipam-v1",
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "data": {
            "sites": sites,
            "racks": racks,
            "vlans": vlans,
            "subnets": subnets,
            "devices": devices,
            "device_roles": device_roles,
            "option_items": option_items,
            "ip_addresses": ips,
            "links": links,
            "wireless_ssids": wireless,
            "vpns": vpns,
            "topology_layouts": layouts,
            "topology_annotations": annotations,
            "topology_views": views,
            "device_components": device_components,
            "transactions": transactions,
            "transaction_subitems": transaction_subitems,
            "storage_drives": storage_drives,
            "smart_snapshots": smart_snapshots,
            "wishlist_items": wishlist_items,
            "custom_field_defs": custom_field_defs,
            "app_settings": app_settings,
        },
    }


def import_backup(db: Session, data: dict[str, list[dict[str, Any]]]) -> dict[str, int]:
    try:
        return _import_backup_inner(db, data)
    except HTTPException:
        db.rollback()
        raise
    except (KeyError, ValueError, TypeError, IntegrityError) as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Invalid backup payload: {exc}") from exc


def _import_backup_inner(db: Session, data: dict[str, list[dict[str, Any]]]) -> dict[str, int]:
    # Wipe in reverse FK order
    db.query(SmartSnapshot).delete()
    db.query(StorageDrive).delete()
    db.query(TransactionSubitem).delete()
    db.query(Transaction).delete()
    db.query(DeviceComponent).delete()
    db.query(WishlistItem).delete()
    db.execute(link_tagged_vlans.delete())
    db.execute(wireless_ssid_aps.delete())
    db.query(TopologyView).delete()
    db.query(TopologyAnnotation).delete()
    db.query(TopologyLayout).delete()
    db.query(VPN).delete()
    db.query(WirelessSSID).delete()
    db.query(Link).delete()
    # Break circular FK before deleting IPs/Devices
    db.query(Device).update({Device.primary_ip_id: None})
    db.query(IPAddress).delete()
    db.query(Device).delete()
    db.query(Subnet).delete()
    db.query(VLAN).delete()
    db.query(Rack).delete()
    db.query(Site).delete()
    db.flush()

    for s in data.get("sites", []):
        db.add(Site(id=s["id"], name=s["name"], location=s.get("location"), description=s.get("description"), custom_fields=s.get("custom_fields", {})))
    db.flush()

    for r in data.get("racks", []):
        db.add(Rack(
            id=r["id"],
            name=r["name"],
            site_id=r["site_id"],
            total_u_height=r.get("total_u_height", 42),
            description=r.get("description"),
            custom_fields=r.get("custom_fields", {}),
        ))
    db.flush()

    for v in data.get("vlans", []):
        db.add(VLAN(
            id=v["id"],
            vlan_id=v["vlan_id"],
            name=v["name"],
            description=v.get("description"),
            site_id=v["site_id"],
            color=v.get("color", "#3b82f6"),
            custom_fields=v.get("custom_fields", {}),
        ))
    db.flush()

    for sub in data.get("subnets", []):
        sub_net = ipaddress.ip_network(sub["cidr"], strict=False)
        db.add(Subnet(
            id=sub["id"],
            cidr=sub["cidr"],
            ip_version=sub.get("ip_version", sub_net.version),
            site_id=sub["site_id"],
            vlan_id=sub.get("vlan_id"),
            gateway_ip=sub.get("gateway_ip"),
            dhcp_start=sub.get("dhcp_start"),
            dhcp_end=sub.get("dhcp_end"),
            status=sub.get("status", "active"),
            description=sub.get("description"),
            custom_fields=sub.get("custom_fields", {}),
        ))
    db.flush()

    # Pass 1: insert devices with primary_ip_id=None and parent_device_id=None
    primary_ip_map: dict[int, int] = {}
    parent_map: dict[int, int] = {}
    restored_device_ids: set[int] = set()
    for d in data.get("devices", []):
        restored_device_ids.add(d["id"])
        if d.get("primary_ip_id") is not None:
            primary_ip_map[d["id"]] = d["primary_ip_id"]
        if d.get("parent_device_id") is not None:
            parent_map[d["id"]] = d["parent_device_id"]
        db.add(Device(
            id=d["id"],
            name=d["name"],
            role=d.get("role", "server"),
            manufacturer=d.get("manufacturer"),
            model=d.get("model"),
            serial_number=d.get("serial_number"),
            mac_address=d.get("mac_address"),
            site_id=d["site_id"],
            rack_id=d.get("rack_id"),
            rack_u_position=d.get("rack_u_position"),
            rack_u_height=d.get("rack_u_height", 1),
            primary_ip_id=None,
            management_url=normalize_web_url(d.get("management_url")),
            parent_device_id=None,
            color=d.get("color"),
            notes=d.get("notes"),
            custom_fields=d.get("custom_fields", {}),
            status=d.get("status", "Active"),
            hardware_type=d.get("hardware_type"),
            os=d.get("os"),
            location=d.get("location"),
            hardware_tracked=bool(d.get("hardware_tracked", False)),
            hardware_sort_order=int(d.get("hardware_sort_order", 0)),
        ))
    db.flush()

    for dev_id, parent_id in parent_map.items():
        if parent_id in restored_device_ids and parent_id != dev_id:
            dev = db.get(Device, dev_id)
            if dev:
                dev.parent_device_id = parent_id
    db.flush()

    restored_ip_ids: set[int] = set()
    for ip in data.get("ip_addresses", []):
        parsed_ip = ipaddress.ip_address(ip["ip_address"])
        restored_ip_ids.add(ip["id"])
        db.add(IPAddress(
            id=ip["id"],
            ip_address=ip["ip_address"],
            ip_int=ip.get("ip_int", int(parsed_ip) if parsed_ip.version == 4 else 0),
            ip_version=ip.get("ip_version", parsed_ip.version),
            ip_sort_key=ip.get("ip_sort_key") or make_ip_sort_key(parsed_ip),
            subnet_id=ip["subnet_id"],
            status=ip.get("status", "static"),
            hostname=ip.get("hostname"),
            mac_address=ip.get("mac_address"),
            device_id=ip.get("device_id") if ip.get("device_id") in restored_device_ids else None,
            interface_name=ip.get("interface_name"),
            access_url=normalize_web_url(ip.get("access_url")),
            description=ip.get("description"),
            custom_fields=ip.get("custom_fields", {}),
        ))
    db.flush()

    # Pass 2: restore circular primary_ip_id
    for dev_id, ip_id in primary_ip_map.items():
        if ip_id in restored_ip_ids:
            dev = db.get(Device, dev_id)
            if dev:
                dev.primary_ip_id = ip_id
    db.flush()

    for lk in data.get("links", []):
        link_obj = Link(
            id=lk["id"],
            source_device_id=lk["source_device_id"],
            source_interface=lk.get("source_interface", ""),
            source_handle=lk.get("source_handle"),
            target_device_id=lk["target_device_id"],
            target_interface=lk.get("target_interface", ""),
            target_handle=lk.get("target_handle"),
            link_type=lk.get("link_type", "ethernet"),
            speed=lk.get("speed"),
            untagged_vlan_id=lk.get("untagged_vlan_id"),
            notes=lk.get("notes"),
            custom_fields=lk.get("custom_fields", {}),
        )
        if lk.get("tagged_vlan_ids"):
            link_obj.tagged_vlans = db.query(VLAN).filter(VLAN.id.in_(lk["tagged_vlan_ids"])).all()
        db.add(link_obj)
    db.flush()

    for w in data.get("wireless_ssids", []):
        w_obj = WirelessSSID(
            id=w["id"],
            ssid=w["ssid"],
            security=w.get("security", "WPA2/WPA3"),
            bands=w.get("bands", []),
            vlan_id=w.get("vlan_id"),
            site_id=w["site_id"],
            hidden=w.get("hidden", False),
            notes=w.get("notes"),
            custom_fields=w.get("custom_fields", {}),
        )
        if w.get("ap_device_ids"):
            w_obj.broadcasting_aps = db.query(Device).filter(Device.id.in_(w["ap_device_ids"])).all()
        db.add(w_obj)
    db.flush()

    for v in data.get("vpns", []):
        db.add(VPN(
            id=v["id"],
            name=v["name"],
            protocol=v.get("protocol", "WireGuard"),
            tunnel_subnet=v.get("tunnel_subnet"),
            endpoint=v.get("endpoint"),
            listen_port=v.get("listen_port"),
            gateway_device_id=v.get("gateway_device_id"),
            peers=v.get("peers", []),
            notes=v.get("notes"),
            custom_fields=v.get("custom_fields", {}),
        ))

    for tl in data.get("topology_layouts", []):
        db.add(TopologyLayout(
            view_mode=tl["view_mode"],
            scope_key=tl["scope_key"],
            node_id=tl["node_id"],
            x=tl["x"],
            y=tl["y"],
            width=tl.get("width"),
            height=tl.get("height"),
        ))

    for a in data.get("topology_annotations", []):
        db.add(TopologyAnnotation(
            id=a["id"],
            view_mode=a["view_mode"],
            scope_key=a["scope_key"],
            kind=a.get("kind", "zone"),
            label=a["label"],
            text=a.get("text"),
            color=a.get("color", "#6366f1"),
            x=a.get("x", 0.0),
            y=a.get("y", 0.0),
            width=a.get("width", 280.0),
            height=a.get("height", 180.0),
        ))

    for tv in data.get("topology_views", []):
        db.add(TopologyView(
            id=tv["id"],
            name=tv["name"],
            description=tv.get("description"),
            view_mode=tv.get("view_mode", "physical"),
            layout_direction=tv.get("layout_direction", "DOWN"),
            filters=tv.get("filters", {}),
            positions=tv.get("positions", {}),
            annotations=tv.get("annotations", []),
        ))

    if "device_roles" in data and data["device_roles"]:
        db.query(DeviceRoleOption).delete()
        db.flush()
        for dr in data["device_roles"]:
            db.add(DeviceRoleOption(id=dr["id"], name=dr["name"]))

    if "option_items" in data and data["option_items"]:
        db.query(OptionItem).delete()
        db.flush()
        for oi in data["option_items"]:
            db.add(OptionItem(
                id=oi["id"],
                category=oi["category"],
                name=oi["name"],
                color=oi.get("color"),
                line_style=oi.get("line_style"),
                sort_order=oi.get("sort_order", 0),
            ))

    restored_comp_ids: set[int] = set()
    for c in data.get("device_components", []):
        if c.get("device_id") not in restored_device_ids:
            continue
        restored_comp_ids.add(c["id"])
        db.add(DeviceComponent(
            id=c["id"],
            device_id=c["device_id"],
            category=c["category"],
            model_spec=c.get("model_spec", ""),
            summary=c.get("summary", ""),
            quantity=c.get("quantity", 1),
            custom_fields=c.get("custom_fields", {}),
            sort_order=c.get("sort_order", 0),
        ))
    db.flush()

    restored_tx_ids: set[int] = set()
    for t in data.get("transactions", []):
        restored_tx_ids.add(t["id"])
        db.add(Transaction(
            id=t["id"],
            item_name=t["item_name"],
            category=t.get("category", "Server / PC"),
            quantity=t.get("quantity", 1),
            cost=float(t.get("cost", 0.0)),
            sold_price=t.get("sold_price"),
            purchase_date=t.get("purchase_date", ""),
            sold_date=t.get("sold_date", ""),
            vendor=t.get("vendor", ""),
            status=t.get("status", "Owned"),
            description=t.get("description", ""),
            linked_device_id=t.get("linked_device_id") if t.get("linked_device_id") in restored_device_ids else None,
            linked_component_id=t.get("linked_component_id") if t.get("linked_component_id") in restored_comp_ids else None,
            custom_fields=t.get("custom_fields", {}),
            sort_order=t.get("sort_order", 0),
        ))
    db.flush()

    restored_sub_ids: set[int] = set()
    for s in data.get("transaction_subitems", []):
        if s.get("transaction_id") not in restored_tx_ids:
            continue
        restored_sub_ids.add(s["id"])
        db.add(TransactionSubitem(
            id=s["id"],
            transaction_id=s["transaction_id"],
            name=s["name"],
            category=s.get("category", "CPU"),
            quantity=s.get("quantity", 1),
            sold_price=s.get("sold_price"),
            sold_date=s.get("sold_date", ""),
            buyer_notes=s.get("buyer_notes", ""),
            status=s.get("status", "Owned"),
            linked_device_id=s.get("linked_device_id") if s.get("linked_device_id") in restored_device_ids else None,
            linked_component_id=s.get("linked_component_id") if s.get("linked_component_id") in restored_comp_ids else None,
            sort_order=s.get("sort_order", 0),
        ))
    db.flush()

    restored_drive_ids: set[int] = set()
    for dr in data.get("storage_drives", []):
        restored_drive_ids.add(dr["id"])
        db.add(StorageDrive(
            id=dr["id"],
            name=dr["name"],
            model=dr.get("model", ""),
            drive_type=dr.get("drive_type", "NVMe SSD"),
            interface=dr.get("interface", "NVMe PCIe"),
            capacity_gb=float(dr.get("capacity_gb", 0.0)),
            capacity_label=dr.get("capacity_label", ""),
            serial_number=dr.get("serial_number", ""),
            device_id=dr.get("device_id") if dr.get("device_id") in restored_device_ids else None,
            linked_transaction_id=dr.get("linked_transaction_id") if dr.get("linked_transaction_id") in restored_tx_ids else None,
            linked_subitem_id=dr.get("linked_subitem_id") if dr.get("linked_subitem_id") in restored_sub_ids else None,
            status=dr.get("status", "In Use"),
            description=dr.get("description", ""),
            custom_fields=dr.get("custom_fields", {}),
        ))
    db.flush()

    for sn in data.get("smart_snapshots", []):
        if sn.get("drive_id") not in restored_drive_ids:
            continue
        rec_raw = sn.get("recorded_at")
        rec_dt = datetime.fromisoformat(rec_raw) if isinstance(rec_raw, str) and rec_raw else datetime.now(timezone.utc)
        db.add(SmartSnapshot(
            id=sn["id"],
            drive_id=sn["drive_id"],
            recorded_at=rec_dt,
            health_status=sn.get("health_status", "UNKNOWN"),
            temperature_c=sn.get("temperature_c"),
            power_on_hours=sn.get("power_on_hours"),
            power_cycle_count=sn.get("power_cycle_count"),
            wear_level_pct=sn.get("wear_level_pct"),
            reallocated_sectors=sn.get("reallocated_sectors"),
            pending_sectors=sn.get("pending_sectors"),
            data_units_written_tb=sn.get("data_units_written_tb"),
            raw_format=sn.get("raw_format", "unknown"),
            raw_payload=sn.get("raw_payload", ""),
            parsed_attributes=sn.get("parsed_attributes", []),
        ))

    for w in data.get("wishlist_items", []):
        db.add(WishlistItem(
            id=w["id"],
            name=w["name"],
            role=w.get("role", "Storage"),
            brand=w.get("brand", ""),
            model=w.get("model", ""),
            estimated_cost=w.get("estimated_cost"),
            priority=w.get("priority", "Medium"),
            status=w.get("status", "Researching"),
            url=w.get("url", ""),
            description=w.get("description", ""),
            custom_fields=w.get("custom_fields", {}),
        ))

    if "custom_field_defs" in data and data["custom_field_defs"]:
        db.query(CustomFieldDef).delete()
        db.flush()
        for fd in data["custom_field_defs"]:
            db.add(CustomFieldDef(
                id=fd["id"],
                entity_type=fd["entity_type"],
                field_name=fd["field_name"],
                field_type=fd.get("field_type", "text"),
                unit=fd.get("unit", ""),
                sort_order=fd.get("sort_order", 0),
            ))

    if "app_settings" in data and data["app_settings"]:
        for a in data["app_settings"]:
            key = str(a.get("key", "")).strip()
            if not key or key.startswith("_system."):
                continue
            existing = db.get(AppSetting, key)
            if existing:
                existing.value = str(a["value"])
            else:
                db.add(AppSetting(key=key, value=str(a["value"])))

    log_change(db, "import", "backup", None, "Restored database from JSON backup")
    db.commit()

    return {key: len(data.get(key, [])) for key in data}


def export_csv(db: Session, entity: Literal["ips", "devices", "subnets", "drives", "transactions"]) -> tuple[str, str]:
    buf = io.StringIO()
    writer = csv.writer(buf)
    date_tag = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    if entity == "ips":
        writer.writerow(["IP Address", "Version", "Subnet", "Status", "Hostname", "MAC Address", "Device", "Interface", "Access URL", "Description"])
        rows = (
            db.query(IPAddress)
            .options(joinedload(IPAddress.subnet), joinedload(IPAddress.device))
            .order_by(IPAddress.ip_sort_key, IPAddress.id)
            .all()
        )
        for ip in rows:
            writer.writerow([
                ip.ip_address,
                f"IPv{ip.ip_version}",
                ip.subnet.cidr if ip.subnet else "",
                ip.status,
                ip.hostname or "",
                ip.mac_address or "",
                ip.device.name if ip.device else "",
                ip.interface_name or "",
                ip.access_url or "",
                ip.description or "",
            ])
        return buf.getvalue(), f"coreipam_ips_{date_tag}.csv"

    if entity == "devices":
        writer.writerow([
            "Name", "Role", "Site", "Rack", "U Position", "U Height", "Primary IP",
            "MAC Address", "Manufacturer", "Model", "Serial Number", "Management URL", "Parent Device", "Notes",
        ])
        rows = (
            db.query(Device)
            .options(
                joinedload(Device.site),
                joinedload(Device.rack),
                joinedload(Device.primary_ip),
                joinedload(Device.parent_device),
            )
            .order_by(Device.name)
            .all()
        )
        for d in rows:
            writer.writerow([
                d.name,
                d.role,
                d.site.name if d.site else "",
                d.rack.name if d.rack else "",
                d.rack_u_position if d.rack_u_position is not None else "",
                d.rack_u_height,
                d.primary_ip.ip_address if d.primary_ip else "",
                d.mac_address or "",
                d.manufacturer or "",
                d.model or "",
                d.serial_number or "",
                d.management_url or "",
                d.parent_device.name if d.parent_device else "",
                d.notes or "",
            ])
        return buf.getvalue(), f"coreipam_devices_{date_tag}.csv"

    if entity == "drives":
        writer.writerow([
            "Name", "Model", "Type", "Interface", "Capacity (GB)", "Serial Number",
            "Assigned Device", "Status", "SMART Health", "Temp (C)", "Power On Hours", "Description",
        ])
        latest_by_drive: dict[int, SmartSnapshot] = {}
        for sn in db.query(SmartSnapshot).order_by(SmartSnapshot.recorded_at.desc(), SmartSnapshot.id.desc()).all():
            if sn.drive_id not in latest_by_drive:
                latest_by_drive[sn.drive_id] = sn
        rows = db.query(StorageDrive).options(joinedload(StorageDrive.device)).order_by(StorageDrive.name).all()
        for dr in rows:
            sn = latest_by_drive.get(dr.id)
            writer.writerow([
                dr.name,
                dr.model,
                dr.drive_type,
                dr.interface,
                dr.capacity_gb,
                dr.serial_number,
                dr.device.name if dr.device else "",
                dr.status,
                sn.health_status if sn else "UNKNOWN",
                sn.temperature_c if sn and sn.temperature_c is not None else "",
                sn.power_on_hours if sn and sn.power_on_hours is not None else "",
                dr.description,
            ])
        return buf.getvalue(), f"coreipam_drives_{date_tag}.csv"

    if entity == "transactions":
        writer.writerow([
            "Item", "Category", "Qty", "Cost", "Sold Price", "Purchase Date", "Sold Date",
            "Vendor", "Status", "Linked Device", "Description",
        ])
        rows = (
            db.query(Transaction)
            .options(joinedload(Transaction.linked_device))
            .order_by(Transaction.sort_order.asc(), Transaction.id.asc())
            .all()
        )
        for tx in rows:
            writer.writerow([
                tx.item_name,
                tx.category,
                tx.quantity,
                tx.cost,
                tx.sold_price if tx.sold_price is not None else "",
                tx.purchase_date,
                tx.sold_date,
                tx.vendor,
                tx.status,
                tx.linked_device.name if tx.linked_device else "",
                tx.description,
            ])
        return buf.getvalue(), f"coreipam_transactions_{date_tag}.csv"

    writer.writerow([
        "CIDR", "Site", "VLAN", "Gateway", "DHCP Start", "DHCP End",
        "Status", "Usable Hosts", "Allocated", "Utilization %", "Description",
    ])
    rows = (
        db.query(Subnet)
        .options(joinedload(Subnet.site), joinedload(Subnet.vlan), joinedload(Subnet.ip_addresses))
        .order_by(Subnet.cidr)
        .all()
    )
    for s in rows:
        sr = compute_subnet_read(s)
        writer.writerow([
            sr.cidr,
            sr.site_name or "",
            f"{sr.vlan_tag} ({sr.vlan_name})" if sr.vlan_tag else "",
            sr.gateway_ip or "",
            sr.dhcp_start or "",
            sr.dhcp_end or "",
            sr.status,
            sr.total_usable,
            sr.allocated_count,
            sr.utilization_pct,
            sr.description or "",
        ])
    return buf.getvalue(), f"coreipam_subnets_{date_tag}.csv"


def _meta_path_for(snapshot_path: Path) -> Path:
    return snapshot_path.with_name(f"{snapshot_path.name}.meta")


def list_snapshots(workspace_key: str | None = "primary") -> list[dict[str, Any]]:
    root = _backup_dir(workspace_key)
    items: list[tuple[float, Path, Any]] = []
    for p in root.glob("*.json"):
        try:
            st = p.stat()
            items.append((st.st_mtime, p, st))
        except OSError:
            continue
    items.sort(key=lambda t: t[0], reverse=True)

    out: list[dict[str, Any]] = []
    for mtime, p, st in items:
        meta_file = _meta_path_for(p)
        try:
            if meta_file.is_file():
                meta = json.loads(meta_file.read_text(encoding="utf-8"))
                out.append({
                    "filename": p.name,
                    "created_at": meta.get("created_at") or datetime.fromtimestamp(mtime, tz=timezone.utc).isoformat(),
                    "size_bytes": st.st_size,
                    "device_count": int(meta.get("device_count", 0)),
                    "ip_count": int(meta.get("ip_count", 0)),
                    "subnet_count": int(meta.get("subnet_count", 0)),
                })
                continue

            parsed = json.loads(p.read_text(encoding="utf-8"))
            data = parsed.get("data", {}) if isinstance(parsed, dict) else {}
            entry = {
                "filename": p.name,
                "created_at": datetime.fromtimestamp(mtime, tz=timezone.utc).isoformat(),
                "size_bytes": st.st_size,
                "device_count": len(data.get("devices", [])),
                "ip_count": len(data.get("ip_addresses", [])),
                "subnet_count": len(data.get("subnets", [])),
            }
            try:
                meta_file.write_text(json.dumps(entry), encoding="utf-8")
            except OSError:
                pass
            out.append(entry)
        except Exception:
            continue
    return out


def create_snapshot(db: Session, workspace_key: str | None = None) -> dict[str, Any]:
    effective_ws = workspace_key if workspace_key is not None else db.info.get("workspace_key", "primary")
    payload = export_backup(db)
    content = json.dumps(payload, indent=2)
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H-%M-%S")
    filename = f"coreipam-snapshot-{stamp}.json"
    target = _safe_snapshot_path(filename, effective_ws)
    counter = 1
    while target.exists():
        filename = f"coreipam-snapshot-{stamp}-{counter}.json"
        target = _safe_snapshot_path(filename, effective_ws)
        counter += 1
    target.write_text(content, encoding="utf-8")
    data = payload["data"]
    entry = {
        "filename": filename,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "size_bytes": target.stat().st_size,
        "device_count": len(data.get("devices", [])),
        "ip_count": len(data.get("ip_addresses", [])),
        "subnet_count": len(data.get("subnets", [])),
    }
    try:
        _meta_path_for(target).write_text(json.dumps(entry), encoding="utf-8")
    except OSError:
        pass
    return entry


def read_snapshot(filename: str, workspace_key: str | None = "primary") -> str:
    target = _safe_snapshot_path(filename, workspace_key)
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="Snapshot not found.")
    return target.read_text(encoding="utf-8")


def restore_snapshot(db: Session, filename: str, workspace_key: str | None = None) -> dict[str, int]:
    effective_ws = workspace_key if workspace_key is not None else db.info.get("workspace_key", "primary")
    raw_text = read_snapshot(filename, effective_ws)
    try:
        parsed = json.loads(raw_text)
        data = parsed.get("data")
        if not isinstance(data, dict):
            raise ValueError("Missing 'data' object in snapshot.")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid snapshot file: {exc}") from exc
    return import_backup(db, data)


def delete_snapshot(filename: str, workspace_key: str | None = "primary") -> None:
    target = _safe_snapshot_path(filename, workspace_key)
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="Snapshot not found.")
    target.unlink()
    meta_file = _meta_path_for(target)
    if meta_file.exists():
        try:
            meta_file.unlink()
        except OSError:
            pass


def wipe_workspace_data(db: Session, clear_audit: bool = False) -> None:
    db.query(SmartSnapshot).delete()
    db.query(StorageDrive).delete()
    db.query(TransactionSubitem).delete()
    db.query(Transaction).delete()
    db.query(DeviceComponent).delete()
    db.query(WishlistItem).delete()
    db.execute(link_tagged_vlans.delete())
    db.execute(wireless_ssid_aps.delete())
    db.query(TopologyView).delete()
    db.query(TopologyAnnotation).delete()
    db.query(TopologyLayout).delete()
    db.query(VPN).delete()
    db.query(WirelessSSID).delete()
    db.query(Link).delete()
    db.query(Device).update({Device.primary_ip_id: None})
    db.query(IPAddress).delete()
    db.query(Device).delete()
    db.query(Subnet).delete()
    db.query(VLAN).delete()
    db.query(Rack).delete()
    db.query(Site).delete()
    db.query(CustomFieldDef).delete()
    if clear_audit:
        db.query(AuditLog).delete()
    db.flush()


def reset_workspace(
    db: Session,
    mode: Literal["clean", "demo"] = "clean",
    create_pre_snapshot: bool = True,
) -> dict[str, Any]:
    from app.services.seed import seed_homelab_data

    snap_name: str | None = None
    has_data = (
        db.query(Site).count() > 0
        or db.query(Device).count() > 0
        or db.query(Transaction).count() > 0
        or db.query(StorageDrive).count() > 0
        or db.query(WishlistItem).count() > 0
    )
    if create_pre_snapshot and has_data:
        snap = create_snapshot(db, db.info.get("workspace_key", "primary"))
        snap_name = str(snap["filename"])

    wipe_workspace_data(db, clear_audit=False)
    if mode == "demo":
        seed_homelab_data(db)
    else:
        log_change(db, "reset", "system", None, "Reset workspace to empty state")
        db.commit()
    return {"status": "ok", "mode": mode, "pre_reset_snapshot": snap_name}


def delete_workspace_storage(workspace_key: str, auth_db: Session | None = None) -> None:
    ws_key = _validate_ws_key(workspace_key)
    if ws_key == "primary":
        if auth_db is not None:
            wipe_workspace_data(auth_db, clear_audit=True)
            auth_db.commit()
        return

    db_path = resolve_workspace_db_path(ws_key)
    dispose_engine_for_path(db_path)
    for suffix in ("", "-wal", "-shm"):
        candidate = Path(f"{db_path}{suffix}")
        if candidate.exists():
            try:
                candidate.unlink()
            except OSError:
                pass
    backup_subdir = Path(settings.db_path).resolve().parent / "backups" / ws_key
    if backup_subdir.exists():
        shutil.rmtree(backup_subdir, ignore_errors=True)
