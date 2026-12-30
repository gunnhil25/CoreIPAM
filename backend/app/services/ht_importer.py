"""Non-destructive Hardware Tracker JSON importer with reconciliation preview.

Matches incoming hardware-tracker `nodes` to CoreIPAM physical `devices` by:
  1. Exact IP match (e.g., Lenovo P330 Tiny -> opnsense)
  2. Exact/normalized name or assigned hostname match (e.g., pn01 -> pn01)
  3. Token + role synonym match
And suggests links for unassigned "Owned" purchases/drives (e.g., Ubiquiti U7 Lite -> WAP01).
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models import (
    AppSetting,
    CustomFieldDef,
    Device,
    DeviceComponent,
    OptionItem,
    Site,
    SmartSnapshot,
    StorageDrive,
    Transaction,
    TransactionSubitem,
    WishlistItem,
)
from app.routers.drives import format_capacity_label
from app.routers.hardware import VIRTUAL_ROLES
from app.schemas import (
    HTCoreDeviceOption,
    HTImportCommitRequest,
    HTImportCommitResponse,
    HTImportPreviewResponse,
    HTNodeMatchCandidate,
    HTNodePreview,
    HTUnlinkedDrivePreview,
    HTUnlinkedTxPreview,
)
from app.services.audit import log_change
from app.services.backup import create_snapshot
from app.services.ipam import normalize_web_url

STOP_WORDS = {"the", "and", "for", "with", "mini", "tiny", "sff", "pro", "plus", "gen", "box", "pc", "new", "used"}

ROLE_SYNONYMS: dict[str, set[str]] = {
    "router": {"router", "firewall", "opnsense", "pfsense", "gateway", "gw", "udm", "openwrt"},
    "firewall": {"router", "firewall", "opnsense", "pfsense", "gateway", "gw", "udm"},
    "server": {"server", "proxmox", "pve", "hypervisor", "host", "node", "esxi", "pn"},
    "nas": {"nas", "truenas", "unraid", "synology", "storage", "vault"},
    "ap": {"ap", "wap", "access", "wifi", "unifi", "ubiquiti", "u6", "u7"},
    "switch": {"switch", "sw", "sg300", "usw", "poe", "managed"},
    "workstation": {"workstation", "desktop", "ws"},
    "ups": {"ups", "battery", "cyberpower", "apc"},
}

SCOPE_TO_OPTION_CATEGORY: dict[str, str] = {
    "node_type": "hardware_type",
    "node_status": "device_status",
    "component_category": "component_category",
    "purchase_category": "purchase_category",
    "purchase_status": "purchase_status",
    "drive_type": "drive_type",
    "drive_interface": "drive_interface",
    "drive_status": "drive_status",
    "wishlist_role": "wishlist_role",
    "wishlist_status": "wishlist_status",
}


def _tokens(text: str | None) -> set[str]:
    if not text:
        return set()
    return {t for t in re.split(r"[^a-z0-9]+", text.lower()) if len(t) >= 2 and t not in STOP_WORDS}


def _normalize_name(text: str | None) -> str:
    if not text:
        return ""
    return re.sub(r"[^a-z0-9]+", "", text.lower())


def _convert_custom_fields(raw: Any) -> dict[str, str]:
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except Exception:
            return {}
    if isinstance(raw, dict):
        return {str(k).strip(): str(v).strip() for k, v in raw.items() if str(k).strip()}
    if isinstance(raw, list):
        out: dict[str, str] = {}
        for item in raw:
            if isinstance(item, dict):
                k = str(item.get("key") or "").strip()
                v = str(item.get("value") or "").strip()
                if k:
                    out[k] = v
        return out
    return {}


def _load_physical_devices(db: Session) -> list[Device]:
    all_devs = (
        db.query(Device)
        .options(joinedload(Device.site), joinedload(Device.primary_ip), selectinload(Device.ip_addresses))
        .order_by(Device.name.asc())
        .all()
    )
    out: list[Device] = []
    for d in all_devs:
        is_virtual = (d.role or "").lower() in VIRTUAL_ROLES or d.parent_device_id is not None
        if not is_virtual or d.hardware_tracked:
            out.append(d)
    return out


def _device_ips(d: Device) -> set[str]:
    ips = {ip.ip_address.strip() for ip in d.ip_addresses if ip.ip_address}
    if d.primary_ip and d.primary_ip.ip_address:
        ips.add(d.primary_ip.ip_address.strip())
    return ips


def _device_hostnames(d: Device) -> set[str]:
    names = {d.name.strip().lower()}
    for ip in d.ip_addresses:
        if ip.hostname:
            h = ip.hostname.strip().lower()
            names.add(h)
            names.add(h.split(".")[0])
    return names


def _role_matches(text_tokens: set[str], device_role: str) -> bool:
    role_key = (device_role or "").lower().strip()
    if not role_key:
        return False
    if role_key in text_tokens:
        return True
    syns = ROLE_SYNONYMS.get(role_key, set())
    return bool(text_tokens & syns)


def _score_node_against_device(node: dict[str, Any], dev: Device) -> tuple[int, str]:
    reasons: list[str] = []
    score = 0

    node_ip = str(node.get("ip_address") or "").strip()
    if node_ip:
        # Handle comma/space separated or bare IP
        ip_candidates = {tok.strip() for tok in re.split(r"[\s,;]+", node_ip) if tok.strip()}
        dev_ips = _device_ips(dev)
        if ip_candidates & dev_ips:
            score += 100
            matched_ip = sorted(ip_candidates & dev_ips)[0]
            reasons.append(f"IP match ({matched_ip})")

    node_name = str(node.get("name") or "").strip()
    norm_node = _normalize_name(node_name)
    norm_dev = _normalize_name(dev.name)
    if norm_node and norm_dev and norm_node == norm_dev:
        score += 90
        reasons.append("Exact name match")
    elif norm_node:
        # Check parenthetical aliases like "Proxmox Node 1 (pn01)"
        for alias in re.findall(r"\(([^)]+)\)", node_name):
            norm_alias = _normalize_name(alias)
            if norm_alias and norm_alias == norm_dev:
                score += 85
                reasons.append(f"Alias match ({alias})")
                break
        if score < 85:
            hostnames = _device_hostnames(dev)
            if node_name.lower() in hostnames or any(a.strip().lower() in hostnames for a in re.findall(r"\(([^)]+)\)", node_name)):
                score += 80
                reasons.append("Hostname match")

    node_text = f"{node_name} {node.get('node_role') or ''} {node.get('node_type') or ''}"
    dev_text = f"{dev.name} {dev.manufacturer or ''} {dev.model or ''} {dev.role or ''}"
    n_toks = _tokens(node_text)
    d_toks = _tokens(dev_text)
    overlap = n_toks & d_toks
    if overlap:
        tok_pts = min(45, len(overlap) * 15)
        score += tok_pts
        reasons.append(f"Keywords ({', '.join(sorted(overlap)[:3])})")

    if _role_matches(n_toks, dev.role):
        score += 25
        reasons.append(f"Role ({dev.role})")

    return score, " · ".join(reasons)


def _score_item_against_device(item_name: str, category: str, model: str, dev: Device) -> tuple[int, str]:
    reasons: list[str] = []
    score = 0
    item_text = f"{item_name} {model} {category}"
    i_toks = _tokens(item_text)
    d_toks = _tokens(f"{dev.name} {dev.manufacturer or ''} {dev.model or ''} {dev.role or ''}")

    overlap = i_toks & d_toks
    if overlap:
        score += min(70, len(overlap) * 25)
        reasons.append(f"Keywords ({', '.join(sorted(overlap)[:3])})")

    # Check if item_name clearly mentions an AP / Wi-Fi / router / switch role
    item_lower = item_text.lower()
    if any(k in item_lower for k in ("u7", "u6", "u5", "unifi", "ubiquiti", "access point", "wap", "wifi")) and (dev.role or "").lower() in ("ap", "wap"):
        score += 45
        reasons.append("AP role match")
    elif _role_matches(_tokens(item_name), dev.role):
        score += 25
        reasons.append(f"Role ({dev.role})")

    # Exact device name inside item_name
    norm_dev = _normalize_name(dev.name)
    if norm_dev and len(norm_dev) >= 3 and norm_dev in _normalize_name(item_name):
        score += 60
        reasons.append("Name match")

    return score, " · ".join(reasons)


def _confidence_for(score: int) -> str:
    if score >= 80:
        return "high"
    if score >= 40:
        return "medium"
    if score >= 20:
        return "low"
    return "none"


def _infer_role_from_ht_node(node: dict[str, Any]) -> str:
    nt = f"{node.get('node_type') or ''} {node.get('node_role') or ''}".lower()
    if "router" in nt or "opnsense" in nt or "pfsense" in nt or "firewall" in nt:
        return "router"
    if "switch" in nt:
        return "switch"
    if "access point" in nt or "ap" in nt.split():
        return "ap"
    if "nas" in nt or "truenas" in nt:
        return "nas"
    if "workstation" in nt:
        return "workstation"
    if "ups" in nt:
        return "ups"
    return "server"


def preview_hardware_tracker_import(db: Session, payload: dict[str, Any]) -> HTImportPreviewResponse:
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Invalid Hardware Tracker JSON payload.")

    nodes = payload.get("nodes") if isinstance(payload.get("nodes"), list) else []
    components = payload.get("node_components") if isinstance(payload.get("node_components"), list) else []
    transactions = payload.get("transactions") if isinstance(payload.get("transactions"), list) else []
    subitems = payload.get("transaction_subitems") if isinstance(payload.get("transaction_subitems"), list) else []
    drives = payload.get("drives") if isinstance(payload.get("drives"), list) else []
    snapshots = payload.get("smart_snapshots") if isinstance(payload.get("smart_snapshots"), list) else []
    wishlist = payload.get("wishlist_items") if isinstance(payload.get("wishlist_items"), list) else []

    physical_devices = _load_physical_devices(db)
    dev_by_id = {d.id: d for d in physical_devices}
    first_site = db.query(Site).order_by(Site.id.asc()).first()

    # Count per node
    comp_counts: dict[str, int] = {}
    for c in components:
        nid = str(c.get("node_id") or "")
        comp_counts[nid] = comp_counts.get(nid, 0) + 1
    drive_counts: dict[str, int] = {}
    for dr in drives:
        nid = str(dr.get("assigned_node_id") or "")
        if nid:
            drive_counts[nid] = drive_counts.get(nid, 0) + 1
    tx_counts: dict[str, int] = {}
    for tx in transactions:
        nid = str(tx.get("linked_node_id") or "")
        if nid:
            tx_counts[nid] = tx_counts.get(nid, 0) + 1

    # Existing duplicate keys
    existing_tx_keys = {
        (t.item_name.strip().lower(), (t.purchase_date or "").strip(), round(float(t.cost or 0.0), 2))
        for t in db.query(Transaction).all()
    }
    existing_drive_serials = {d.serial_number.strip().lower() for d in db.query(StorageDrive).all() if d.serial_number and d.serial_number.strip()}
    existing_drive_names = {(d.name.strip().lower(), (d.model or "").strip().lower()) for d in db.query(StorageDrive).all()}
    existing_wish_names = {w.name.strip().lower() for w in db.query(WishlistItem).all()}

    node_previews: list[HTNodePreview] = []
    for n in nodes:
        if not isinstance(n, dict):
            continue
        ht_id = str(n.get("id") or "")
        candidates: list[HTNodeMatchCandidate] = []
        for dev in physical_devices:
            score, reason = _score_node_against_device(n, dev)
            if score > 0:
                candidates.append(
                    HTNodeMatchCandidate(
                        device_id=dev.id,
                        name=dev.name,
                        role=dev.role,
                        primary_ip=dev.primary_ip.ip_address if dev.primary_ip else None,
                        model=dev.model,
                        score=score,
                        reason=reason,
                    )
                )
        candidates.sort(key=lambda c: c.score, reverse=True)
        best = candidates[0] if candidates else None
        conf = _confidence_for(best.score if best else 0)
        suggested_action = "merge" if best and conf in ("high", "medium") else "create"
        suggested_dev_id = best.device_id if suggested_action == "merge" and best else None

        backfill = False
        if suggested_dev_id is not None:
            matched_dev = dev_by_id.get(suggested_dev_id)
            if matched_dev and not (matched_dev.model or "").strip() and _normalize_name(n.get("name")) != _normalize_name(matched_dev.name):
                backfill = True

        node_previews.append(
            HTNodePreview(
                ht_id=ht_id,
                name=str(n.get("name") or ""),
                node_role=str(n.get("node_role") or ""),
                node_type=str(n.get("node_type") or "Server"),
                status=str(n.get("status") or "Active"),
                ip_address=str(n.get("ip_address") or ""),
                os=str(n.get("os") or ""),
                location=str(n.get("location") or ""),
                component_count=comp_counts.get(ht_id, 0),
                drive_count=drive_counts.get(ht_id, 0),
                linked_tx_count=tx_counts.get(ht_id, 0),
                confidence=conf,  # type: ignore[arg-type]
                suggested_action=suggested_action,  # type: ignore[arg-type]
                suggested_device_id=suggested_dev_id,
                suggest_backfill_model=backfill,
                match_reason=best.reason if best and suggested_action == "merge" else "",
                candidates=candidates[:5],
            )
        )

    unlinked_tx_previews: list[HTUnlinkedTxPreview] = []
    for tx in transactions:
        if not isinstance(tx, dict):
            continue
        if tx.get("linked_node_id"):
            continue
        if str(tx.get("status") or "Owned").lower() not in ("owned", "in use", ""):
            continue
        item_name = str(tx.get("item_name") or "")
        category = str(tx.get("category") or "")
        p_date = str(tx.get("purchase_date") or "").strip()
        cost = float(tx.get("cost") or 0.0)
        is_dup = (item_name.strip().lower(), p_date, round(cost, 2)) in existing_tx_keys

        best_dev: Device | None = None
        best_score = 0
        best_reason = ""
        for dev in physical_devices:
            sc, rsn = _score_item_against_device(item_name, category, "", dev)
            if sc > best_score:
                best_score = sc
                best_dev = dev
                best_reason = rsn

        conf = _confidence_for(best_score)
        unlinked_tx_previews.append(
            HTUnlinkedTxPreview(
                ht_id=str(tx.get("id") or ""),
                item_name=item_name,
                category=category,
                cost=cost,
                purchase_date=p_date,
                vendor=str(tx.get("vendor") or ""),
                status=str(tx.get("status") or "Owned"),
                suggested_device_id=best_dev.id if best_dev and conf in ("high", "medium") else None,
                suggested_device_name=best_dev.name if best_dev and conf in ("high", "medium") else None,
                confidence=conf,  # type: ignore[arg-type]
                match_reason=best_reason if conf in ("high", "medium") else "",
                is_duplicate=is_dup,
            )
        )

    unlinked_drive_previews: list[HTUnlinkedDrivePreview] = []
    for dr in drives:
        if not isinstance(dr, dict):
            continue
        if dr.get("assigned_node_id"):
            continue
        d_name = str(dr.get("name") or "")
        d_model = str(dr.get("model") or "")
        d_serial = str(dr.get("serial_number") or "").strip()
        is_dup = bool(
            (d_serial and d_serial.lower() in existing_drive_serials)
            or (d_name.strip().lower(), d_model.strip().lower()) in existing_drive_names
        )
        best_dev = None
        best_score = 0
        best_reason = ""
        for dev in physical_devices:
            sc, rsn = _score_item_against_device(d_name, "", d_model, dev)
            if sc > best_score:
                best_score = sc
                best_dev = dev
                best_reason = rsn
        conf = _confidence_for(best_score)
        unlinked_drive_previews.append(
            HTUnlinkedDrivePreview(
                ht_id=str(dr.get("id") or ""),
                name=d_name,
                model=d_model,
                drive_type=str(dr.get("drive_type") or ""),
                capacity_label=str(dr.get("capacity_label") or format_capacity_label(float(dr.get("capacity_gb") or 0.0))),
                serial_number=d_serial,
                status=str(dr.get("status") or "In Use"),
                suggested_device_id=best_dev.id if best_dev and conf in ("high", "medium") else None,
                suggested_device_name=best_dev.name if best_dev and conf in ("high", "medium") else None,
                confidence=conf,  # type: ignore[arg-type]
                match_reason=best_reason if conf in ("high", "medium") else "",
                is_duplicate=is_dup,
            )
        )

    dup_wish_ids = [
        str(w.get("id") or "")
        for w in wishlist
        if isinstance(w, dict) and str(w.get("name") or "").strip().lower() in existing_wish_names
    ]

    return HTImportPreviewResponse(
        counts={
            "nodes": len(nodes),
            "node_components": len(components),
            "transactions": len(transactions),
            "transaction_subitems": len(subitems),
            "drives": len(drives),
            "smart_snapshots": len(snapshots),
            "wishlist_items": len(wishlist),
            "custom_options": len(payload.get("custom_options") or []),
            "custom_field_defs": len(payload.get("custom_field_defs") or []),
        },
        node_previews=node_previews,
        unlinked_tx_previews=unlinked_tx_previews,
        unlinked_drive_previews=unlinked_drive_previews,
        duplicate_wishlist_ids=dup_wish_ids,
        physical_devices=[
            HTCoreDeviceOption(
                id=d.id,
                name=d.name,
                role=d.role,
                site_id=d.site_id,
                site_name=d.site.name if d.site else None,
                primary_ip=d.primary_ip.ip_address if d.primary_ip else None,
                manufacturer=d.manufacturer,
                model=d.model,
            )
            for d in physical_devices
        ],
        default_site_id=first_site.id if first_site else None,
    )


def commit_hardware_tracker_import(db: Session, req: HTImportCommitRequest) -> HTImportCommitResponse:
    payload = req.payload
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Invalid Hardware Tracker JSON payload.")

    # Save an automatic safety snapshot before mutating anything
    snap = create_snapshot(db)
    pre_snap_name = str(snap["filename"])

    try:
        imported = _commit_ht_inner(db, payload, req)
        log_change(
            db,
            "import",
            "hardware_tracker",
            None,
            f"Imported Hardware Tracker data ({imported.get('nodes_merged', 0)} merged, "
            f"{imported.get('nodes_created', 0)} created, {imported.get('drives', 0)} drives, "
            f"{imported.get('transactions', 0)} purchases)",
        )
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Hardware Tracker import failed: {exc}") from exc

    return HTImportCommitResponse(status="ok", pre_import_snapshot=pre_snap_name, imported=imported)


def _get_or_create_default_site(db: Session) -> Site:
    site = db.query(Site).order_by(Site.id.asc()).first()
    if site:
        return site
    site = Site(name="Home Lab", location="", description="Auto-created during Hardware Tracker import")
    db.add(site)
    db.flush()
    return site


def _commit_ht_inner(db: Session, payload: dict[str, Any], req: HTImportCommitRequest) -> dict[str, int]:
    counts: dict[str, int] = {
        "nodes_merged": 0,
        "nodes_created": 0,
        "nodes_skipped": 0,
        "components": 0,
        "transactions": 0,
        "subitems": 0,
        "drives": 0,
        "smart_snapshots": 0,
        "wishlist_items": 0,
        "options": 0,
        "field_defs": 0,
    }

    # 1. Options, Field Defs & Settings
    if req.import_options and isinstance(payload.get("custom_options"), list):
        for opt in payload["custom_options"]:
            if not isinstance(opt, dict):
                continue
            cat = SCOPE_TO_OPTION_CATEGORY.get(str(opt.get("scope") or ""))
            label = str(opt.get("label") or "").strip()
            if not cat or not label:
                continue
            exists = db.query(OptionItem).filter(OptionItem.category == cat, OptionItem.name == label).first()
            if not exists:
                db.add(OptionItem(
                    category=cat,
                    name=label,
                    color=str(opt.get("color") or "#6366f1").strip() or None,
                    sort_order=int(opt.get("sort_order") or 0),
                ))
                counts["options"] += 1
        db.flush()

    if req.import_field_defs and isinstance(payload.get("custom_field_defs"), list):
        for fd in payload["custom_field_defs"]:
            if not isinstance(fd, dict):
                continue
            raw_ent = str(fd.get("entity_type") or "")
            ent = "device" if raw_ent == "node" else raw_ent
            if ent not in ("device", "component", "transaction", "drive", "wishlist"):
                continue
            fname = str(fd.get("field_name") or "").strip()
            if not fname:
                continue
            exists = db.query(CustomFieldDef).filter(CustomFieldDef.entity_type == ent, CustomFieldDef.field_name == fname).first()
            if not exists:
                ftype = str(fd.get("field_type") or "text")
                if ftype not in ("text", "number", "url", "date"):
                    ftype = "text"
                db.add(CustomFieldDef(
                    entity_type=ent,
                    field_name=fname,
                    field_type=ftype,
                    unit=str(fd.get("unit") or "").strip(),
                    sort_order=int(fd.get("sort_order") or 0),
                ))
                counts["field_defs"] += 1
        db.flush()

    if req.import_settings and isinstance(payload.get("app_settings"), list):
        allowed_keys = {"currency_symbol", "currency_code", "compact_tables"}
        for s in payload["app_settings"]:
            if not isinstance(s, dict):
                continue
            k = str(s.get("key") or "")
            if k not in allowed_keys:
                continue
            val = str(s.get("value") or "")
            existing = db.get(AppSetting, k)
            if existing:
                existing.value = val
            else:
                db.add(AppSetting(key=k, value=val))
        db.flush()

    # 2. Reconcile nodes -> devices
    decision_by_node = {m.ht_id: m for m in req.node_mappings}
    node_uuid_to_dev_id: dict[str, int] = {}
    max_hw_order = int(db.query(func.coalesce(func.max(Device.hardware_sort_order), -1)).scalar() or -1) + 1

    for idx, node in enumerate(payload.get("nodes") or []):
        if not isinstance(node, dict):
            continue
        ht_id = str(node.get("id") or "")
        dec = decision_by_node.get(ht_id)
        action = dec.action if dec else "create"
        if action == "skip":
            counts["nodes_skipped"] += 1
            continue

        node_name = str(node.get("name") or "").strip() or "Unnamed Hardware"
        node_cf = _convert_custom_fields(node.get("custom_fields"))
        node_notes = str(node.get("notes") or "").strip()
        node_role_note = str(node.get("node_role") or "").strip()
        node_os = str(node.get("os") or "").strip() or None
        node_loc = str(node.get("location") or "").strip() or None
        node_status = str(node.get("status") or "Active").strip() or "Active"
        node_hw_type = str(node.get("node_type") or "Server").strip() or None

        if action == "merge" and dec and dec.target_device_id is not None:
            dev = db.get(Device, dec.target_device_id)
            if not dev:
                raise HTTPException(status_code=404, detail=f"Target device {dec.target_device_id} not found.")
            # Preserve CoreIPAM network identity; enrich hardware metadata only
            dev.hardware_tracked = True
            if not dev.status or dev.status == "Active":
                dev.status = node_status
            if not dev.hardware_type and node_hw_type:
                dev.hardware_type = node_hw_type
            if not dev.os and node_os:
                dev.os = node_os
            if not dev.location and node_loc:
                dev.location = node_loc
            if dec.backfill_model and not (dev.model or "").strip():
                dev.model = node_name
            merged_cf = dict(node_cf)
            merged_cf.update(dev.custom_fields or {})  # keep existing CoreIPAM keys
            dev.custom_fields = merged_cf
            extra_notes = [p for p in [node_role_note if node_role_note and node_role_note.lower() not in (dev.notes or "").lower() else "", node_notes] if p and p not in (dev.notes or "")]
            if extra_notes:
                dev.notes = "\n".join(filter(None, [dev.notes or "", *extra_notes])).strip()
            node_uuid_to_dev_id[ht_id] = dev.id
            counts["nodes_merged"] += 1
        else:
            site_id = dec.site_id if (dec and dec.site_id) else _get_or_create_default_site(db).id
            if not db.get(Site, site_id):
                site_id = _get_or_create_default_site(db).id
            role = (dec.role if dec and dec.role else None) or _infer_role_from_ht_node(node)
            new_dev = Device(
                name=node_name,
                role=role,
                site_id=site_id,
                status=node_status,
                hardware_type=node_hw_type,
                os=node_os,
                location=node_loc,
                hardware_tracked=True,
                hardware_sort_order=max_hw_order + idx,
                notes="\n".join(filter(None, [node_role_note, node_notes])) or None,
                custom_fields=node_cf,
            )
            db.add(new_dev)
            db.flush()
            node_uuid_to_dev_id[ht_id] = new_dev.id
            counts["nodes_created"] += 1

    # 3. Components
    comp_uuid_to_id: dict[str, int] = {}
    for c in payload.get("node_components") or []:
        if not isinstance(c, dict):
            continue
        dev_id = node_uuid_to_dev_id.get(str(c.get("node_id") or ""))
        if not dev_id:
            continue
        comp = DeviceComponent(
            device_id=dev_id,
            category=str(c.get("category") or "CPU").strip() or "CPU",
            model_spec=str(c.get("model_spec") or "").strip(),
            summary=str(c.get("summary") or "").strip(),
            quantity=max(1, int(c.get("quantity") or 1)),
            custom_fields=_convert_custom_fields(c.get("custom_fields")),
            sort_order=int(c.get("sort_order") or 0),
        )
        db.add(comp)
        db.flush()
        comp_uuid_to_id[str(c.get("id") or "")] = comp.id
        counts["components"] += 1

    # 4. Transactions & Subitems
    tx_link_decisions = {d.ht_id: d for d in req.unlinked_tx_links}
    tx_uuid_to_id: dict[str, int] = {}
    max_tx_order = int(db.query(func.coalesce(func.max(Transaction.sort_order), -1)).scalar() or -1) + 1

    for idx, tx in enumerate(payload.get("transactions") or []):
        if not isinstance(tx, dict):
            continue
        ht_id = str(tx.get("id") or "")
        dec = tx_link_decisions.get(ht_id)
        if dec and dec.skip:
            continue

        linked_dev_id: int | None = None
        linked_comp_id: int | None = None
        if tx.get("linked_node_id"):
            linked_dev_id = node_uuid_to_dev_id.get(str(tx["linked_node_id"]))
            if tx.get("linked_component_id"):
                linked_comp_id = comp_uuid_to_id.get(str(tx["linked_component_id"]))
        elif dec and dec.target_device_id is not None:
            if db.get(Device, dec.target_device_id):
                linked_dev_id = dec.target_device_id
                if dec.backfill_model:
                    target_dev = db.get(Device, dec.target_device_id)
                    if target_dev and not (target_dev.model or "").strip():
                        target_dev.model = str(tx.get("item_name") or "").strip() or None

        new_tx = Transaction(
            item_name=str(tx.get("item_name") or "").strip() or "Unnamed Purchase",
            category=str(tx.get("category") or "Server / PC").strip() or "Server / PC",
            quantity=max(1, int(tx.get("quantity") or 1)),
            cost=float(tx.get("cost") or 0.0),
            sold_price=float(tx["sold_price"]) if tx.get("sold_price") is not None else None,
            purchase_date=str(tx.get("purchase_date") or "").strip(),
            sold_date=str(tx.get("sold_date") or "").strip(),
            vendor=str(tx.get("vendor") or "").strip(),
            status=str(tx.get("status") or "Owned").strip() or "Owned",
            description=str(tx.get("description") or "").strip(),
            linked_device_id=linked_dev_id,
            linked_component_id=linked_comp_id,
            custom_fields=_convert_custom_fields(tx.get("custom_fields")),
            sort_order=max_tx_order + int(tx.get("sort_order") if tx.get("sort_order") is not None else idx),
        )
        db.add(new_tx)
        db.flush()
        tx_uuid_to_id[ht_id] = new_tx.id
        counts["transactions"] += 1

    sub_uuid_to_id: dict[str, int] = {}
    for s in payload.get("transaction_subitems") or []:
        if not isinstance(s, dict):
            continue
        parent_tx_id = tx_uuid_to_id.get(str(s.get("transaction_id") or ""))
        if not parent_tx_id:
            continue
        s_dev_id = node_uuid_to_dev_id.get(str(s.get("linked_node_id") or "")) if s.get("linked_node_id") else None
        s_comp_id = comp_uuid_to_id.get(str(s.get("linked_component_id") or "")) if s.get("linked_component_id") else None
        new_sub = TransactionSubitem(
            transaction_id=parent_tx_id,
            name=str(s.get("name") or "").strip() or "Part",
            category=str(s.get("category") or "CPU").strip() or "CPU",
            quantity=max(1, int(s.get("quantity") or 1)),
            sold_price=float(s["sold_price"]) if s.get("sold_price") is not None else None,
            sold_date=str(s.get("sold_date") or "").strip(),
            buyer_notes=str(s.get("buyer_notes") or "").strip(),
            status=str(s.get("status") or "Owned").strip() or "Owned",
            linked_device_id=s_dev_id,
            linked_component_id=s_comp_id,
            sort_order=int(s.get("sort_order") or 0),
        )
        db.add(new_sub)
        db.flush()
        sub_uuid_to_id[str(s.get("id") or "")] = new_sub.id
        counts["subitems"] += 1

    # 5. Drives & SMART snapshots
    drive_link_decisions = {d.ht_id: d for d in req.unlinked_drive_links}
    drive_uuid_to_id: dict[str, int] = {}
    for dr in payload.get("drives") or []:
        if not isinstance(dr, dict):
            continue
        ht_id = str(dr.get("id") or "")
        dec = drive_link_decisions.get(ht_id)
        if dec and dec.skip:
            continue
        dev_id: int | None = None
        if dr.get("assigned_node_id"):
            dev_id = node_uuid_to_dev_id.get(str(dr["assigned_node_id"]))
        elif dec and dec.target_device_id is not None and db.get(Device, dec.target_device_id):
            dev_id = dec.target_device_id

        cap_gb = float(dr.get("capacity_gb") or 0.0)
        cap_label = str(dr.get("capacity_label") or "").strip() or format_capacity_label(cap_gb)
        new_dr = StorageDrive(
            name=str(dr.get("name") or "").strip() or "Unnamed Drive",
            model=str(dr.get("model") or "").strip(),
            drive_type=str(dr.get("drive_type") or "NVMe SSD").strip() or "NVMe SSD",
            interface=str(dr.get("interface") or "NVMe PCIe").strip() or "NVMe PCIe",
            capacity_gb=cap_gb,
            capacity_label=cap_label,
            serial_number=str(dr.get("serial_number") or "").strip(),
            device_id=dev_id,
            linked_transaction_id=tx_uuid_to_id.get(str(dr.get("linked_transaction_id") or "")) if dr.get("linked_transaction_id") else None,
            linked_subitem_id=sub_uuid_to_id.get(str(dr.get("linked_subitem_id") or "")) if dr.get("linked_subitem_id") else None,
            status=str(dr.get("status") or "In Use").strip() or "In Use",
            description=str(dr.get("description") or "").strip(),
            custom_fields=_convert_custom_fields(dr.get("custom_fields")),
        )
        db.add(new_dr)
        db.flush()
        drive_uuid_to_id[ht_id] = new_dr.id
        counts["drives"] += 1

    for sn in payload.get("smart_snapshots") or []:
        if not isinstance(sn, dict):
            continue
        drv_id = drive_uuid_to_id.get(str(sn.get("drive_id") or ""))
        if not drv_id:
            continue
        parsed_attrs = sn.get("parsed_attributes")
        if isinstance(parsed_attrs, str):
            try:
                parsed_attrs = json.loads(parsed_attrs)
            except Exception:
                parsed_attrs = []
        if not isinstance(parsed_attrs, list):
            parsed_attrs = []
        rec_raw = sn.get("recorded_at")
        try:
            rec_dt = datetime.fromisoformat(str(rec_raw).replace("Z", "+00:00")) if rec_raw else datetime.now(timezone.utc)
        except Exception:
            rec_dt = datetime.now(timezone.utc)

        db.add(SmartSnapshot(
            drive_id=drv_id,
            recorded_at=rec_dt,
            health_status=str(sn.get("health_status") or "UNKNOWN"),
            temperature_c=float(sn["temperature_c"]) if sn.get("temperature_c") is not None else None,
            power_on_hours=int(sn["power_on_hours"]) if sn.get("power_on_hours") is not None else None,
            power_cycle_count=int(sn["power_cycle_count"]) if sn.get("power_cycle_count") is not None else None,
            wear_level_pct=float(sn["wear_level_pct"]) if sn.get("wear_level_pct") is not None else None,
            reallocated_sectors=int(sn["reallocated_sectors"]) if sn.get("reallocated_sectors") is not None else None,
            pending_sectors=int(sn["pending_sectors"]) if sn.get("pending_sectors") is not None else None,
            data_units_written_tb=float(sn["data_units_written_tb"]) if sn.get("data_units_written_tb") is not None else None,
            raw_format=str(sn.get("raw_format") or "unknown"),
            raw_payload=str(sn.get("raw_payload") or ""),
            parsed_attributes=parsed_attrs,
        ))
        counts["smart_snapshots"] += 1

    # 6. Wishlist
    skip_wish = set(req.skip_duplicate_wishlist_ids)
    for w in payload.get("wishlist_items") or []:
        if not isinstance(w, dict):
            continue
        if str(w.get("id") or "") in skip_wish:
            continue
        raw_url = str(w.get("url") or "").strip()
        safe_url = ""
        if raw_url:
            try:
                safe_url = normalize_web_url(raw_url) or ""
            except HTTPException:
                safe_url = ""
        priority = str(w.get("priority") or "Medium")
        if priority not in ("High", "Medium", "Low"):
            priority = "Medium"
        db.add(WishlistItem(
            name=str(w.get("name") or "").strip() or "Unnamed Item",
            role=str(w.get("role") or "Storage").strip() or "Storage",
            brand=str(w.get("brand") or "").strip(),
            model=str(w.get("model") or "").strip(),
            estimated_cost=float(w["estimated_cost"]) if w.get("estimated_cost") is not None else None,
            priority=priority,
            status=str(w.get("status") or "Researching").strip() or "Researching",
            url=safe_url,
            description=str(w.get("description") or "").strip(),
            custom_fields=_convert_custom_fields(w.get("custom_fields")),
        ))
        counts["wishlist_items"] += 1

    return counts
