# CoreIPAM — Agent & Session Handoff Notes

## Overview
**CoreIPAM** is a lightweight, self-hosted IPAM & Network Topology web application designed for homelabs (part of the Core suite alongside `CoreCapital`, `CoreNest`, and `CoreMenu`).

- **Repository:** `https://github.com/gunnhil25/CoreIPAM` (branch `main`, pushed & tracking `origin/main`)
- **Latest pushed commit:** `ec938a2` (`feat(frontend): add IPAM, rack elevation, topology, auth, users, and backup pages`)
- **Git author (local config):** `nicolas kim <111754839+gunnhil25@users.noreply.github.com>`
- **Container image:** `ghcr.io/gunnhil25/coreipam:latest`

---

## Tech Stack & Layout
```
CoreIPAM/
├── backend/
│   ├── alembic/versions/
│   │   ├── 0001_initial.py          # Core 9 entities + M2M tables + topology_layouts + audit_logs
│   │   ├── 0002_add_users.py        # users table for Auth & RBAC
│   │   └── 0003_add_ip_access_url.py # access_url column on ip_addresses
│   ├── app/
│   │   ├── config.py                # COREIPAM_* settings & persistent .secret_key loader
│   │   ├── database.py              # SQLAlchemy 2.0 SQLite engine (WAL + foreign_keys=ON)
│   │   ├── migrations.py            # Auto-runs `alembic upgrade head` on startup
│   │   ├── models.py                # ORM models
│   │   ├── schemas.py               # Pydantic v2 request/response schemas
│   │   ├── main.py                  # FastAPI app, /api/v1/* routers, static SPA fallback
│   │   ├── services/                # audit, auth, backup, ipam, seed, topology
│   │   └── routers/                 # auth, backup, dashboard, devices, health, ips, links,
│   │                                # racks, search, sites, subnets, topology, users, vlans, vpns, wireless
│   ├── tests/
│   │   ├── conftest.py              # anon_client + authenticated admin client (Alembic-migrated tmp DB)
│   │   └── test_api.py              # 7 passing tests covering CRUD, validation, RBAC, URLs, backups/snapshots
│   └── requirements.txt
├── frontend/
│   └── src/
│       ├── api/client.ts            # fetch wrapper with Bearer token, 401 listener, api.download()
│       ├── context/                 # AuthContext, ThemeContext (dark-first)
│       ├── components/              # Layout, GlobalSearchModal, Modal, SlideDrawer, Badge, EmptyState
│       ├── pages/                   # Dashboard, Topology (@xyflow/react + elkjs), Subnets, SubnetDetail,
│       │                            # IPAddresses, Devices, Links, VLANs, Racks, Wireless, VPNs, Sites,
│       │                            # Users (admin), Settings (password/JSON/CSV/snapshots), Login
│       └── types/index.ts
├── Dockerfile                       # Multi-stage node:22-alpine -> python:3.12-slim
├── docker-compose.yml               # ghcr.io/gunnhil25/coreipam:latest, ./data:/data, port 8080
├── .github/workflows/docker-publish.yml
└── README.md
```

---

## Local Environment & Commands (Windows PowerShell 5.1)
- Do **not** use `&&` or `||` in PowerShell 5.1; use `;` and check `$LASTEXITCODE`.
- Node/npm live at `C:\Program Files\nodejs\` (not on default PATH), and PowerShell execution policy blocks `npm.ps1` — always use `npm.cmd` and `npx.cmd`.

### Backend (uses `backend\.venv`)
```powershell
Set-Location "c:\Users\nick\SWE\CoreIPAM\backend"
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\pytest.exe -v
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8080
```

### Frontend
```powershell
$env:Path = "C:\Program Files\nodejs;$env:Path"
Set-Location "c:\Users\nick\SWE\CoreIPAM\frontend"
npm.cmd install
npx.cmd tsc --noEmit
npm.cmd run build
npm.cmd run dev
```

---

## What Is Done
1. **Core IPAM & Topology (Full Stack):**
   - Sites, Racks (with interactive U-slot elevation & overlap validation), VLANs (1–4094 unique per site), Subnets (CIDR overlap rejection, utilization %, `next_available_ip`, `/24`-paginated color-coded IP Grid with click-to-allocate), IP Addresses (`ip_int` numeric sorting), Devices (hypervisor parent-child nesting), Links (M2M tagged VLANs), Wireless SSIDs (M2M APs), and VPNs (peers as public keys/notes only).
   - Auto-generated `@xyflow/react` + `elkjs` topology with **Physical (L1/L2)** vs **Logical (VLAN grouping + VM nesting)** views, filters (Site/VLAN/Role), persisted drag-and-drop coordinates in `topology_layouts`, Auto-Layout reset, PNG/SVG export, and node inspector drawer.
   - Global Search (`Ctrl+K` / `Cmd+K`), dark/light mode toggle, AuditLog feed on Dashboard, and one-click sample homelab seed.
2. **Auth & RBAC:**
   - `scrypt` password hashing (stdlib), `HS256` JWT Bearer tokens (`PyJWT`), first-run admin setup (`/api/v1/auth/setup`), login, `/me`, change-password, and admin-only Users management UI (`admin`, `editor`, `viewer`) with last-active-admin protection.
   - Route access: `/api/v1/health` public; `GET` endpoints require any authenticated user; mutations require `editor` or `admin`; backup import, server snapshots, sample seed, and `/users` require `admin`.
3. **WebGUI Access Links (Netipam-style):**
   - `access_url` column on `ip_addresses` (migration `0003`) + `management_url` on `devices`.
   - `normalize_web_url()` auto-prepends `http://` for bare `host:port/path` inputs and rejects unsafe schemes (`javascript:`, `data:`, etc.).
   - Clickable external-link pills on **IP Addresses** and **Devices** tables (both now have Edit modals), corner indicator dot + **Open WebGUI** button in **Subnet IP Grid**, and external link icons in **Topology** inspector drawer.
