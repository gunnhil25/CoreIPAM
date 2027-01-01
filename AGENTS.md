# CoreIPAM — Agent & Session Handoff Notes

## Overview
**CoreIPAM** is a lightweight, self-hosted IPAM & Network Topology web application designed for homelabs (part of the Core suite alongside `CoreCapital`, `CoreNest`, and `CoreMenu`).

- **Repository:** `https://github.com/gunnhil25/CoreIPAM` (branch `main`, pushed & tracking `origin/main`)
- **Latest pushed commit:** updated on next push (see `git log -n 5 --oneline`)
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
│   │   ├── services/                # audit, auth, backup, ht_importer, ipam, seed, smart_parser, topology
│   │   └── routers/                 # auth, backup, dashboard, devices, drives, hardware, health, ips, links,
│   │                                # options, racks, search, settings_prefs, sites, subnets, topology,
│   │                                # transactions, users, vlans, vpns, wireless, wishlist
│   ├── tests/
│   │   ├── conftest.py              # anon_client + authenticated admin client (Alembic-migrated tmp DB)
│   │   └── test_api.py              # 7 passing tests covering CRUD, validation, RBAC, URLs, backups/snapshots
│   └── requirements.txt
├── frontend/
│   └── src/
│       ├── api/client.ts            # fetch wrapper with Bearer token, 401 listener, api.download()
│       ├── context/                 # AuthContext, HardwareSettingsContext, ThemeContext (light/dark/system), ToastContext
│       ├── components/              # Layout, GlobalSearchModal, HardwareTrackerImportModal, Modal, SlideDrawer, Badge, EmptyState
│       ├── pages/                   # Dashboard, Topology (@xyflow/react + elkjs), Subnets, SubnetDetail,
│       │                            # IPAddresses, Devices, ActiveHardware, StorageDrives, PurchaseHistory, Wishlist,
│       │                            # Links, VLANs, Racks, Wireless, VPNs, Sites, Users (My Account password + admin directory),
│       │                            # Settings (sectioned: general/categories/fields/backups/imports), Login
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
2. **Auth, 2-Role RBAC (`admin` / `user`) & Isolated Per-User Workspaces:**
   - `scrypt` password hashing (stdlib), `HS256` JWT Bearer tokens (`PyJWT`) with `session_version` immediate revocation on suspend/demote/password reset.
   - Only 2 roles: `admin` and `user` (legacy `editor`/`viewer` migrate automatically to `user` in Alembic `0014_two_roles_and_workspaces`).
   - Primary admin uses `coreipam.db`; every other user gets an isolated SQLite DB at `<db_dir>/workspaces/user_<id>.db` and isolated snapshots under `<db_dir>/backups/user_<id>/`.
   - Admins have full user management powers (create, delete + workspace cleanup, suspend/reactivate, upgrade/downgrade role, reset password, export/reset user workspace, optional self-registration toggle on Login page) plus an **Admin Workspace Switcher** (`X-Workspace-User-Id`).
   - All authenticated users can edit their own profile (`PUT /api/v1/auth/me`), change their own password, import/export/seed/snapshot/reset **only** their own workspace.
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
- `alembic upgrade head`: at `0013_hardware_tracker_merge`
- `pytest -v`: **25/25 passed** (16 core IPAM/topology/auth + 9 hardware/SMART/ledger/wishlist/importer tests)
- `npx.cmd tsc --noEmit` & `npm.cmd run build`: **0 errors** (all new routes lazy-loaded and code-split)

---

## Recent Session Completed (2026-12-31)
- **Full `hardware-tracker` Merge into CoreIPAM (14 atomic commits):**
  - Alembic migration `0013_hardware_tracker_merge.py` extending `devices` (`status`, `hardware_type`, `os`, `location`, `hardware_tracked`, `hardware_sort_order`) and `option_items` (`sort_order` + 10 seeded categories), and adding `device_components`, `transactions`, `transaction_subitems`, `storage_drives`, `smart_snapshots`, `wishlist_items`, `custom_field_defs`, and `app_settings`.
  - Ported `smartctl -a -j` (NVMe + ATA), `smartctl -a` text, and multi-drive `CrystalDiskInfo` parser into `app/services/smart_parser.py`.
  - Added routers: `hardware.py`, `drives.py`, `transactions.py`, `wishlist.py`, and `settings_prefs.py`; extended `devices.py`, `options.py`, `dashboard.py`, `search.py`, `backup.py`, `seed.py`, and `services/backup.py` (including `drives` and `transactions` CSV exports).
  - Built non-destructive 2-step Hardware Tracker importer (`app/services/ht_importer.py` + `POST /api/v1/backup/hardware-tracker/{preview,commit}`) that takes an automatic pre-import snapshot, auto-matches existing CoreIPAM devices (IP → name/hostname → role/token), supports model backfill, and lets admins link unassigned `"Owned"` purchases (e.g., `Ubiquiti U7 Lite → WAP01`) while remapping all UUID FKs atomically.
  - Added grouped collapsible sidebar (`Overview`, `Network & IPAM`, `Hardware & DCIM`, `Ledger & Planning`, `System`), `HardwareSettingsContext`, `ActiveHardwarePage`, `StorageDrivesPage`, `PurchaseHistoryPage`, `WishlistPage`, `HardwareTrackerImportModal`, Dashboard Hardware/Storage/SMART/Spend/Wishlist widgets, and Settings preferences/category/template managers.

