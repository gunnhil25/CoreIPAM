from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload, selectinload

from app.database import get_db
from app.models import Device, DeviceComponent, StorageDrive, Transaction, TransactionSubitem
from app.routers.options import ensure_option_item
from app.schemas import (
    LinkedDriveRef,
    ReorderRequest,
    TransactionCreate,
    TransactionRead,
    TransactionSubitemInput,
    TransactionSubitemRead,
    TransactionSubitemUpdate,
    TransactionUpdate,
)
from app.services.audit import log_change
from app.services.auth import get_current_user, require_editor

router = APIRouter(prefix="/transactions", tags=["transactions"])


def _resolve_device_and_component(
    db: Session,
    device_id: int | None,
    component_id: int | None,
) -> tuple[int | None, int | None]:
    if component_id is not None:
        comp = db.get(DeviceComponent, component_id)
        if not comp:
            raise HTTPException(status_code=404, detail="Linked component not found.")
        if device_id is None:
            return comp.device_id, comp.id
        if comp.device_id != device_id:
            raise HTTPException(status_code=400, detail="Linked component does not belong to the selected device.")
        return device_id, comp.id
    if device_id is not None and not db.get(Device, device_id):
        raise HTTPException(status_code=404, detail="Linked device not found.")
    return device_id, None


def _sub_to_read(sub: TransactionSubitem, drives: list[LinkedDriveRef]) -> TransactionSubitemRead:
    return TransactionSubitemRead(
        id=sub.id,
        transaction_id=sub.transaction_id,
        name=sub.name,
        category=sub.category or "CPU",
        quantity=sub.quantity or 1,
        sold_price=sub.sold_price,
        sold_date=sub.sold_date or "",
        buyer_notes=sub.buyer_notes or "",
        status=sub.status or "Owned",
        linked_device_id=sub.linked_device_id,
        linked_component_id=sub.linked_component_id,
        linked_device_name=sub.linked_device.name if sub.linked_device else None,
        linked_component_category=sub.linked_component.category if sub.linked_component else None,
        linked_component_spec=sub.linked_component.model_spec if sub.linked_component else None,
        linked_drives=drives,
        sort_order=sub.sort_order or 0,
        created_at=sub.created_at,
        updated_at=sub.updated_at,
    )


def _tx_to_read(
    tx: Transaction,
    drives_by_tx: dict[int, list[LinkedDriveRef]],
    drives_by_sub: dict[int, list[LinkedDriveRef]],
) -> TransactionRead:
    subs = sorted(tx.subitems, key=lambda s: (s.sort_order or 0, s.id))
    sub_reads = [_sub_to_read(s, drives_by_sub.get(s.id, [])) for s in subs]
    sub_sold_total = sum(float(s.sold_price or 0.0) for s in subs)
    has_sub_sold = any(s.sold_price is not None for s in subs)
    effective_sold = None if (tx.sold_price is None and not has_sub_sold) else float(tx.sold_price or 0.0) + sub_sold_total
    return TransactionRead(
        id=tx.id,
        item_name=tx.item_name,
        category=tx.category or "Server / PC",
        quantity=tx.quantity or 1,
        cost=float(tx.cost or 0.0),
        sold_price=tx.sold_price,
        purchase_date=tx.purchase_date or "",
        sold_date=tx.sold_date or "",
        vendor=tx.vendor or "",
        status=tx.status or "Owned",
        description=tx.description or "",
        linked_device_id=tx.linked_device_id,
        linked_component_id=tx.linked_component_id,
        linked_device_name=tx.linked_device.name if tx.linked_device else None,
        linked_component_category=tx.linked_component.category if tx.linked_component else None,
        linked_component_spec=tx.linked_component.model_spec if tx.linked_component else None,
        custom_fields=tx.custom_fields or {},
        sort_order=tx.sort_order or 0,
        created_at=tx.created_at,
        updated_at=tx.updated_at,
        linked_drives=drives_by_tx.get(tx.id, []),
        subitems=sub_reads,
        subitems_sold_total=sub_sold_total,
        effective_sold_price=effective_sold,
    )


