from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.migrations import run_migrations
from app.routers import (
    auth,
    backup,
    dashboard,
    devices,
    health,
    ips,
    links,
    options,
    racks,
    search,
    sites,
    subnets,
    topology,
    users,
    vlans,
    vpns,
    wireless,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    run_migrations()
    yield


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description="Streamlined, self-hosted IPAM & Network Topology API",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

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
    links.router,
    options.router,
    wireless.router,
    vpns.router,
    topology.router,
    backup.router,
):
    app.include_router(r, prefix=API_PREFIX)


static_dir = Path(settings.static_dir)
if static_dir.is_dir():
    assets_dir = static_dir / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found")
        candidate = (static_dir / full_path).resolve()
        if candidate.is_file() and str(candidate).startswith(str(static_dir.resolve())):
            return FileResponse(str(candidate))
        index_file = static_dir / "index.html"
        if index_file.is_file():
            return FileResponse(str(index_file))
        raise HTTPException(status_code=404, detail="Frontend build not found")
