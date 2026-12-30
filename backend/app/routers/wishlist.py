from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Device, Transaction, WishlistItem
from app.routers.options import ensure_option_item
from app.routers.transactions import _load_tx_read
from app.schemas import (
    WishlistItemCreate,
    WishlistItemRead,
    WishlistItemUpdate,
    WishlistPurchaseRequest,
    WishlistPurchaseResponse,
)
from app.services.audit import log_change
from app.services.auth import get_current_user, require_editor
from app.services.ipam import normalize_web_url

router = APIRouter(prefix="/wishlist", tags=["wishlist"])


@router.get("", response_model=list[WishlistItemRead], dependencies=[Depends(get_current_user)])
def list_wishlist(db: Session = Depends(get_db)) -> list[WishlistItemRead]:
    rows = db.query(WishlistItem).order_by(WishlistItem.created_at.desc(), WishlistItem.id.desc()).all()
    return [WishlistItemRead.model_validate(r) for r in rows]


@router.post(
    "",
    response_model=WishlistItemRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_editor)],
)
def create_wishlist_item(payload: WishlistItemCreate, db: Session = Depends(get_db)) -> WishlistItemRead:
    role = payload.role.strip() or "Storage"
    st = payload.status.strip() or "Researching"
    ensure_option_item(db, "wishlist_role", role)
    ensure_option_item(db, "wishlist_status", st)
    url = normalize_web_url(payload.url) if payload.url.strip() else ""
    item = WishlistItem(
        name=payload.name.strip(),
        role=role,
        brand=payload.brand.strip(),
        model=payload.model.strip(),
        estimated_cost=payload.estimated_cost,
        priority=payload.priority,
        status=st,
        url=url or "",
        description=payload.description.strip(),
        custom_fields={k.strip(): v.strip() for k, v in payload.custom_fields.items() if k.strip()},
    )
    db.add(item)
    db.flush()
    log_change(db, "create", "wishlist_item", item.id, f"Added wishlist item '{item.name}'")
    db.commit()
    db.refresh(item)
    return WishlistItemRead.model_validate(item)


@router.put("/{item_id}", response_model=WishlistItemRead, dependencies=[Depends(require_editor)])
def update_wishlist_item(
    item_id: int,
    payload: WishlistItemUpdate,
    db: Session = Depends(get_db),
) -> WishlistItemRead:
    item = db.get(WishlistItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Wishlist item not found.")
    data = payload.model_dump(exclude_unset=True)
    if "name" in data and data["name"] is not None:
        item.name = data["name"].strip()
    if "role" in data and data["role"] is not None:
        role = data["role"].strip() or "Storage"
        ensure_option_item(db, "wishlist_role", role)
        item.role = role
    if "brand" in data and data["brand"] is not None:
        item.brand = data["brand"].strip()
    if "model" in data and data["model"] is not None:
        item.model = data["model"].strip()
    if "estimated_cost" in data:
        item.estimated_cost = data["estimated_cost"]
    if "priority" in data and data["priority"] is not None:
        item.priority = data["priority"]
    if "status" in data and data["status"] is not None:
        st = data["status"].strip() or "Researching"
        ensure_option_item(db, "wishlist_status", st)
        item.status = st
    if "url" in data and data["url"] is not None:
        raw_url = data["url"].strip()
        item.url = (normalize_web_url(raw_url) or "") if raw_url else ""
    if "description" in data and data["description"] is not None:
        item.description = data["description"].strip()
    if "custom_fields" in data and data["custom_fields"] is not None:
        item.custom_fields = {k.strip(): v.strip() for k, v in data["custom_fields"].items() if k.strip()}
    log_change(db, "update", "wishlist_item", item.id, f"Updated wishlist item '{item.name}'")
    db.commit()
    db.refresh(item)
    return WishlistItemRead.model_validate(item)


@router.delete(
    "/{item_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_editor)],
)
def delete_wishlist_item(item_id: int, db: Session = Depends(get_db)) -> None:
    item = db.get(WishlistItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Wishlist item not found.")
    name = item.name
    db.delete(item)
    log_change(db, "delete", "wishlist_item", item_id, f"Deleted wishlist item '{name}'")
    db.commit()


@router.post(
    "/{item_id}/purchase",
    response_model=WishlistPurchaseResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_editor)],
)
def mark_wishlist_purchased(
    item_id: int,
    payload: WishlistPurchaseRequest,
    db: Session = Depends(get_db),
) -> WishlistPurchaseResponse:
    item = db.get(WishlistItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Wishlist item not found.")
    if payload.linked_device_id is not None and not db.get(Device, payload.linked_device_id):
        raise HTTPException(status_code=404, detail="Linked device not found.")

    ensure_option_item(db, "wishlist_status", "Purchased")
    item.status = "Purchased"

    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    final_cost = payload.actual_cost if payload.actual_cost is not None else float(item.estimated_cost or 0.0)
    title = " ".join(p for p in [item.brand, item.name] if p).strip() or item.name
    desc_parts = [
        f"Role: {item.role}" if item.role else "",
        f"Model: {item.model}" if item.model else "",
        item.description or "",
    ]
    desc = " · ".join(p for p in desc_parts if p)
    max_order = db.query(func.coalesce(func.max(Transaction.sort_order), -1)).scalar() or -1

    cat = item.role or "Server / PC"
    ensure_option_item(db, "purchase_category", cat)
    tx = Transaction(
        item_name=title,
        category=cat,
        quantity=1,
        cost=float(final_cost),
        sold_price=None,
        purchase_date=(payload.purchase_date or "").strip() or today,
        sold_date="",
        vendor=payload.vendor.strip(),
        status="Owned",
        description=desc,
        linked_device_id=payload.linked_device_id,
        custom_fields=dict(item.custom_fields or {}),
        sort_order=int(max_order) + 1,
    )
    db.add(tx)
    db.flush()
    log_change(db, "purchase", "wishlist_item", item.id, f"Marked '{item.name}' purchased ({final_cost:.2f})")
    db.commit()
    db.refresh(item)
    return WishlistPurchaseResponse(
        wishlist_item=WishlistItemRead.model_validate(item),
        transaction=_load_tx_read(db, tx.id),
    )