def _load_tx_read(db: Session, tx_id: int) -> TransactionRead:
    tx = (
        db.query(Transaction)
        .options(
            joinedload(Transaction.linked_device),
            joinedload(Transaction.linked_component),
            selectinload(Transaction.subitems).joinedload(TransactionSubitem.linked_device),
            selectinload(Transaction.subitems).joinedload(TransactionSubitem.linked_component),
        )
        .filter(Transaction.id == tx_id)
        .first()
    )
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found.")
    drives = db.query(StorageDrive).filter(StorageDrive.linked_transaction_id == tx_id).all()
    drives_by_tx: dict[int, list[LinkedDriveRef]] = {}
    drives_by_sub: dict[int, list[LinkedDriveRef]] = {}
    for d in drives:
        ref = LinkedDriveRef(id=d.id, name=d.name)
        if d.linked_subitem_id is not None:
            drives_by_sub.setdefault(d.linked_subitem_id, []).append(ref)
        elif d.linked_transaction_id == tx_id:
            drives_by_tx.setdefault(tx_id, []).append(ref)
    return _tx_to_read(tx, drives_by_tx, drives_by_sub)


def _load_sub_read(db: Session, sub_id: int) -> TransactionSubitemRead:
    sub = (
        db.query(TransactionSubitem)
        .options(
            joinedload(TransactionSubitem.linked_device),
            joinedload(TransactionSubitem.linked_component),
        )
        .filter(TransactionSubitem.id == sub_id)
        .first()
    )
    if not sub:
        raise HTTPException(status_code=404, detail="Sub-item not found.")
    drives = db.query(StorageDrive).filter(StorageDrive.linked_subitem_id == sub_id).all()
    return _sub_to_read(sub, [LinkedDriveRef(id=d.id, name=d.name) for d in drives])


@router.get("", response_model=list[TransactionRead], dependencies=[Depends(get_current_user)])
def list_transactions(db: Session = Depends(get_db)) -> list[TransactionRead]:
    rows = (
        db.query(Transaction)
        .options(
            joinedload(Transaction.linked_device),
            joinedload(Transaction.linked_component),
            selectinload(Transaction.subitems).joinedload(TransactionSubitem.linked_device),
            selectinload(Transaction.subitems).joinedload(TransactionSubitem.linked_component),
        )
        .order_by(Transaction.sort_order.asc(), Transaction.id.asc())
        .all()
    )
    drives = (
        db.query(StorageDrive)
        .filter((StorageDrive.linked_transaction_id.isnot(None)) | (StorageDrive.linked_subitem_id.isnot(None)))
        .all()
    )
    drives_by_tx: dict[int, list[LinkedDriveRef]] = {}
    drives_by_sub: dict[int, list[LinkedDriveRef]] = {}
    for d in drives:
        ref = LinkedDriveRef(id=d.id, name=d.name)
        if d.linked_subitem_id is not None:
            drives_by_sub.setdefault(d.linked_subitem_id, []).append(ref)
        elif d.linked_transaction_id is not None:
            drives_by_tx.setdefault(d.linked_transaction_id, []).append(ref)
    return [_tx_to_read(r, drives_by_tx, drives_by_sub) for r in rows]


# Static / subitem routes MUST precede /{tx_id}
@router.post("/reorder", dependencies=[Depends(require_editor)])
def reorder_transactions(payload: ReorderRequest, db: Session = Depends(get_db)) -> dict[str, bool]:
    for idx, tx_id in enumerate(payload.ordered_ids):
        tx = db.get(Transaction, tx_id)
        if tx:
            tx.sort_order = idx
    db.commit()
    return {"ok": True}


@router.put("/subitems/{sub_id}", response_model=TransactionSubitemRead, dependencies=[Depends(require_editor)])
def update_subitem(
    sub_id: int,
    payload: TransactionSubitemUpdate,
    db: Session = Depends(get_db),
) -> TransactionSubitemRead:
    sub = db.get(TransactionSubitem, sub_id)
    if not sub:
        raise HTTPException(status_code=404, detail="Sub-item not found.")
    data = payload.model_dump(exclude_unset=True)
    if "name" in data and data["name"] is not None:
        sub.name = data["name"].strip()
    if "category" in data and data["category"] is not None:
        cat = data["category"].strip() or "CPU"
        ensure_option_item(db, "component_category", cat)
        sub.category = cat
    if "quantity" in data and data["quantity"] is not None:
        sub.quantity = max(1, data["quantity"])
    if "sold_price" in data:
        sub.sold_price = data["sold_price"]
    if "sold_date" in data and data["sold_date"] is not None:
        sub.sold_date = data["sold_date"].strip()
    if "buyer_notes" in data and data["buyer_notes"] is not None:
        sub.buyer_notes = data["buyer_notes"].strip()
    if "status" in data and data["status"] is not None:
        st = data["status"].strip() or "Owned"
        ensure_option_item(db, "purchase_status", st)
        sub.status = st
    if "linked_device_id" in data or "linked_component_id" in data:
        dev_id = data.get("linked_device_id", sub.linked_device_id)
        comp_id = data.get("linked_component_id", sub.linked_component_id if dev_id is not None else None)
        dev_id, comp_id = _resolve_device_and_component(db, dev_id, comp_id)
        sub.linked_device_id = dev_id
        sub.linked_component_id = comp_id
    db.commit()
    return _load_sub_read(db, sub_id)


