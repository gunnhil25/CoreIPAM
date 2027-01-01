# CoreIPAM

A sleek, lightweight, self-hosted **IPAM & Network Topology** web application built for homelabs. Single container, zero external databases.

## Features
- **FastAPI + SQLAlchemy 2.0 + Alembic + SQLite (WAL mode)** stored in `/data/coreipam.db`.
- **Built-in Auth, 2-Role Model (`admin` / `user`) & Isolated Per-User Workspaces** with first-run admin setup, JWT Bearer tokens (`session_version` revocation), optional self-registration toggle, self-service profile/password management, per-user snapshots/reset, and an admin **Users** console with workspace switching.
- **React 19 + TypeScript + Vite + Tailwind CSS** sidebar-first UI (no top horizontal bar) with collapsible rail, top search (`Ctrl+K`), and 3-way **Light / Dark / System** theme toggle.
- **Interactive Color-Coded Subnet IP Grid** with quick-allocate modal and `/24` pagination for larger subnets.
- **Interactive Rack Elevation View** scaled by device U-height with U-slot overlap validation.
- **Auto-Generated Topology (`@xyflow/react` + `elkjs`)** with Physical (L1/L2) vs. Logical (VLAN/Hypervisor-to-VM) views, saved drag-and-drop layouts, and PNG/SVG export.
- **Global Search (`Ctrl+K` / `Cmd+K`)** across IPs, MACs, hostnames, devices, components, storage drives, purchases, wishlist items, VLANs, subnets, sites, SSIDs, and VPNs.
- **Active Hardware Specs (`/hardware`)** linked directly to physical CoreIPAM devices (CPU, RAM, NIC, PSU, GPU components with inline quick-add, reordering, copy-specs, and linked purchase costs).
- **Storage Drives & SMART Inspector (`/storage`)** with `smartctl -a -j` (NVMe & ATA), `smartctl -a` text, and multi-drive `CrystalDiskInfo` report parsing, health/temp/POH tracking, and metadata auto-fill.
- **Purchase & Sold Ledger (`/purchases`)** with sortable history, bundle subitems, spare tracking, drag-to-reorder, 1-click drive creation, and direct device/component links.
- **Upgrade Wishlist (`/wishlist`)** with role/priority filters, budget KPIs, and 1-click **Mark Purchased** conversion into Purchase History.
- **JSON Backup & Restore**, CSV exports (`ips`, `devices`, `subnets`, `drives`, `transactions`), **Hardware Tracker Import Wizard** (non-destructive 2-step reconciliation that merges existing devices by IP/name/role and links unassigned purchases), and a one-click **Load Sample Homelab Data** button (admin only).

## One-Command Docker Deployment
```bash
git clone https://github.com/gunnhil25/CoreIPAM.git
cd CoreIPAM
docker compose pull && docker compose up -d
```
Then open `http://localhost:8080` (API docs at `http://localhost:8080/docs`).

## Authentication & Roles
- On first startup, CoreIPAM prompts you to create the initial **admin** account.
- **Roles:**
  - `admin` — Full access, user management, JSON backup/restore, and sample seed.
  - `editor` — Read/write access to IPAM inventory, racks, links, wireless, VPNs, and topology layouts.
  - `viewer` — Read-only access.
- **Environment Variables:**
  - `COREIPAM_DB_PATH` (default `/data/coreipam.db`)
  - `COREIPAM_SECRET_KEY` (optional; if unset, auto-generated and persisted at `<db_dir>/.secret_key`)
  - `COREIPAM_AUTH_ENABLED` (default `true`; set `false` only behind trusted SSO/reverse-proxy auth)
  - `COREIPAM_TOKEN_EXPIRE_MINUTES` (default `10080` / 7 days)

## Local Development
### Backend
```bash
cd backend
python -m venv .venv
.venv\Scripts\activate  # or source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8080
```

### Frontend
```bash
cd frontend
npm install
npm run dev
```

### Tests
```bash
cd backend
pytest -v
```
