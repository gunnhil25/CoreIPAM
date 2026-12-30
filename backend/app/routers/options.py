from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    Device,
    DeviceComponent,
    Link,
    OptionItem,
    StorageDrive,
    Transaction,
    TransactionSubitem,
    VPN,
    WirelessSSID,
    WishlistItem,
)
from app.schemas import OptionCategory, OptionItemCreate, OptionItemRead, OptionItemUpdate
from app.services.audit import log_change
from app.services.auth import get_current_user, require_editor

router = APIRouter(prefix="/options", tags=["options"])


def ensure_option_item(db: Session, category: str, name: str | None) -> None:
    if not name:
        return
    cleaned = name.strip()
    if not cleaned:
        return
    exists = (
        db.query(OptionItem)
        .filter(OptionItem.category == category, OptionItem.name == cleaned)
        .first()
    )
    if not exists:
        db.add(OptionItem(category=category, name=cleaned))


@router.get("", response_model=list[OptionItemRead], dependencies=[Depends(get_current_user)])
def list_options(
    category: OptionCategory | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[OptionItemRead]:
    q = db.query(OptionItem)
    if category:
        q = q.filter(OptionItem.category == category)
    rows = q.order_by(OptionItem.category, OptionItem.sort_order, OptionItem.name).all()
    return [OptionItemRead.model_validate(r) for r in rows]


@router.post(
    "",
    response_model=OptionItemRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_editor)],
)
def create_option(payload: OptionItemCreate, db: Session = Depends(get_db)) -> OptionItemRead:
    cleaned = payload.name.strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="Option name cannot be empty.")
    dup = (
        db.query(OptionItem)
        .filter(OptionItem.category == payload.category, OptionItem.name == cleaned)
        .first()
    )
    if dup:
        raise HTTPException(status_code=409, detail=f"Option '{cleaned}' already exists.")
    color = payload.color.strip() if payload.color else None
    item = OptionItem(
        category=payload.category,
        name=cleaned,
        color=color or None,
        line_style=payload.line_style,
        sort_order=payload.sort_order,
    )
    db.add(item)
    db.flush()
    log_change(db, "create", "option_item", item.id, f"Added {payload.category} option '{cleaned}'")
    db.commit()
    db.refresh(item)
    return OptionItemRead.model_validate(item)


@router.put("/{option_id}", response_model=OptionItemRead, dependencies=[Depends(require_editor)])
def update_option(
    option_id: int,
    payload: OptionItemUpdate,
    db: Session = Depends(get_db),
) -> OptionItemRead:
    item = db.get(OptionItem, option_id)
    if not item:
        raise HTTPException(status_code=404, detail="Option not found.")
    data = payload.model_dump(exclude_unset=True)
    if "name" in data and data["name"] is not None:
        cleaned = data["name"].strip()
        if not cleaned:
            raise HTTPException(status_code=400, detail="Option name cannot be empty.")
        if cleaned != item.name:
            dup = (
                db.query(OptionItem)
                .filter(OptionItem.category == item.category, OptionItem.name == cleaned)
                .first()
            )
            if dup:
                raise HTTPException(status_code=409, detail=f"Option '{cleaned}' already exists.")
            old_name = item.name
            item.name = cleaned
            # Keep existing entities in sync with the renamed option
            if item.category == "link_type":
                db.query(Link).filter(Link.link_type == old_name).update({Link.link_type: cleaned})
            elif item.category == "wireless_security":
                db.query(WirelessSSID).filter(WirelessSSID.security == old_name).update({WirelessSSID.security: cleaned})
            elif item.category == "vpn_protocol":
                db.query(VPN).filter(VPN.protocol == old_name).update({VPN.protocol: cleaned})
            elif item.category == "hardware_type":
                db.query(Device).filter(Device.hardware_type == old_name).update({Device.hardware_type: cleaned})
            elif item.category == "device_status":
                db.query(Device).filter(Device.status == old_name).update({Device.status: cleaned})
            elif item.category == "component_category":
                db.query(DeviceComponent).filter(DeviceComponent.category == old_name).update({DeviceComponent.category: cleaned})
                db.query(TransactionSubitem).filter(TransactionSubitem.category == old_name).update({TransactionSubitem.category: cleaned})
            elif item.category == "drive_type":
                db.query(StorageDrive).filter(StorageDrive.drive_type == old_name).update({StorageDrive.drive_type: cleaned})
            elif item.category == "drive_interface":
                db.query(StorageDrive).filter(StorageDrive.interface == old_name).update({StorageDrive.interface: cleaned})
            elif item.category == "drive_status":
                db.query(StorageDrive).filter(StorageDrive.status == old_name).update({StorageDrive.status: cleaned})
            elif item.category == "purchase_category":
                db.query(Transaction).filter(Transaction.category == old_name).update({Transaction.category: cleaned})
            elif item.category == "purchase_status":
                db.query(Transaction).filter(Transaction.status == old_name).update({Transaction.status: cleaned})
                db.query(TransactionSubitem).filter(TransactionSubitem.status == old_name).update({TransactionSubitem.status: cleaned})
            elif item.category == "wishlist_role":
                db.query(WishlistItem).filter(WishlistItem.role == old_name).update({WishlistItem.role: cleaned})
            elif item.category == "wishlist_status":
                db.query(WishlistItem).filter(WishlistItem.status == old_name).update({WishlistItem.status: cleaned})
            log_change(db, "update", "option_item", item.id, f"Renamed {item.category} '{old_name}' → '{cleaned}'")
    if "color" in data:
        item.color = data["color"].strip() if data["color"] else None
    if "line_style" in data:
        item.line_style = data["line_style"]
    if "sort_order" in data and data["sort_order"] is not None:
        item.sort_order = data["sort_order"]
    db.commit()
    db.refresh(item)
    return OptionItemRead.model_validate(item)


@router.delete("/{option_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_editor)])
def delete_option(option_id: int, db: Session = Depends(get_db)) -> None:
    item = db.get(OptionItem, option_id)
    if not item:
        raise HTTPException(status_code=404, detail="Option not found.")
    cat, name = item.category, item.name
    db.delete(item)
    log_change(db, "delete", "option_item", option_id, f"Deleted {cat} option '{name}'")
    db.commit()
