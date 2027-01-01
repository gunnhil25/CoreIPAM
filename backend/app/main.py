from __future__ import annotations

from contextlib import asynccontextmanager
import logging
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.exc import IntegrityError

from app.config import settings
from app.database import dispose_all_engines, open_auth_session
from app.migrations import run_all_migrations
from app.routers import (
    auth,
    backup,
    dashboard,
    devices,
    drives,
    hardware,
    health,
    ips,
    links,
    options,
    racks,
    search,
    settings_prefs,
    sites,
    subnets,
    topology,
    transactions,
    users,
    vlans,
    vpns,
    wireless,
    wishlist,
)
from app.services.audit import prune_audit_logs


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        run_all_migrations()
    except Exception:
        logging.getLogger("uvicorn.error").exception("CoreIPAM startup migration failed")
        raise
    with open_auth_session() as db:
        try:
            if prune_audit_logs(db) > 0:
                db.commit()
        except Exception:
            db.rollback()
    try:
        yield
    finally:
        dispose_all_engines()


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description="Streamlined, self-hosted IPAM & Network Topology API",
    lifespan=lifespan,
)

app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(IntegrityError)
async def integrity_error_handler(_: Request, exc: IntegrityError) -> JSONResponse:
    msg = str(getattr(exc, "orig", exc))
    if "FOREIGN KEY" in msg.upper():
        detail = "Operation failed because a referenced or dependent record still exists."
    elif "UNIQUE" in msg.upper():
        detail = "A record with the same unique identifier already exists."
    else:
        detail = "Database constraint violation."
    return JSONResponse(status_code=409, content={"detail": detail})


API_PREFIX = "/api/v1"
for r in (
    health.router,
    auth.router,
    users.router,
    dashboard.router,
    search.router,
    sites.router,
    racks.router,
    vlans.router,
    subnets.router,
    ips.router,
    devices.router,
    drives.router,
    hardware.router,
    links.router,
    options.router,
    settings_prefs.router,
    wireless.router,
    vpns.router,
    transactions.router,
    wishlist.router,
    topology.router,
    backup.router,
):
    app.include_router(r, prefix=API_PREFIX)


static_dir = Path(settings.static_dir)
if static_dir.is_dir():
    resolved_static = static_dir.resolve()
    assets_dir = static_dir / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found")
        candidate = (static_dir / full_path).resolve()
        if full_path and candidate.is_file() and candidate.is_relative_to(resolved_static):
            headers = (
                {"Cache-Control": "public, max-age=31536000, immutable"}
                if full_path.startswith("assets/")
                else {"Cache-Control": "public, max-age=3600"}
            )
            return FileResponse(str(candidate), headers=headers)
        index_file = static_dir / "index.html"
        if index_file.is_file():
            return FileResponse(str(index_file), headers={"Cache-Control": "no-cache"})
        raise HTTPException(status_code=404, detail="Frontend build not found")
