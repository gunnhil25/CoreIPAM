from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import AppSetting, CustomFieldDef
from app.schemas import CustomFieldDefCreate, CustomFieldDefRead, CustomFieldDefUpdate
from app.services.audit import log_change
from app.services.auth import get_current_user

router = APIRouter(tags=["settings"])

DEFAULT_APP_SETTINGS: dict[str, str] = {
    "currency_symbol": "$",
    "currency_code": "AUD",
    "compact_tables": "false",
}


def get_app_settings_map(db: Session) -> dict[str, str]:
    merged = dict(DEFAULT_APP_SETTINGS)
    for row in db.query(AppSetting).filter(~AppSetting.key.startswith("_system.")).all():
        merged[row.key] = row.value
    return merged


@router.get("/settings", response_model=dict[str, str], dependencies=[Depends(get_current_user)])
def read_settings(db: Session = Depends(get_db)) -> dict[str, str]:
    return get_app_settings_map(db)


@router.put("/settings", response_model=dict[str, str], dependencies=[Depends(get_current_user)])
def update_settings(payload: dict[str, str | int | float | bool], db: Session = Depends(get_db)) -> dict[str, str]:
    for key, val in payload.items():
        clean_key = key.strip()
        if not clean_key or len(clean_key) > 64 or clean_key.startswith("_system."):
            continue
        str_val = str(val).lower() if isinstance(val, bool) else str(val)
        existing = db.get(AppSetting, clean_key)
        if existing:
            existing.value = str_val[:255]
        else:
            db.add(AppSetting(key=clean_key, value=str_val[:255]))
    db.commit()
    return get_app_settings_map(db)


@router.get("/field-defs", response_model=list[CustomFieldDefRead], dependencies=[Depends(get_current_user)])
def list_field_defs(
    entity_type: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[CustomFieldDefRead]:
    q = db.query(CustomFieldDef)
    if entity_type:
        q = q.filter(CustomFieldDef.entity_type == entity_type)
    rows = q.order_by(CustomFieldDef.entity_type, CustomFieldDef.sort_order, CustomFieldDef.field_name).all()
    return [CustomFieldDefRead.model_validate(r) for r in rows]


@router.post(
    "/field-defs",
    response_model=CustomFieldDefRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(get_current_user)],
)
def create_field_def(payload: CustomFieldDefCreate, db: Session = Depends(get_db)) -> CustomFieldDefRead:
    name = payload.field_name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Field name is required.")
    existing = (
        db.query(CustomFieldDef)
        .filter(CustomFieldDef.entity_type == payload.entity_type, CustomFieldDef.field_name == name)
        .first()
    )
    if existing:
        return CustomFieldDefRead.model_validate(existing)
    max_order = (
        db.query(func.coalesce(func.max(CustomFieldDef.sort_order), -1))
        .filter(CustomFieldDef.entity_type == payload.entity_type)
        .scalar()
        or -1
    )
    item = CustomFieldDef(
        entity_type=payload.entity_type,
        field_name=name,
        field_type=payload.field_type,
        unit=payload.unit.strip(),
        sort_order=int(max_order) + 1,
    )
    db.add(item)
    db.flush()
    log_change(db, "create", "custom_field_def", item.id, f"Added field template '{name}' for {payload.entity_type}")
    db.commit()
    db.refresh(item)
    return CustomFieldDefRead.model_validate(item)


@router.put("/field-defs/{def_id}", response_model=CustomFieldDefRead, dependencies=[Depends(get_current_user)])
def update_field_def(
    def_id: int,
    payload: CustomFieldDefUpdate,
    db: Session = Depends(get_db),
) -> CustomFieldDefRead:
    item = db.get(CustomFieldDef, def_id)
    if not item:
        raise HTTPException(status_code=404, detail="Field definition not found.")
    data = payload.model_dump(exclude_unset=True)
    if "field_name" in data and data["field_name"] is not None:
        cleaned = data["field_name"].strip()
        if not cleaned:
            raise HTTPException(status_code=400, detail="Field name cannot be empty.")
        item.field_name = cleaned
    if "field_type" in data and data["field_type"] is not None:
        item.field_type = data["field_type"]
    if "unit" in data and data["unit"] is not None:
        item.unit = data["unit"].strip()
    db.commit()
    db.refresh(item)
    return CustomFieldDefRead.model_validate(item)


@router.delete(
    "/field-defs/{def_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(get_current_user)],
)
def delete_field_def(def_id: int, db: Session = Depends(get_db)) -> None:
    item = db.get(CustomFieldDef, def_id)
    if not item:
        raise HTTPException(status_code=404, detail="Field definition not found.")
    name = item.field_name
    db.delete(item)
    log_change(db, "delete", "custom_field_def", def_id, f"Deleted field template '{name}'")
    db.commit()
