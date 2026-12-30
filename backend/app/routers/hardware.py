from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload, selectinload

from app.database import get_db
from app.models import (
    Device,
    DeviceComponent,
    SmartSnapshot,
    StorageDrive,
    Transaction,
    TransactionSubitem,
)
from app.routers.options import ensure_option_item
from app.schemas import (
    DeviceComponentCreate,
    DeviceComponentRead,
    DeviceComponentUpdate,
    HardwareDeviceRead,
    LinkedSubitemSummary,
    LinkedTxSummary,
    ReorderRequest,
    StorageDriveSummary,
)
from app.services.audit import log_change
from app.services.auth import get_current_user, require_editor

router = APIRouter(tags=["hardware"])

VIRTUAL_ROLES = {"vm", "lxc", "container", "docker", "pod", "k8s", "kubernetes", "virtual", "jail"}


def _tx_to_summary(tx: Transaction) -> LinkedTxSummary:
    return LinkedTxSummary(
        id=tx.id,
        item_name=tx.item_name,
        cost=float(tx.cost or 0.0),
        quantity=tx.quantity or 1,
        sold_price=tx.sold_price,
        purchase_date=tx.purchase_date or "",
        vendor=tx.vendor or "",
        status=tx.status or "Owned",
        linked_device_id=tx.linked_device_id,
        linked_component_id=tx.linked_component_id,
    )


def _sub_to_summary(sub: TransactionSubitem) -> LinkedSubitemSummary:
    parent = sub.transaction
    return LinkedSubitemSummary(
        id=sub.id,
        transaction_id=sub.transaction_id,
        name=sub.name,
        category=sub.category or "CPU",
        quantity=sub.quantity or 1,
        status=sub.status or "Owned",
        linked_device_id=sub.linked_device_id,
        linked_component_id=sub.linked_component_id,
        bundle_name=parent.item_name if parent else "",
        bundle_cost=float(parent.cost or 0.0) if parent else 0.0,
        purchase_date=parent.purchase_date if parent else "",
        vendor=parent.vendor if parent else "",
    )


def _component_to_read(
    comp: DeviceComponent,
    tx_by_comp: dict[int, list[LinkedTxSummary]],
    sub_by_comp: dict[int, list[LinkedSubitemSummary]],
) -> DeviceComponentRead:
    return DeviceComponentRead(
        id=comp.id,
        device_id=comp.device_id,
        category=comp.category,
        model_spec=comp.model_spec or "",
        summary=comp.summary or "",
        quantity=comp.quantity or 1,
        custom_fields=comp.custom_fields or {},
        sort_order=comp.sort_order or 0,
        created_at=comp.created_at,
        updated_at=comp.updated_at,
        linked_transactions=tx_by_comp.get(comp.id, []),
        linked_subitems=sub_by_comp.get(comp.id, []),
    )


def _load_component_read(db: Session, comp_id: int) -> DeviceComponentRead:
    comp = db.get(DeviceComponent, comp_id)
    if not comp:
        raise HTTPException(status_code=404, detail="Component not found.")
    txs = db.query(Transaction).filter(Transaction.linked_component_id == comp_id).all()
    subs = (
        db.query(TransactionSubitem)
        .options(joinedload(TransactionSubitem.transaction))
        .filter(TransactionSubitem.linked_component_id == comp_id)
        .all()
    )
    return _component_to_read(
        comp,
        {comp_id: [_tx_to_summary(t) for t in txs]},
        {comp_id: [_sub_to_summary(s) for s in subs]},
    )


