from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.models import Device, SmartSnapshot, StorageDrive, Transaction, TransactionSubitem
from app.routers.options import ensure_option_item
from app.schemas import (
    SmartImportRequest,
    SmartInspectCandidate,
    SmartInspectRequest,
    SmartInspectResponse,
    SmartSnapshotRead,
    StorageDriveCreate,
    StorageDriveRead,
    StorageDriveUpdate,
)
from app.services.audit import log_change
from app.services.auth import get_current_user, require_editor
from app.services.smart_parser import parse_smart_data_candidates, select_best_smart_candidate

router = APIRouter(prefix="/drives", tags=["drives"])


def format_capacity_label(gb: float) -> str:
    if gb >= 1000:
        tb = gb / 1000.0
        return f"{int(tb)} TB" if tb.is_integer() else f"{tb:.1f} TB"
    if gb > 0:
        return f"{round(gb)} GB"
    return ""


def _drive_to_read(drive: StorageDrive, latest_smart: SmartSnapshot | None) -> StorageDriveRead:
    return StorageDriveRead(
        id=drive.id,
        name=drive.name,
        model=drive.model or "",
        drive_type=drive.drive_type or "NVMe SSD",
        interface=drive.interface or "NVMe PCIe",
        capacity_gb=float(drive.capacity_gb or 0.0),
        capacity_label=drive.capacity_label or format_capacity_label(float(drive.capacity_gb or 0.0)),
        serial_number=drive.serial_number or "",
        device_id=drive.device_id,
        linked_transaction_id=drive.linked_transaction_id,
        linked_subitem_id=drive.linked_subitem_id,
        status=drive.status or "In Use",
        description=drive.description or "",
        custom_fields=drive.custom_fields or {},
        created_at=drive.created_at,
        updated_at=drive.updated_at,
        device_name=drive.device.name if drive.device else None,
        linked_transaction_name=drive.linked_transaction.item_name if drive.linked_transaction else None,
        linked_transaction_cost=float(drive.linked_transaction.cost) if drive.linked_transaction else None,
        linked_transaction_date=drive.linked_transaction.purchase_date if drive.linked_transaction else None,
        linked_subitem_name=drive.linked_subitem.name if drive.linked_subitem else None,
        latest_smart=SmartSnapshotRead.model_validate(latest_smart) if latest_smart else None,
    )


def _load_drive_read(db: Session, drive_id: int) -> StorageDriveRead:
    d = (
        db.query(StorageDrive)
        .options(
            joinedload(StorageDrive.device),
            joinedload(StorageDrive.linked_transaction),
            joinedload(StorageDrive.linked_subitem),
        )
        .filter(StorageDrive.id == drive_id)
        .first()
    )
    if not d:
        raise HTTPException(status_code=404, detail="Drive not found.")
    latest = (
        db.query(SmartSnapshot)
        .filter(SmartSnapshot.drive_id == drive_id)
        .order_by(SmartSnapshot.recorded_at.desc(), SmartSnapshot.id.desc())
        .first()
    )
    return _drive_to_read(d, latest)


