# CoreIPAM

A sleek, lightweight, self-hosted **IPAM & Network Topology** web application built for homelabs. Single container, zero external databases.

## Features
- **FastAPI + SQLAlchemy 2.0 + Alembic + SQLite (WAL mode)** stored in `/data/coreipam.db`.
- **Built-in Auth & RBAC (`admin`, `editor`, `viewer`)** with first-run admin account setup, JWT Bearer tokens, `scrypt` password hashing, and an admin **Users** management UI.
- **React 19 + TypeScript + Vite + Tailwind CSS** dark-mode-first UI with light mode toggle.
- **Interactive Color-Coded Subnet IP Grid** with quick-allocate modal and `/24` pagination for larger subnets.
- **Interactive Rack Elevation View** scaled by device U-height with U-slot overlap validation.
- **Auto-Generated Topology (`@xyflow/react` + `elkjs`)** with Physical (L1/L2) vs. Logical (VLAN/Hypervisor-to-VM) views, saved drag-and-drop layouts, and PNG/SVG export.
- **Global Search (`Ctrl+K` / `Cmd+K`)** across IPs, MACs, hostnames, devices, VLANs, subnets, sites, SSIDs, and VPNs.
- **JSON Backup & Restore** plus a one-click **Load Sample Homelab Data** button (admin only).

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