@router.get("/hardware", response_model=list[HardwareDeviceRead], dependencies=[Depends(get_current_user)])
def list_hardware_devices(
    include_all_physical: bool = Query(default=True),
    db: Session = Depends(get_db),
) -> list[HardwareDeviceRead]:
    devices = (
        db.query(Device)
        .options(
            joinedload(Device.site),
            joinedload(Device.rack),
            joinedload(Device.primary_ip),
            selectinload(Device.ip_addresses),
            joinedload(Device.parent_device),
            selectinload(Device.components),
            selectinload(Device.drives),
        )
        .order_by(Device.hardware_sort_order.asc(), Device.name.asc())
        .all()
    )

    if not devices:
        return []

    filtered: list[Device] = []
    for d in devices:
        is_virtual = (d.role or "").lower() in VIRTUAL_ROLES or d.parent_device_id is not None
        if is_virtual and not d.hardware_tracked:
            continue
        if not include_all_physical and not (d.hardware_tracked or d.components or d.drives):
            continue
        filtered.append(d)

    if not filtered:
        return []

    child_counts = dict(
        db.query(Device.parent_device_id, func.count(Device.id))
        .filter(Device.parent_device_id.isnot(None))
        .group_by(Device.parent_device_id)
        .all()
    )

    all_linked_txs = (
        db.query(Transaction)
        .filter((Transaction.linked_device_id.isnot(None)) | (Transaction.linked_component_id.isnot(None)))
        .all()
    )
    tx_by_comp: dict[int, list[LinkedTxSummary]] = {}
    tx_by_device_only: dict[int, list[LinkedTxSummary]] = {}
    unique_tx_by_device: dict[int, dict[int, Transaction]] = {}
    for tx in all_linked_txs:
        summary = _tx_to_summary(tx)
        if tx.linked_device_id is not None:
            unique_tx_by_device.setdefault(tx.linked_device_id, {})[tx.id] = tx
            if tx.linked_component_id is None:
                tx_by_device_only.setdefault(tx.linked_device_id, []).append(summary)
        if tx.linked_component_id is not None:
            tx_by_comp.setdefault(tx.linked_component_id, []).append(summary)

    all_linked_subs = (
        db.query(TransactionSubitem)
        .options(joinedload(TransactionSubitem.transaction))
        .filter(
            (TransactionSubitem.linked_device_id.isnot(None))
            | (TransactionSubitem.linked_component_id.isnot(None))
        )
        .all()
    )
    sub_by_comp: dict[int, list[LinkedSubitemSummary]] = {}
    sub_by_device_only: dict[int, list[LinkedSubitemSummary]] = {}
    for sub in all_linked_subs:
        summary = _sub_to_summary(sub)
        if sub.linked_device_id is not None and sub.linked_component_id is None:
            sub_by_device_only.setdefault(sub.linked_device_id, []).append(summary)
        if sub.linked_component_id is not None:
            sub_by_comp.setdefault(sub.linked_component_id, []).append(summary)

    # Latest SMART snapshot per drive
    latest_smart_by_drive: dict[int, SmartSnapshot] = {}
    snaps = (
        db.query(SmartSnapshot)
        .order_by(SmartSnapshot.recorded_at.desc(), SmartSnapshot.id.desc())
        .all()
    )
    for s in snaps:
        if s.drive_id not in latest_smart_by_drive:
            latest_smart_by_drive[s.drive_id] = s

    out: list[HardwareDeviceRead] = []
    for d in filtered:
        comps = sorted(d.components, key=lambda c: (c.sort_order or 0, c.id))
        drives_summary = [
            StorageDriveSummary(
                id=dr.id,
                name=dr.name,
                model=dr.model or "",
                drive_type=dr.drive_type or "NVMe SSD",
                capacity_gb=float(dr.capacity_gb or 0.0),
                capacity_label=dr.capacity_label or "",
                status=dr.status or "In Use",
                latest_health=latest_smart_by_drive[dr.id].health_status if dr.id in latest_smart_by_drive else "UNKNOWN",
                latest_temp_c=latest_smart_by_drive[dr.id].temperature_c if dr.id in latest_smart_by_drive else None,
            )
            for dr in sorted(d.drives, key=lambda x: x.name.lower())
        ]
        total_cost = sum(float(t.cost or 0.0) for t in unique_tx_by_device.get(d.id, {}).values())
        out.append(
            HardwareDeviceRead(
                id=d.id,
                name=d.name,
                role=d.role,
                manufacturer=d.manufacturer,
                model=d.model,
                serial_number=d.serial_number,
                mac_address=d.mac_address,
                site_id=d.site_id,
                rack_id=d.rack_id,
                rack_u_position=d.rack_u_position,
                rack_u_height=d.rack_u_height,
                primary_ip_id=d.primary_ip_id,
                management_url=d.management_url,
                parent_device_id=d.parent_device_id,
                color=d.color,
                notes=d.notes,
                custom_fields=d.custom_fields or {},
                status=d.status or "Active",
                hardware_type=d.hardware_type,
                os=d.os,
                location=d.location,
                hardware_tracked=bool(d.hardware_tracked),
                hardware_sort_order=d.hardware_sort_order or 0,
                site_name=d.site.name if d.site else None,
                rack_name=d.rack.name if d.rack else None,
                primary_ip_address=d.primary_ip.ip_address if d.primary_ip else None,
                parent_device_name=d.parent_device.name if d.parent_device else None,
                ip_count=len(d.ip_addresses),
                child_count=child_counts.get(d.id, 0),
                component_count=len(comps),
                drive_count=len(drives_summary),
                total_linked_cost=total_cost,
                components=[_component_to_read(c, tx_by_comp, sub_by_comp) for c in comps],
                assigned_drives=drives_summary,
                linked_transactions=tx_by_device_only.get(d.id, []),
                linked_subitems=sub_by_device_only.get(d.id, []),
            )
        )
    return out


@router.post("/hardware/reorder", dependencies=[Depends(require_editor)])
def reorder_hardware_devices(payload: ReorderRequest, db: Session = Depends(get_db)) -> dict[str, bool]:
    for idx, dev_id in enumerate(payload.ordered_ids):
        dev = db.get(Device, dev_id)
        if dev:
            dev.hardware_sort_order = idx
    db.commit()
    return {"ok": True}