@router.get("", response_model=list[StorageDriveRead], dependencies=[Depends(get_current_user)])
def list_drives(
    device_id: int | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[StorageDriveRead]:
    q = db.query(StorageDrive).options(
        joinedload(StorageDrive.device),
        joinedload(StorageDrive.linked_transaction),
        joinedload(StorageDrive.linked_subitem),
    )
    if device_id is not None:
        q = q.filter(StorageDrive.device_id == device_id)
    drives = q.order_by(StorageDrive.created_at.desc(), StorageDrive.id.desc()).all()

    latest_by_drive: dict[int, SmartSnapshot] = {}
    for snap in (
        db.query(SmartSnapshot)
        .order_by(SmartSnapshot.recorded_at.desc(), SmartSnapshot.id.desc())
        .all()
    ):
        if snap.drive_id not in latest_by_drive:
            latest_by_drive[snap.drive_id] = snap

    return [_drive_to_read(d, latest_by_drive.get(d.id)) for d in drives]


# Static /smart routes MUST be registered before /{drive_id}
@router.post("/smart/inspect", response_model=SmartInspectResponse, dependencies=[Depends(get_current_user)])
def inspect_smart_payload(payload: SmartInspectRequest, db: Session = Depends(get_db)) -> SmartInspectResponse:
    candidates = parse_smart_data_candidates(payload.raw_payload)
    hint_name = hint_model = hint_serial = None
    if payload.drive_id is not None:
        drive = db.get(StorageDrive, payload.drive_id)
        if drive:
            hint_name = drive.name
            hint_model = drive.model
            hint_serial = drive.serial_number
    _, selected_idx = select_best_smart_candidate(
        candidates,
        name=hint_name,
        model=hint_model,
        serial_number=hint_serial,
    )
    return SmartInspectResponse(
        count=len(candidates),
        recommended_index=selected_idx,
        candidates=[
            SmartInspectCandidate(
                index=idx,
                model=c.model,
                serial_number=c.serial_number,
                capacity_gb=c.capacity_gb,
                health_status=c.health_status,
                temperature_c=c.temperature_c,
                power_on_hours=c.power_on_hours,
                raw_format=c.raw_format,
            )
            for idx, c in enumerate(candidates)
        ],
    )


@router.delete(
    "/smart/{snapshot_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_editor)],
)
def delete_smart_snapshot(snapshot_id: int, db: Session = Depends(get_db)) -> None:
    snap = db.get(SmartSnapshot, snapshot_id)
    if not snap:
        raise HTTPException(status_code=404, detail="SMART snapshot not found.")
    db.delete(snap)
    db.commit()


@router.post(
    "",
    response_model=StorageDriveRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_editor)],
)
def create_drive(payload: StorageDriveCreate, db: Session = Depends(get_db)) -> StorageDriveRead:
    if payload.device_id is not None and not db.get(Device, payload.device_id):
        raise HTTPException(status_code=404, detail="Assigned device not found.")
    if payload.linked_transaction_id is not None and not db.get(Transaction, payload.linked_transaction_id):
        raise HTTPException(status_code=404, detail="Linked transaction not found.")
    if payload.linked_subitem_id is not None and not db.get(TransactionSubitem, payload.linked_subitem_id):
        raise HTTPException(status_code=404, detail="Linked sub-item not found.")

    d_type = payload.drive_type.strip() or "NVMe SSD"
    iface = payload.interface.strip() or "NVMe PCIe"
    st = payload.status.strip() or "In Use"
    ensure_option_item(db, "drive_type", d_type)
    ensure_option_item(db, "drive_interface", iface)
    ensure_option_item(db, "drive_status", st)

    cap_gb = float(payload.capacity_gb or 0.0)
    cap_label = payload.capacity_label.strip() or format_capacity_label(cap_gb)
    drive = StorageDrive(
        name=payload.name.strip(),
        model=payload.model.strip(),
        drive_type=d_type,
        interface=iface,
        capacity_gb=cap_gb,
        capacity_label=cap_label,
        serial_number=payload.serial_number.strip(),
        device_id=payload.device_id,
        linked_transaction_id=payload.linked_transaction_id,
        linked_subitem_id=payload.linked_subitem_id,
        status=st,
        description=payload.description.strip(),
        custom_fields={k.strip(): v.strip() for k, v in payload.custom_fields.items() if k.strip()},
    )
    db.add(drive)
    db.flush()
    log_change(db, "create", "storage_drive", drive.id, f"Added drive '{drive.name}'")
    db.commit()
    return _load_drive_read(db, drive.id)