@router.delete(
    "/subitems/{sub_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_editor)],
)
def delete_subitem(sub_id: int, db: Session = Depends(get_db)) -> None:
    sub = db.get(TransactionSubitem, sub_id)
    if not sub:
        raise HTTPException(status_code=404, detail="Sub-item not found.")
    db.delete(sub)
    db.commit()


@router.post(
    "/{tx_id}/subitems",
    response_model=TransactionSubitemRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_editor)],
)
def create_subitem(
    tx_id: int,
    payload: TransactionSubitemInput,
    db: Session = Depends(get_db),
) -> TransactionSubitemRead:
    if not db.get(Transaction, tx_id):
        raise HTTPException(status_code=404, detail="Transaction not found.")
    dev_id, comp_id = _resolve_device_and_component(db, payload.linked_device_id, payload.linked_component_id)
    cat = payload.category.strip() or "CPU"
    ensure_option_item(db, "component_category", cat)
    st = (payload.status or "").strip() or ("Sold" if payload.sold_price is not None else "Owned")
    ensure_option_item(db, "purchase_status", st)
    max_order = (
        db.query(func.coalesce(func.max(TransactionSubitem.sort_order), -1))
        .filter(TransactionSubitem.transaction_id == tx_id)
        .scalar()
        or -1
    )
    sub = TransactionSubitem(
        transaction_id=tx_id,
        name=payload.name.strip(),
        category=cat,
        quantity=max(1, payload.quantity),
        sold_price=payload.sold_price,
        sold_date=payload.sold_date.strip(),
        buyer_notes=payload.buyer_notes.strip(),
        status=st,
        linked_device_id=dev_id,
        linked_component_id=comp_id,
        sort_order=int(max_order) + 1,
    )
    db.add(sub)
    db.commit()
    return _load_sub_read(db, sub.id)


@router.post(
    "",
    response_model=TransactionRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_editor)],
)
def create_transaction(payload: TransactionCreate, db: Session = Depends(get_db)) -> TransactionRead:
    dev_id, comp_id = _resolve_device_and_component(db, payload.linked_device_id, payload.linked_component_id)
    cat = payload.category.strip() or "Server / PC"
    ensure_option_item(db, "purchase_category", cat)
    st = (payload.status or "").strip() or ("Sold" if payload.sold_price is not None else "Owned")
    ensure_option_item(db, "purchase_status", st)
    max_order = db.query(func.coalesce(func.max(Transaction.sort_order), -1)).scalar() or -1

    tx = Transaction(
        item_name=payload.item_name.strip(),
        category=cat,
        quantity=max(1, payload.quantity),
        cost=float(payload.cost),
        sold_price=payload.sold_price,
        purchase_date=payload.purchase_date.strip(),
        sold_date=payload.sold_date.strip(),
        vendor=payload.vendor.strip(),
        status=st,
        description=payload.description.strip(),
        linked_device_id=dev_id,
        linked_component_id=comp_id,
        custom_fields={k.strip(): v.strip() for k, v in payload.custom_fields.items() if k.strip()},
        sort_order=int(max_order) + 1,
    )
    db.add(tx)
    db.flush()

    for idx, sub_in in enumerate(payload.subitems):
        if not sub_in.name.strip():
            continue
        s_dev, s_comp = _resolve_device_and_component(db, sub_in.linked_device_id, sub_in.linked_component_id)
        s_cat = sub_in.category.strip() or "CPU"
        ensure_option_item(db, "component_category", s_cat)
        s_st = (sub_in.status or "").strip() or ("Sold" if sub_in.sold_price is not None else "Owned")
        ensure_option_item(db, "purchase_status", s_st)
        db.add(
            TransactionSubitem(
                transaction_id=tx.id,
                name=sub_in.name.strip(),
                category=s_cat,
                quantity=max(1, sub_in.quantity),
                sold_price=sub_in.sold_price,
                sold_date=sub_in.sold_date.strip(),
                buyer_notes=sub_in.buyer_notes.strip(),
                status=s_st,
                linked_device_id=s_dev,
                linked_component_id=s_comp,
                sort_order=idx,
            )
        )

    log_change(db, "create", "transaction", tx.id, f"Added purchase '{tx.item_name}' ({tx.cost:.2f})")
    db.commit()
    return _load_tx_read(db, tx.id)