@router.post(
    "/devices/{device_id}/components",
    response_model=DeviceComponentRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_editor)],
)
def create_component(
    device_id: int,
    payload: DeviceComponentCreate,
    db: Session = Depends(get_db),
) -> DeviceComponentRead:
    dev = db.get(Device, device_id)
    if not dev:
        raise HTTPException(status_code=404, detail="Device not found.")
    cat = payload.category.strip()
    if not cat:
        raise HTTPException(status_code=400, detail="Component category is required.")
    ensure_option_item(db, "component_category", cat)

    max_order = (
        db.query(func.coalesce(func.max(DeviceComponent.sort_order), -1))
        .filter(DeviceComponent.device_id == device_id)
        .scalar()
        or -1
    )
    comp = DeviceComponent(
        device_id=device_id,
        category=cat,
        model_spec=payload.model_spec.strip(),
        summary=payload.summary.strip(),
        quantity=max(1, payload.quantity),
        custom_fields={k.strip(): v.strip() for k, v in payload.custom_fields.items() if k.strip()},
        sort_order=int(max_order) + 1,
    )
    dev.hardware_tracked = True
    db.add(comp)
    db.flush()

    if payload.linked_transaction_ids is not None:
        for tx_id in payload.linked_transaction_ids:
            tx = db.get(Transaction, tx_id)
            if tx:
                tx.linked_device_id = device_id
                tx.linked_component_id = comp.id

    if payload.linked_subitem_ids is not None:
        for sub_id in payload.linked_subitem_ids:
            sub = db.get(TransactionSubitem, sub_id)
            if sub:
                sub.linked_device_id = device_id
                sub.linked_component_id = comp.id

    log_change(db, "create", "device_component", comp.id, f"Added {cat} component to '{dev.name}'")
    db.commit()
    return _load_component_read(db, comp.id)


@router.put(
    "/components/{component_id}",
    response_model=DeviceComponentRead,
    dependencies=[Depends(require_editor)],
)
def update_component(
    component_id: int,
    payload: DeviceComponentUpdate,
    db: Session = Depends(get_db),
) -> DeviceComponentRead:
    comp = db.get(DeviceComponent, component_id)
    if not comp:
        raise HTTPException(status_code=404, detail="Component not found.")
    data = payload.model_dump(exclude_unset=True)
    if "category" in data and data["category"] is not None:
        cat = data["category"].strip()
        if not cat:
            raise HTTPException(status_code=400, detail="Component category cannot be empty.")
        ensure_option_item(db, "component_category", cat)
        comp.category = cat
    if "model_spec" in data and data["model_spec"] is not None:
        comp.model_spec = data["model_spec"].strip()
    if "summary" in data and data["summary"] is not None:
        comp.summary = data["summary"].strip()
    if "quantity" in data and data["quantity"] is not None:
        comp.quantity = max(1, data["quantity"])
    if "custom_fields" in data and data["custom_fields"] is not None:
        comp.custom_fields = {k.strip(): v.strip() for k, v in data["custom_fields"].items() if k.strip()}

    if "linked_transaction_ids" in data and data["linked_transaction_ids"] is not None:
        db.query(Transaction).filter(Transaction.linked_component_id == component_id).update(
            {Transaction.linked_component_id: None}
        )
        for tx_id in data["linked_transaction_ids"]:
            tx = db.get(Transaction, tx_id)
            if tx:
                tx.linked_device_id = comp.device_id
                tx.linked_component_id = comp.id

    if "linked_subitem_ids" in data and data["linked_subitem_ids"] is not None:
        db.query(TransactionSubitem).filter(TransactionSubitem.linked_component_id == component_id).update(
            {TransactionSubitem.linked_component_id: None}
        )
        for sub_id in data["linked_subitem_ids"]:
            sub = db.get(TransactionSubitem, sub_id)
            if sub:
                sub.linked_device_id = comp.device_id
                sub.linked_component_id = comp.id

    log_change(db, "update", "device_component", comp.id, f"Updated {comp.category} component")
    db.commit()
    return _load_component_read(db, comp.id)


@router.delete(
    "/components/{component_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_editor)],
)
def delete_component(component_id: int, db: Session = Depends(get_db)) -> None:
    comp = db.get(DeviceComponent, component_id)
    if not comp:
        raise HTTPException(status_code=404, detail="Component not found.")
    cat = comp.category
    db.delete(comp)
    log_change(db, "delete", "device_component", component_id, f"Deleted {cat} component")
    db.commit()


@router.post("/devices/{device_id}/components/reorder", dependencies=[Depends(require_editor)])
def reorder_components(
    device_id: int,
    payload: ReorderRequest,
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    for idx, comp_id in enumerate(payload.ordered_ids):
        comp = db.get(DeviceComponent, comp_id)
        if comp and comp.device_id == device_id:
            comp.sort_order = idx
    db.commit()
    return {"ok": True}