@router.put("/{drive_id}", response_model=StorageDriveRead, dependencies=[Depends(require_editor)])
def update_drive(
    drive_id: int,
    payload: StorageDriveUpdate,
    db: Session = Depends(get_db),
) -> StorageDriveRead:
    drive = db.get(StorageDrive, drive_id)
    if not drive:
        raise HTTPException(status_code=404, detail="Drive not found.")
    data = payload.model_dump(exclude_unset=True)
    if "device_id" in data and data["device_id"] is not None and not db.get(Device, data["device_id"]):
        raise HTTPException(status_code=404, detail="Assigned device not found.")
    if "linked_transaction_id" in data and data["linked_transaction_id"] is not None and not db.get(Transaction, data["linked_transaction_id"]):
        raise HTTPException(status_code=404, detail="Linked transaction not found.")
    if "linked_subitem_id" in data and data["linked_subitem_id"] is not None and not db.get(TransactionSubitem, data["linked_subitem_id"]):
        raise HTTPException(status_code=404, detail="Linked sub-item not found.")

    if "name" in data and data["name"] is not None:
        drive.name = data["name"].strip()
    if "model" in data and data["model"] is not None:
        drive.model = data["model"].strip()
    if "drive_type" in data and data["drive_type"] is not None:
        dt = data["drive_type"].strip() or "NVMe SSD"
        ensure_option_item(db, "drive_type", dt)
        drive.drive_type = dt
    if "interface" in data and data["interface"] is not None:
        iface = data["interface"].strip() or "NVMe PCIe"
        ensure_option_item(db, "drive_interface", iface)
        drive.interface = iface
    if "capacity_gb" in data and data["capacity_gb"] is not None:
        drive.capacity_gb = float(data["capacity_gb"])
    if "capacity_label" in data and data["capacity_label"] is not None:
        drive.capacity_label = data["capacity_label"].strip() or format_capacity_label(drive.capacity_gb)
    elif "capacity_gb" in data:
        drive.capacity_label = format_capacity_label(drive.capacity_gb)
    if "serial_number" in data and data["serial_number"] is not None:
        drive.serial_number = data["serial_number"].strip()
    if "device_id" in data:
        drive.device_id = data["device_id"]
    if "linked_transaction_id" in data:
        drive.linked_transaction_id = data["linked_transaction_id"]
    if "linked_subitem_id" in data:
        drive.linked_subitem_id = data["linked_subitem_id"]
    if "status" in data and data["status"] is not None:
        st = data["status"].strip() or "In Use"
        ensure_option_item(db, "drive_status", st)
        drive.status = st
    if "description" in data and data["description"] is not None:
        drive.description = data["description"].strip()
    if "custom_fields" in data and data["custom_fields"] is not None:
        drive.custom_fields = {k.strip(): v.strip() for k, v in data["custom_fields"].items() if k.strip()}

    log_change(db, "update", "storage_drive", drive.id, f"Updated drive '{drive.name}'")
    db.commit()
    return _load_drive_read(db, drive_id)


@router.delete(
    "/{drive_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_editor)],
)
def delete_drive(drive_id: int, db: Session = Depends(get_db)) -> None:
    drive = db.get(StorageDrive, drive_id)
    if not drive:
        raise HTTPException(status_code=404, detail="Drive not found.")
    name = drive.name
    db.delete(drive)
    log_change(db, "delete", "storage_drive", drive_id, f"Deleted drive '{name}'")
    db.commit()


@router.get("/{drive_id}/smart", response_model=list[SmartSnapshotRead], dependencies=[Depends(get_current_user)])
def list_drive_smart(drive_id: int, db: Session = Depends(get_db)) -> list[SmartSnapshotRead]:
    if not db.get(StorageDrive, drive_id):
        raise HTTPException(status_code=404, detail="Drive not found.")
    rows = (
        db.query(SmartSnapshot)
        .filter(SmartSnapshot.drive_id == drive_id)
        .order_by(SmartSnapshot.recorded_at.desc(), SmartSnapshot.id.desc())
        .all()
    )
    return [SmartSnapshotRead.model_validate(r) for r in rows]


@router.post(
    "/{drive_id}/smart",
    response_model=SmartSnapshotRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_editor)],
)
def import_drive_smart(
    drive_id: int,
    payload: SmartImportRequest,
    db: Session = Depends(get_db),
) -> SmartSnapshotRead:
    drive = db.get(StorageDrive, drive_id)
    if not drive:
        raise HTTPException(status_code=404, detail="Drive not found.")
    candidates = parse_smart_data_candidates(payload.raw_payload)
    parsed, _ = select_best_smart_candidate(
        candidates,
        name=drive.name,
        model=drive.model,
        serial_number=drive.serial_number,
        drive_index=payload.drive_index,
    )
    snap = SmartSnapshot(
        drive_id=drive_id,
        health_status=parsed.health_status,
        temperature_c=parsed.temperature_c,
        power_on_hours=parsed.power_on_hours,
        power_cycle_count=parsed.power_cycle_count,
        wear_level_pct=parsed.wear_level_pct,
        reallocated_sectors=parsed.reallocated_sectors,
        pending_sectors=parsed.pending_sectors,
        data_units_written_tb=parsed.data_units_written_tb,
        raw_format=parsed.raw_format,
        raw_payload=parsed.raw_block,
        parsed_attributes=parsed.parsed_attributes,
    )
    db.add(snap)

    if payload.auto_fill:
        if parsed.model:
            drive.model = parsed.model
        if parsed.serial_number:
            drive.serial_number = parsed.serial_number
        if parsed.capacity_gb and parsed.capacity_gb > 0:
            drive.capacity_gb = parsed.capacity_gb
            drive.capacity_label = format_capacity_label(parsed.capacity_gb)

    log_change(db, "create", "smart_snapshot", drive_id, f"Imported SMART ({parsed.health_status}) for '{drive.name}'")
    db.commit()
    db.refresh(snap)
    return SmartSnapshotRead.model_validate(snap)