@router.put("/{tx_id}", response_model=TransactionRead, dependencies=[Depends(require_editor)])
def update_transaction(
    tx_id: int,
    payload: TransactionUpdate,
    db: Session = Depends(get_db),
) -> TransactionRead:
    tx = db.get(Transaction, tx_id)
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found.")
    data = payload.model_dump(exclude_unset=True)
    if "item_name" in data and data["item_name"] is not None:
        tx.item_name = data["item_name"].strip()
    if "category" in data and data["category"] is not None:
        cat = data["category"].strip() or "Server / PC"
        ensure_option_item(db, "purchase_category", cat)
        tx.category = cat
    if "quantity" in data and data["quantity"] is not None:
        tx.quantity = max(1, data["quantity"])
    if "cost" in data and data["cost"] is not None:
        tx.cost = float(data["cost"])
    if "sold_price" in data:
        tx.sold_price = data["sold_price"]
    if "purchase_date" in data and data["purchase_date"] is not None:
        tx.purchase_date = data["purchase_date"].strip()
    if "sold_date" in data and data["sold_date"] is not None:
        tx.sold_date = data["sold_date"].strip()
    if "vendor" in data and data["vendor"] is not None:
        tx.vendor = data["vendor"].strip()
    if "status" in data and data["status"] is not None:
        st = data["status"].strip() or "Owned"
        ensure_option_item(db, "purchase_status", st)
        tx.status = st
    if "description" in data and data["description"] is not None:
        tx.description = data["description"].strip()
    if "custom_fields" in data and data["custom_fields"] is not None:
        tx.custom_fields = {k.strip(): v.strip() for k, v in data["custom_fields"].items() if k.strip()}
    if "linked_device_id" in data or "linked_component_id" in data:
        dev_id = data.get("linked_device_id", tx.linked_device_id)
        comp_id = data.get("linked_component_id", tx.linked_component_id if dev_id is not None else None)
        dev_id, comp_id = _resolve_device_and_component(db, dev_id, comp_id)
        tx.linked_device_id = dev_id
        tx.linked_component_id = comp_id

    if "subitems" in data and payload.subitems is not None:
        existing_subs = {s.id: s for s in db.query(TransactionSubitem).filter(TransactionSubitem.transaction_id == tx_id).all()}
        keep_ids: set[int] = set()
        for idx, sub_in in enumerate(payload.subitems):
            if not sub_in.name.strip():
                continue
            s_dev, s_comp = _resolve_device_and_component(db, sub_in.linked_device_id, sub_in.linked_component_id)
            s_cat = sub_in.category.strip() or "CPU"
            ensure_option_item(db, "component_category", s_cat)
            s_st = (sub_in.status or "").strip() or ("Sold" if sub_in.sold_price is not None else "Owned")
            ensure_option_item(db, "purchase_status", s_st)
            if sub_in.id is not None and sub_in.id in existing_subs:
                sub = existing_subs[sub_in.id]
                keep_ids.add(sub.id)
                sub.name = sub_in.name.strip()
                sub.category = s_cat
                sub.quantity = max(1, sub_in.quantity)
                sub.sold_price = sub_in.sold_price
                sub.sold_date = sub_in.sold_date.strip()
                sub.buyer_notes = sub_in.buyer_notes.strip()
                sub.status = s_st
                sub.linked_device_id = s_dev
                sub.linked_component_id = s_comp
                sub.sort_order = idx
            else:
                new_sub = TransactionSubitem(
                    transaction_id=tx_id,
                    name=sub_in.name.strip(),
                    category=s_cat,
                    quantity=max(1, sub_in.quantity),
                    sold_price=sub_in.sold_price,
                    sold_date=sub_in.sold_date.strip(),
                    buyer_notes=sub_in.buyer_notes.strip(),
                    status=s_st,
                    linked_device_id=s_dev,
                    linked_component_id=s_comp,
                    sort_order=idx,
                )
                db.add(new_sub)
                db.flush()
                keep_ids.add(new_sub.id)
        for old_id, old_sub in existing_subs.items():
            if old_id not in keep_ids:
                db.delete(old_sub)

    log_change(db, "update", "transaction", tx.id, f"Updated purchase '{tx.item_name}'")
    db.commit()
    return _load_tx_read(db, tx_id)


@router.delete(
    "/{tx_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_editor)],
)
def delete_transaction(tx_id: int, db: Session = Depends(get_db)) -> None:
    tx = db.get(Transaction, tx_id)
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found.")
    name = tx.item_name
    db.delete(tx)
    log_change(db, "delete", "transaction", tx_id, f"Deleted purchase '{name}'")
    db.commit()
