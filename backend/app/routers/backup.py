from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas import BackupPayload, HTImportCommitRequest, HTImportCommitResponse, HTImportPreviewResponse
from app.services.auth import get_current_user, require_admin
from app.services.backup import (
    create_snapshot,
    delete_snapshot,
    export_backup,
    export_csv,
    import_backup,
    list_snapshots,
    read_snapshot,
    restore_snapshot,
)
from app.services.ht_importer import commit_hardware_tracker_import, preview_hardware_tracker_import
from app.services.seed import seed_homelab_data

router = APIRouter(tags=["backup"])


@router.get("/backup/export", dependencies=[Depends(get_current_user)])
def api_export_backup(db: Session = Depends(get_db)) -> Response:
    payload = export_backup(db)
    date_tag = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return Response(
        content=json.dumps(payload, indent=2),
        media_type="application/json; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="coreipam_backup_{date_tag}.json"'},
    )


@router.get("/backup/export/csv", dependencies=[Depends(get_current_user)])
def api_export_csv(
    entity: Literal["ips", "devices", "subnets", "drives", "transactions"] = Query(default="ips"),
    db: Session = Depends(get_db),
) -> Response:
    csv_text, filename = export_csv(db, entity)
    return Response(
        content=csv_text,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/backup/import", dependencies=[Depends(require_admin)])
def api_import_backup(payload: BackupPayload, db: Session = Depends(get_db)) -> dict:
    counts = import_backup(db, payload.data)
    return {"status": "ok", "restored": counts}


@router.get("/backup/snapshots", dependencies=[Depends(require_admin)])
def api_list_snapshots() -> list[dict]:
    return list_snapshots()


@router.post("/backup/snapshots", dependencies=[Depends(require_admin)])
def api_create_snapshot(db: Session = Depends(get_db)) -> dict:
    return create_snapshot(db)


@router.get("/backup/snapshots/{filename}", dependencies=[Depends(require_admin)])
def api_download_snapshot(filename: str) -> Response:
    content = read_snapshot(filename)
    return Response(
        content=content,
        media_type="application/json; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/backup/snapshots/{filename}/restore", dependencies=[Depends(require_admin)])
def api_restore_snapshot(filename: str, db: Session = Depends(get_db)) -> dict:
    counts = restore_snapshot(db, filename)
    return {"status": "ok", "restored": counts}


@router.delete("/backup/snapshots/{filename}", dependencies=[Depends(require_admin)])
def api_delete_snapshot(filename: str) -> dict:
    delete_snapshot(filename)
    return {"status": "deleted", "filename": filename}


@router.post("/seed/homelab", dependencies=[Depends(require_admin)])
def api_seed_homelab(db: Session = Depends(get_db)) -> dict:
    counts = seed_homelab_data(db)
    return {"status": "ok", "seeded": counts}


@router.post(
    "/backup/hardware-tracker/preview",
    response_model=HTImportPreviewResponse,
    dependencies=[Depends(require_admin)],
)
def api_ht_import_preview(payload: dict, db: Session = Depends(get_db)) -> HTImportPreviewResponse:
    return preview_hardware_tracker_import(db, payload)


@router.post(
    "/backup/hardware-tracker/commit",
    response_model=HTImportCommitResponse,
    dependencies=[Depends(require_admin)],
)
def api_ht_import_commit(payload: HTImportCommitRequest, db: Session = Depends(get_db)) -> HTImportCommitResponse:
    return commit_hardware_tracker_import(db, payload)