---

## Recent Session Completed (2026-12-26)
- **Topology Enhancements:** Undo/Redo stack + `Ctrl+Z`/`Ctrl+Y`, Snap-to-Grid (`20px`) & Obsidian-style Snap-to-Objects alignment guides, aligned background grid dots with snap coordinates, custom layout preset, live color preview, lazy `elkjs` & `html-to-image` loading, `React.memo` nodes, dynamic role filter, Tagged VLAN editing in inspector, and theme-aware PNG/SVG exports.
- **UI/UX, Theme & Navigation:** Animated hamburger collapsible sidebar (`Ctrl+B` / `Cmd+B`), WCAG contrast text color helper (`utils/color.ts`) for bright VLAN badges/headers, Tailwind v4 `@custom-variant dark` fix, flash-free light/dark boot script, GPU-only micro-interactions (`transform`/`opacity`), `ToastContext`, `ConfirmModal`, safe external URL helper (`utils/url.ts`), full keyboard nav in `Ctrl+K` global search, RBAC guards across all 13 pages, and route-level code splitting.
- **Backend & Proxmox LXC Efficiency:** SQLite WAL/LXC tuning (`pool_size=2`, `busy_timeout=5000`, `synchronous=NORMAL`, `temp_store=MEMORY`, `cache_size=-8000`), `GZipMiddleware` + immutable asset caching, `scrypt` concurrency semaphore (`Semaphore(2)`), N+1 query fixes across `/sites`, `/devices`, `/dashboard`, `/topology/layout`, `.meta` sidecars for snapshots, `audit_logs` retention pruning (2,000 rows), relational/domain invariant fixes (`IntegrityError` -> `409`, cycle checks, cross-site validation, DHCP pool skipping in `next_available_ip`, rack shrink check, link self-loop block, primary IP auto-clear), non-root `Dockerfile`, slim `backend/requirements-prod.txt`, 60s healthcheck, `--no-access-log`.

---

## Saved Next Steps (Resume Here)
Prioritized roadmap for a Proxmox LXC homelab admin (pick which to implement next):
1. **Proxmox VE API Read-Only Sync:** One-click pull using a read-only `PVEAuditor` token to discover nodes, QEMU VMs, and LXC containers (VMID, status, parent node, MACs, IPs) — zero background polling daemon.
2. **1-Click Local DNS & Static DHCP Config Export:** `/api/v1/export/{hosts,dnsmasq,unbound,pihole}` generated from existing IPs, hostnames, MACs, and gateways.
3. **Scoped API Tokens + Atomic `POST /api/v1/subnets/{id}/allocate-next`:** For Terraform/OpenTofu, Ansible, or Proxmox hookscripts.
4. **Native Bare-Metal Proxmox LXC Installer:** `deploy/proxmox-lxc/install.sh` + `coreipam.service` (`MemoryMax=128M`, ~35–45 MB idle RAM without Docker-in-LXC overhead).
5. **On-Demand Subnet Liveness Sweep:** Manual ping/ARP/TCP check on `/subnets/:id` recording `last_seen_at` to spot zombie static IPs.
6. **Trusted Reverse-Proxy SSO Header (`Remote-User`) + Audit `actor` Column:** Seamless Authelia/Authentik/Tailscale login with per-user audit attribution.
7. **Cleanup / Refactors:** Merge `DeviceRoleOption` into `OptionItem` (`category="device_role"`), offer native SQLite `.db` backup snapshot download (preserving `users`), lazy-load collapsed grids on `/grids` with `IntersectionObserver`, add paginated `GET /api/v1/audit-logs` drawer in Settings, retire unused `IPAddress.ip_int`, and clean up unused `TopologyView.annotations` JSON field.