4. **Backup Export/Import & Snapshots (CoreNest/CoreCapital conventions):**
   - Versioned `coreipam-v1` JSON export (`Content-Disposition: attachment`) and two-pass import (preserves circular `primary_ip_id` and M2M links).
   - CSV exports (`GET /api/v1/backup/export/csv?entity=ips|devices|subnets`) available to any signed-in user.
   - Admin-only server-side snapshots stored in `<db_dir>/backups/` with regex filename validation & path-traversal checks (list, create, download, restore, delete) exposed in **Settings**.
5. **Packaging & CI/CD:**
   - Multi-stage `Dockerfile`, `docker-compose.yml`, and `.github/workflows/docker-publish.yml` (runs `pytest`, `npm run build`, and publishes to GHCR on push to `main`/tags).
6. **Git History:**
   - All work committed in 7 logical commits (`406e9d2`..`ec938a2`) and pushed to `origin main`.

---

## Key Architectural Invariants & Gotchas
- **SQLite Pragmas:** `PRAGMA foreign_keys=ON` and `PRAGMA journal_mode=WAL` are attached on every SQLAlchemy connection in `app/database.py`.
- **Single Worker:** Run Uvicorn with `--workers 1` in Docker to avoid startup migration races and SQLite write-lock contention.
- **Circular FK (`Device.primary_ip_id` ↔ `IPAddress.device_id`):** Marked with `use_alter=True`; backup restore clears `primary_ip_id` on delete and restores it in a second pass after inserting IPs.
- **Alembic in Tests:** `conftest.py` does **not** call `Base.metadata.create_all()`; FastAPI's lifespan calls `run_migrations()`, so Alembic is the single source of truth for tests and runtime.
- **JWT Secret Persistence:** If `COREIPAM_SECRET_KEY` is unset, `config.get_secret_key()` generates and persists a 64-char hex secret at `<db_dir>/.secret_key`.
- **Env Vars:** `COREIPAM_DB_PATH`, `COREIPAM_STATIC_DIR`, `COREIPAM_AUTH_ENABLED` (default `true`), `COREIPAM_SECRET_KEY`, `COREIPAM_TOKEN_EXPIRE_MINUTES` (default `10080`).

---

## Current Verification Status
- `alembic upgrade head`: at `0003_add_ip_access_url`
- `pytest -v`: **7/7 passed** (`2.35s`)
- `npx.cmd tsc --noEmit` & `npm.cmd run build`: **0 errors**

---

## Suggested Next Steps
- Add **Edit modals** to the remaining CRUD pages (`Sites`, `Racks`, `VLANs`, `Subnets`, `Links`, `Wireless`, `VPNs`) and a peer editor UI for VPNs (currently `IP Addresses`, `Devices`, `Subnet Grid`, and `Users` have edit modals).
- Add optional **Cloud Backup Push** (Dropbox / Google Drive / WebDAV) matching `CoreNest` / `CoreCapital`.
- Check the first **GitHub Actions** run on `gunnhil25/CoreIPAM` to confirm the GHCR image builds and publishes cleanly.
- Optional future features: dual-stack IPv6 support, scheduled automatic server snapshots, or ICMP/ARP discovery import.
