from __future__ import annotations


def test_health_and_dashboard(client):
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"

    d = client.get("/api/v1/dashboard")
    assert d.status_code == 200
    assert d.json()["total_sites"] == 0


def test_cidr_overlap_and_ip_validation(client):
    s1 = client.post("/api/v1/sites", json={"name": "Site A"}).json()
    s2 = client.post("/api/v1/sites", json={"name": "Site B"}).json()

    sub1 = client.post("/api/v1/subnets", json={
        "cidr": "10.0.0.0/24",
        "site_id": s1["id"],
        "gateway_ip": "10.0.0.1",
        "dhcp_start": "10.0.0.100",
        "dhcp_end": "10.0.0.200",
    })
    assert sub1.status_code == 201
    sub1_id = sub1.json()["id"]
    assert sub1.json()["total_usable"] == 254
    assert sub1.json()["next_available_ip"] == "10.0.0.2"

    # Overlapping CIDR in same site rejected
    overlap = client.post("/api/v1/subnets", json={"cidr": "10.0.0.128/25", "site_id": s1["id"]})
    assert overlap.status_code == 409

    # Same CIDR in different site allowed
    other_site_sub = client.post("/api/v1/subnets", json={"cidr": "10.0.0.0/24", "site_id": s2["id"]})
    assert other_site_sub.status_code == 201

    # IP outside subnet rejected
    bad_ip = client.post("/api/v1/ips", json={"ip_address": "10.0.1.5", "subnet_id": sub1_id})
    assert bad_ip.status_code == 400

    # Valid IP accepted and updates next_available_ip
    good_ip = client.post("/api/v1/ips", json={
        "ip_address": "10.0.0.2",
        "subnet_id": sub1_id,
        "status": "static",
        "hostname": "gw2.lan",
    })
    assert good_ip.status_code == 201

    grid = client.get(f"/api/v1/subnets/{sub1_id}/grid?page=0")
    assert grid.status_code == 200
    body = grid.json()
    assert len(body["slots"]) == 256
    assert body["subnet"]["next_available_ip"] == "10.0.0.3"
    assert body["slots"][0]["status"] == "network"
    assert body["slots"][1]["status"] == "gateway"
    assert body["slots"][2]["status"] == "static"
    assert body["slots"][100]["status"] == "dhcp_pool"
    assert body["slots"][255]["status"] == "broadcast"


def test_rack_u_overlap_validation(client):
    site = client.post("/api/v1/sites", json={"name": "Lab"}).json()
    rack = client.post("/api/v1/racks", json={"name": "R1", "site_id": site["id"], "total_u_height": 12}).json()

    d1 = client.post("/api/v1/devices", json={
        "name": "tiny-pc-1",
        "role": "server",
        "site_id": site["id"],
        "rack_id": rack["id"],
        "rack_u_position": 5,
        "rack_u_height": 1,
    })
    assert d1.status_code == 201

    # Sharing the same 1U rack shelf (e.g. 2x Lenovo Tiny PCs on U5) is allowed
    d2 = client.post("/api/v1/devices", json={
        "name": "tiny-pc-2",
        "role": "server",
        "site_id": site["id"],
        "rack_id": rack["id"],
        "rack_u_position": 5,
        "rack_u_height": 1,
    })
    assert d2.status_code == 201

    # Out of range still rejected
    d3 = client.post("/api/v1/devices", json={
        "name": "srv-3",
        "role": "server",
        "site_id": site["id"],
        "rack_id": rack["id"],
        "rack_u_position": 12,
        "rack_u_height": 2,
    })
    assert d3.status_code == 400

    elev = client.get(f"/api/v1/racks/{rack['id']}/elevation")
    assert elev.status_code == 200
    assert len(elev.json()["devices"]) == 2
    assert elev.json()["rack"]["used_u"] == 1


def test_seed_topology_search_and_backup_roundtrip(client):
    seed = client.post("/api/v1/seed/homelab")
    assert seed.status_code == 200
    assert seed.json()["seeded"]["sites"] == 2

    # Topology physical & logical
    phys = client.get("/api/v1/topology?mode=physical")
    assert phys.status_code == 200
    assert len(phys.json()["nodes"]) > 0
    scope = phys.json()["scope_key"]

    save = client.put("/api/v1/topology/layout", json={
        "mode": "physical",
        "scope_key": scope,
        "positions": [{"node_id": phys.json()["nodes"][0]["id"], "x": 123.5, "y": 456.5}],
    })
    assert save.status_code == 200
    assert save.json()["saved"] == 1

    phys2 = client.get("/api/v1/topology?mode=physical")
    assert phys2.json()["has_saved_layout"] is True

    reset = client.delete(f"/api/v1/topology/layout?mode=physical&scope_key={scope}")
    assert reset.status_code == 200

    logi = client.get("/api/v1/topology?mode=logical")
    assert logi.status_code == 200
    assert any(n["type"] == "groupNode" for n in logi.json()["nodes"])

    # Search
    srch = client.get("/api/v1/search?q=10.10.30")
    assert srch.status_code == 200
    assert len(srch.json()["results"]) >= 1

    # Export & import round-trip
    exported = client.get("/api/v1/backup/export")
    assert exported.status_code == 200
    assert "attachment;" in exported.headers.get("content-disposition", "")
    payload = exported.json()
    assert payload["schema_version"] == "coreipam-v1"
    assert len(payload["data"]["devices"]) == 11

    imported = client.post("/api/v1/backup/import", json=payload)
    assert imported.status_code == 200
    assert imported.json()["restored"]["devices"] == 11

    # Verify primary_ip_id preserved
    devices = client.get("/api/v1/devices").json()
    udm = next(d for d in devices if d["name"] == "udm-pro")
    assert udm["primary_ip_address"] == "10.10.10.1"


def test_auth_setup_login_and_rbac(anon_client):
    # Unauthenticated access to protected endpoints rejected
    assert anon_client.get("/api/v1/dashboard").status_code == 401
    assert anon_client.get("/api/v1/auth/status").json() == {
        "auth_enabled": True,
        "needs_setup": True,
        "allow_registration": False,
    }

    # First-run setup creates admin
    setup = anon_client.post(
        "/api/v1/auth/setup",
        json={"username": "rootadmin", "password": "StrongPassword1!", "full_name": "Root Admin"},
    )
    assert setup.status_code == 201
    admin_token = setup.json()["access_token"]
    assert anon_client.get("/api/v1/auth/status").json() == {
        "auth_enabled": True,
        "needs_setup": False,
        "allow_registration": False,
    }

    # Second setup attempt rejected
    setup2 = anon_client.post("/api/v1/auth/setup", json={"username": "hacker", "password": "StrongPassword1!"})
    assert setup2.status_code == 403

    # Self-registration disabled by default
    assert anon_client.post("/api/v1/auth/register", json={"username": "selfreg", "password": "SelfPassword1!"}).status_code == 403

    # Wrong password rejected
    assert anon_client.post("/api/v1/auth/login", json={"username": "rootadmin", "password": "wrong"}).status_code == 401

    # Valid login & /me
    login = anon_client.post("/api/v1/auth/login", json={"username": "rootadmin", "password": "StrongPassword1!"})
    assert login.status_code == 200
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    assert anon_client.get("/api/v1/auth/me", headers=admin_headers).json()["username"] == "rootadmin"

    # Self-service profile update
    prof = anon_client.put(
        "/api/v1/auth/me",
        json={"full_name": "Root Super Admin", "email": "root@home.lan"},
        headers=admin_headers,
    )
    assert prof.status_code == 200
    assert prof.json()["full_name"] == "Root Super Admin"
    assert prof.json()["email"] == "root@home.lan"

    # Change password rotates session_version and returns fresh token
    cp = anon_client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "StrongPassword1!", "new_password": "NewPassword456!"},
        headers=admin_headers,
    )
    assert cp.status_code == 200
    old_admin_headers = admin_headers
    assert anon_client.get("/api/v1/auth/me", headers=old_admin_headers).status_code == 401
    admin_token = cp.json()["access_token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    assert anon_client.get("/api/v1/auth/me", headers=admin_headers).status_code == 200
    assert anon_client.post("/api/v1/auth/login", json={"username": "rootadmin", "password": "NewPassword456!"}).status_code == 200

    # Admin creates isolated standard user
    user1 = anon_client.post(
        "/api/v1/users",
        json={"username": "alice", "password": "AlicePassword1!", "role": "user"},
        headers=admin_headers,
    )
    assert user1.status_code == 201
    alice_id = user1.json()["id"]
    assert user1.json()["role"] == "user"
    assert user1.json()["workspace_key"] == f"user_{alice_id}"

    a_token = anon_client.post("/api/v1/auth/login", json={"username": "alice", "password": "AlicePassword1!"}).json()["access_token"]
    a_headers = {"Authorization": f"Bearer {a_token}"}

    # Standard user has full write access inside their own workspace, but cannot manage users
    assert anon_client.post("/api/v1/sites", json={"name": "Home Lab"}, headers=admin_headers).status_code == 201
    # Exact same site name allowed in Alice's isolated workspace!
    assert anon_client.post("/api/v1/sites", json={"name": "Home Lab"}, headers=a_headers).status_code == 201
    assert anon_client.post("/api/v1/sites", json={"name": "Alice Garage"}, headers=a_headers).status_code == 201
    assert anon_client.get("/api/v1/users", headers=a_headers).status_code == 403

    # Verify strict data isolation
    admin_sites = [s["name"] for s in anon_client.get("/api/v1/sites", headers=admin_headers).json()]
    alice_sites = [s["name"] for s in anon_client.get("/api/v1/sites", headers=a_headers).json()]
    assert admin_sites == ["Home Lab"]
    assert sorted(alice_sites) == ["Alice Garage", "Home Lab"]

    # Non-admin cannot impersonate another workspace
    assert anon_client.get("/api/v1/sites", headers={**a_headers, "X-Workspace-User-Id": str(setup.json()["user"]["id"])}).status_code == 403

    # Admin Workspace Switcher can inspect & mutate Alice's workspace
    ws_headers = {**admin_headers, "X-Workspace-User-Id": str(alice_id)}
    ws_sites = [s["name"] for s in anon_client.get("/api/v1/sites", headers=ws_headers).json()]
    assert sorted(ws_sites) == ["Alice Garage", "Home Lab"]
    assert anon_client.post("/api/v1/sites", json={"name": "Admin Added"}, headers=ws_headers).status_code == 201
    assert anon_client.get("/api/v1/dashboard", headers=admin_headers).json()["total_sites"] == 1
    assert anon_client.get("/api/v1/dashboard", headers=a_headers).json()["total_sites"] == 3

    # Per-user snapshots & export isolation
    alice_snap = anon_client.post("/api/v1/backup/snapshots", headers=a_headers)
    assert alice_snap.status_code == 200
    assert len(anon_client.get("/api/v1/backup/snapshots", headers=admin_headers).json()) == 0
    assert len(anon_client.get("/api/v1/backup/snapshots", headers=a_headers).json()) == 1

    admin_export_alice = anon_client.get(f"/api/v1/users/{alice_id}/export", headers=admin_headers)
    assert admin_export_alice.status_code == 200
    assert len(admin_export_alice.json()["data"]["sites"]) == 3

    # Admin resets Alice's workspace to clean; admin's stays intact
    rst = anon_client.post(f"/api/v1/users/{alice_id}/reset-workspace", json={"mode": "clean"}, headers=admin_headers)
    assert rst.status_code == 200
    assert anon_client.get("/api/v1/dashboard", headers=a_headers).json()["total_sites"] == 0
    assert anon_client.get("/api/v1/dashboard", headers=admin_headers).json()["total_sites"] == 1

    # Suspend user -> existing JWT immediately returns 401 and login returns 403
    assert anon_client.put(f"/api/v1/users/{alice_id}", json={"is_active": False}, headers=admin_headers).status_code == 200
    assert anon_client.get("/api/v1/auth/me", headers=a_headers).status_code == 401
    assert anon_client.post("/api/v1/auth/login", json={"username": "alice", "password": "AlicePassword1!"}).status_code == 403

    # Reactivate, upgrade to admin, downgrade back to user, reset password (revokes JWT)
    assert anon_client.put(f"/api/v1/users/{alice_id}", json={"is_active": True}, headers=admin_headers).status_code == 200
    a_token2 = anon_client.post("/api/v1/auth/login", json={"username": "alice", "password": "AlicePassword1!"}).json()["access_token"]
    a_headers2 = {"Authorization": f"Bearer {a_token2}"}
    assert anon_client.put(f"/api/v1/users/{alice_id}", json={"role": "admin"}, headers=admin_headers).status_code == 200
    assert anon_client.get("/api/v1/auth/me", headers=a_headers2).status_code == 401
    assert anon_client.put(f"/api/v1/users/{alice_id}", json={"role": "user"}, headers=admin_headers).status_code == 200
    a_token3 = anon_client.post("/api/v1/auth/login", json={"username": "alice", "password": "AlicePassword1!"}).json()["access_token"]
    a_headers3 = {"Authorization": f"Bearer {a_token3}"}
    assert anon_client.post(f"/api/v1/users/{alice_id}/reset-password", json={"new_password": "ResetPassword9!"}, headers=admin_headers).status_code == 200
    assert anon_client.get("/api/v1/auth/me", headers=a_headers3).status_code == 401
    assert anon_client.post("/api/v1/auth/login", json={"username": "alice", "password": "ResetPassword9!"}).status_code == 200

    # Last active admin protection (cannot demote/deactivate/delete self)
    admin_id = setup.json()["user"]["id"]
    assert anon_client.put(f"/api/v1/users/{admin_id}", json={"role": "user"}, headers=admin_headers).status_code == 400
    assert anon_client.put(f"/api/v1/users/{admin_id}", json={"is_active": False}, headers=admin_headers).status_code == 400
    assert anon_client.delete(f"/api/v1/users/{admin_id}", headers=admin_headers).status_code == 400

    # Enable self-registration toggle -> new user can register
    assert anon_client.put("/api/v1/users/settings", json={"allow_registration": True}, headers=admin_headers).json()["allow_registration"] is True
    reg = anon_client.post("/api/v1/auth/register", json={"username": "bob", "password": "BobPassword1!", "seed_mode": "demo"})
    assert reg.status_code == 201
    assert reg.json()["user"]["role"] == "user"
    b_headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    assert anon_client.get("/api/v1/dashboard", headers=b_headers).json()["total_sites"] == 2
    assert anon_client.get("/api/v1/dashboard", headers=admin_headers).json()["total_sites"] == 1

    # Admin deletes Alice and verifies workspace DB file cleanup
    from pathlib import Path
    from app.config import settings
    alice_db = Path(settings.db_path).resolve().parent / "workspaces" / f"user_{alice_id}.db"
    alice_backups = Path(settings.db_path).resolve().parent / "backups" / f"user_{alice_id}"
    assert alice_db.exists()
    assert anon_client.delete(f"/api/v1/users/{alice_id}", headers=admin_headers).status_code == 204
    assert not alice_db.exists()
    assert not alice_backups.exists()


def test_access_url_normalization_and_roundtrip(client):
    site = client.post("/api/v1/sites", json={"name": "URL Lab"}).json()
    sub = client.post("/api/v1/subnets", json={"cidr": "10.20.0.0/24", "site_id": site["id"]}).json()

    # Unsafe scheme rejected
    bad = client.post(
        "/api/v1/ips",
        json={"ip_address": "10.20.0.10", "subnet_id": sub["id"], "access_url": "javascript:alert(1)"},
    )
    assert bad.status_code == 400

    # Bare host:port auto-prefixed with http://
    good = client.post(
        "/api/v1/ips",
        json={"ip_address": "10.20.0.10", "subnet_id": sub["id"], "access_url": "10.20.0.10:8080/admin"},
    )
    assert good.status_code == 201
    assert good.json()["access_url"] == "http://10.20.0.10:8080/admin"

    # Present in subnet grid
    grid = client.get(f"/api/v1/subnets/{sub['id']}/grid?page=0").json()
    assert grid["slots"][10]["access_url"] == "http://10.20.0.10:8080/admin"

    # Preserved across backup export/import
    exported = client.get("/api/v1/backup/export").json()
    assert client.post("/api/v1/backup/import", json=exported).status_code == 200
    ips = client.get("/api/v1/ips").json()
    assert ips[0]["access_url"] == "http://10.20.0.10:8080/admin"


def test_csv_exports_and_server_snapshots(client):
    assert client.post("/api/v1/seed/homelab").status_code == 200

    # CSV exports
    for entity in ("ips", "devices", "subnets"):
        resp = client.get(f"/api/v1/backup/export/csv?entity={entity}")
        assert resp.status_code == 200
        assert "text/csv" in resp.headers.get("content-type", "")
        assert "attachment;" in resp.headers.get("content-disposition", "")
        assert len(resp.text.splitlines()) >= 2

    # Snapshot create / list / download / restore / delete
    snap = client.post("/api/v1/backup/snapshots")
    assert snap.status_code == 200
    fname = snap.json()["filename"]
    assert snap.json()["device_count"] == 11

    listed = client.get("/api/v1/backup/snapshots")
    assert listed.status_code == 200
    assert any(s["filename"] == fname for s in listed.json())

    dl = client.get(f"/api/v1/backup/snapshots/{fname}")
    assert dl.status_code == 200
    assert dl.json()["schema_version"] == "coreipam-v1"

    restored = client.post(f"/api/v1/backup/snapshots/{fname}/restore")
    assert restored.status_code == 200
    assert restored.json()["restored"]["devices"] == 11

    # Path traversal rejected
    assert client.get("/api/v1/backup/snapshots/..%2Fsecret.json").status_code in (400, 404)
    assert client.delete("/api/v1/backup/snapshots/bad..file.txt").status_code == 400

    deleted = client.delete(f"/api/v1/backup/snapshots/{fname}")
    assert deleted.status_code == 200


def test_ipv6_dual_stack_ipam(client):
    site = client.post("/api/v1/sites", json={"name": "DualStack Lab"}).json()

    # Create IPv4 and IPv6 subnets in the same site
    v4_sub = client.post("/api/v1/subnets", json={
        "cidr": "10.50.0.0/24",
        "site_id": site["id"],
        "gateway_ip": "10.50.0.1",
    })
    assert v4_sub.status_code == 201
    assert v4_sub.json()["ip_version"] == 4
    assert v4_sub.json()["supports_grid"] is True

    v6_sub = client.post("/api/v1/subnets", json={
        "cidr": "2001:0db8:10::/64",
        "site_id": site["id"],
        "gateway_ip": "2001:db8:10::1",
        "dhcp_start": "2001:db8:10::100",
        "dhcp_end": "2001:db8:10::200",
    })
    assert v6_sub.status_code == 201
    v6_data = v6_sub.json()
    assert v6_data["cidr"] == "2001:db8:10::/64"
    assert v6_data["ip_version"] == 6
    assert v6_data["supports_grid"] is False
    assert v6_data["total_usable_display"] == "2^64"
    assert v6_data["next_available_ip"] == "2001:db8:10::2"

    # Overlapping IPv6 prefix rejected
    overlap_v6 = client.post("/api/v1/subnets", json={"cidr": "2001:db8:10::/80", "site_id": site["id"]})
    assert overlap_v6.status_code == 409

    # Small IPv6 /120 supports grid
    v6_small = client.post("/api/v1/subnets", json={"cidr": "fd00:99::/120", "site_id": site["id"]})
    assert v6_small.status_code == 201
    assert v6_small.json()["supports_grid"] is True

    # Mismatched IPv4 inside IPv6 subnet rejected
    bad_ip = client.post("/api/v1/ips", json={"ip_address": "10.50.0.5", "subnet_id": v6_data["id"]})
    assert bad_ip.status_code == 400

    # Allocate IPv6 addresses and verify canonicalization + sorting + sparse grid response
    dev = client.post("/api/v1/devices", json={"name": "dual-srv", "role": "server", "site_id": site["id"]}).json()
    ip_v6_a = client.post("/api/v1/ips", json={
        "ip_address": "2001:0db8:10::10",
        "subnet_id": v6_data["id"],
        "device_id": dev["id"],
        "hostname": "dual-srv.lan",
    })
    assert ip_v6_a.status_code == 201
    assert ip_v6_a.json()["ip_address"] == "2001:db8:10::10"
    assert ip_v6_a.json()["ip_version"] == 6

    ip_v6_b = client.post("/api/v1/ips", json={
        "ip_address": "2001:db8:10::2",
        "subnet_id": v6_data["id"],
    })
    assert ip_v6_b.status_code == 201

    grid_v6 = client.get(f"/api/v1/subnets/{v6_data['id']}/grid").json()
    assert grid_v6["supports_grid"] is False
    assert grid_v6["slots"] == []
    assert [s["ip"] for s in grid_v6["allocated_ips"]] == ["2001:db8:10::2", "2001:db8:10::10"]
    assert grid_v6["subnet"]["next_available_ip"] == "2001:db8:10::3"

    # Filter endpoints by ip_version
    v6_list = client.get("/api/v1/subnets?ip_version=6").json()
    assert len(v6_list) == 2
    v6_ips = client.get("/api/v1/ips?ip_version=6").json()
    assert len(v6_ips) == 2

    # Small /120 IPv6 grid has 256 slots
    small_grid = client.get(f"/api/v1/subnets/{v6_small.json()['id']}/grid").json()
    assert small_grid["supports_grid"] is True
    assert len(small_grid["slots"]) == 256


def test_topology_modes_annotations_and_saved_views(client):
    assert client.post("/api/v1/seed/homelab").status_code == 200

    # All 4 topology modes return valid graphs
    for mode in ("physical", "logical", "rack", "site"):
        res = client.get(f"/api/v1/topology?mode={mode}")
        assert res.status_code == 200
        body = res.json()
        assert body["mode"] == mode
        assert len(body["nodes"]) > 0
        if mode in ("logical", "rack", "site"):
            assert any(n["type"] == "groupNode" for n in body["nodes"])

    # Annotations CRUD
    ann = client.post("/api/v1/topology/annotations", json={
        "view_mode": "physical",
        "scope_key": "site=all:vlan=all:role=all",
        "kind": "zone",
        "label": "DMZ Zone",
        "color": "#ef4444",
        "x": 50,
        "y": 50,
        "width": 320,
        "height": 220,
    })
    assert ann.status_code == 201
    ann_id = ann.json()["id"]

    phys = client.get("/api/v1/topology?mode=physical").json()
    assert any(a["id"] == ann_id and a["label"] == "DMZ Zone" for a in phys["annotations"])

    upd = client.put(f"/api/v1/topology/annotations/{ann_id}", json={"label": "Core DMZ", "x": 100})
    assert upd.status_code == 200
    assert upd.json()["label"] == "Core DMZ"

    # Saved Named Views CRUD
    view = client.post("/api/v1/topology/views", json={
        "name": "Executive Overview",
        "description": "Hawk's-eye site layout",
        "view_mode": "site",
        "layout_direction": "RIGHT",
        "filters": {"site_id": "", "show_wireless": True},
        "positions": {"device-1": {"x": 10, "y": 20}},
        "annotations": [],
    })
    assert view.status_code == 201
    view_id = view.json()["id"]

    views = client.get("/api/v1/topology/views").json()
    assert any(v["id"] == view_id and v["name"] == "Executive Overview" for v in views)

    assert client.delete(f"/api/v1/topology/annotations/{ann_id}").status_code == 204
    assert client.delete(f"/api/v1/topology/views/{view_id}").status_code == 204


def test_custom_roles_and_custom_fields(client):
    site = client.post("/api/v1/sites", json={
        "name": "Custom Lab",
        "custom_fields": {"Power Circuit": "20A-A"},
    }).json()
    assert site["custom_fields"] == {"Power Circuit": "20A-A"}

    # Custom device role (outside default preset list) + custom fields
    dev = client.post("/api/v1/devices", json={
        "name": "pdu-rack-01",
        "role": "smart-pdu",
        "site_id": site["id"],
        "custom_fields": {"Asset Tag": "LAB-042", "Outlets": "8"},
    })
    assert dev.status_code == 201
    body = dev.json()
    assert body["role"] == "smart-pdu"
    assert body["custom_fields"] == {"Asset Tag": "LAB-042", "Outlets": "8"}

    # Update custom fields & role
    upd = client.put(f"/api/v1/devices/{body['id']}", json={
        "role": "ups",
        "custom_fields": {"Asset Tag": "LAB-042", "Battery": "1500VA"},
    })
    assert upd.status_code == 200
    assert upd.json()["role"] == "ups"
    assert upd.json()["custom_fields"]["Battery"] == "1500VA"

    # Backup round-trip preserves custom_fields
    exported = client.get("/api/v1/backup/export").json()
    assert client.post("/api/v1/backup/import", json=exported).status_code == 200
    devices = client.get("/api/v1/devices").json()
    assert devices[0]["custom_fields"]["Battery"] == "1500VA"


def test_device_roles_crud_and_rename_sync(client):
    roles = client.get("/api/v1/devices/roles").json()
    assert any(r["name"] == "server" for r in roles)

    # Add a new role
    created = client.post("/api/v1/devices/roles", json={"name": "bmc-card"})
    assert created.status_code == 201
    role_id = created.json()["id"]

    # Duplicate rejected
    assert client.post("/api/v1/devices/roles", json={"name": "bmc-card"}).status_code == 409

    # Create a device using that role
    site = client.post("/api/v1/sites", json={"name": "Role Lab"}).json()
    dev = client.post("/api/v1/devices", json={"name": "idrac-01", "role": "bmc-card", "site_id": site["id"]}).json()
    assert dev["role"] == "bmc-card"

    # Rename role -> updates existing device too
    renamed = client.put(f"/api/v1/devices/roles/{role_id}", json={"name": "ipmi-bmc"})
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "ipmi-bmc"
    devices = client.get("/api/v1/devices").json()
    assert next(d for d in devices if d["id"] == dev["id"])["role"] == "ipmi-bmc"

    # Delete role
    assert client.delete(f"/api/v1/devices/roles/{role_id}").status_code == 204
    roles_after = client.get("/api/v1/devices/roles").json()
    assert not any(r["id"] == role_id for r in roles_after)


def test_generic_options_crud_and_rename_sync(client):
    opts = client.get("/api/v1/options?category=link_type").json()
    assert any(o["name"] == "fiber" for o in opts)

    created = client.post("/api/v1/options", json={"category": "link_type", "name": "twinax"})
    assert created.status_code == 201
    opt_id = created.json()["id"]

    # Create a link using that type
    site = client.post("/api/v1/sites", json={"name": "Opt Lab"}).json()
    d1 = client.post("/api/v1/devices", json={"name": "sw1", "role": "switch", "site_id": site["id"]}).json()
    d2 = client.post("/api/v1/devices", json={"name": "srv1", "role": "server", "site_id": site["id"]}).json()
    lk = client.post("/api/v1/links", json={
        "source_device_id": d1["id"],
        "target_device_id": d2["id"],
        "link_type": "twinax",
    }).json()
    assert lk["link_type"] == "twinax"

    # Rename option -> updates existing link
    upd = client.put(f"/api/v1/options/{opt_id}", json={"name": "dac-twinax"})
    assert upd.status_code == 200
    links = client.get("/api/v1/links").json()
    assert next(x for x in links if x["id"] == lk["id"])["link_type"] == "dac-twinax"

    # Delete option
    assert client.delete(f"/api/v1/options/{opt_id}").status_code == 204
    after = client.get("/api/v1/options?category=link_type").json()
    assert not any(o["id"] == opt_id for o in after)


def test_link_topology_handles_persistence_and_backup(client):
    site = client.post("/api/v1/sites", json={"name": "Handle Lab"}).json()
    d1 = client.post("/api/v1/devices", json={"name": "core-rtr", "role": "router", "site_id": site["id"]}).json()
    d2 = client.post("/api/v1/devices", json={"name": "core-sw", "role": "switch", "site_id": site["id"]}).json()

    lk = client.post("/api/v1/links", json={
        "source_device_id": d1["id"],
        "target_device_id": d2["id"],
        "source_handle": "left",
        "target_handle": "right",
        "link_type": "fiber",
    })
    assert lk.status_code == 201
    link_id = lk.json()["id"]
    assert lk.json()["source_handle"] == "left"
    assert lk.json()["target_handle"] == "right"

    topo = client.get("/api/v1/topology?mode=physical").json()
    edge = next(e for e in topo["edges"] if e["id"] == f"link-{link_id}")
    assert edge["sourceHandle"] == "left"
    assert edge["targetHandle"] == "right"

    upd = client.put(f"/api/v1/links/{link_id}", json={"source_handle": "top", "target_handle": "bottom"})
    assert upd.status_code == 200
    assert upd.json()["source_handle"] == "top"
    assert upd.json()["target_handle"] == "bottom"

    # Backup round-trip preserves handles
    exported = client.get("/api/v1/backup/export").json()
    assert client.post("/api/v1/backup/import", json=exported).status_code == 200
    topo2 = client.get("/api/v1/topology?mode=physical").json()
    edge2 = next(e for e in topo2["edges"] if e["id"] == f"link-{link_id}")
    assert edge2["sourceHandle"] == "top"
    assert edge2["targetHandle"] == "bottom"


def test_device_custom_color_topology_and_backup(client):
    site = client.post("/api/v1/sites", json={"name": "Color Lab"}).json()
    dev = client.post("/api/v1/devices", json={
        "name": "edge-fw",
        "role": "firewall",
        "site_id": site["id"],
        "color": "#ef4444",
    })
    assert dev.status_code == 201
    dev_id = dev.json()["id"]
    assert dev.json()["color"] == "#ef4444"

    topo = client.get("/api/v1/topology?mode=physical").json()
    node = next(n for n in topo["nodes"] if n["id"] == f"device-{dev_id}")
    assert node["data"]["color"] == "#ef4444"

    # Update color and verify backup round-trip
    upd = client.put(f"/api/v1/devices/{dev_id}", json={"color": "#10b981"})
    assert upd.status_code == 200
    assert upd.json()["color"] == "#10b981"

    exported = client.get("/api/v1/backup/export").json()
    assert client.post("/api/v1/backup/import", json=exported).status_code == 200
    topo2 = client.get("/api/v1/topology?mode=physical").json()
    node2 = next(n for n in topo2["nodes"] if n["id"] == f"device-{dev_id}")
    assert node2["data"]["color"] == "#10b981"

    # Reset color to default (null)
    cleared = client.put(f"/api/v1/devices/{dev_id}", json={"color": None})
    assert cleared.status_code == 200
    assert cleared.json()["color"] is None


def test_link_type_styles_and_curved_topology_edges(client):
    opts = client.get("/api/v1/options?category=link_type").json()
    eth = next(o for o in opts if o["name"] == "ethernet")
    assert eth["color"] == "#eab308"
    assert eth["line_style"] == "solid"
    wifi = next(o for o in opts if o["name"] == "wireless")
    assert wifi["color"] == "#3b82f6"
    assert wifi["line_style"] == "dotted"

    # Update link style without renaming
    upd = client.put(f"/api/v1/options/{eth['id']}", json={"color": "#22c55e", "line_style": "long-dash"})
    assert upd.status_code == 200
    assert upd.json()["name"] == "ethernet"
    assert upd.json()["color"] == "#22c55e"
    assert upd.json()["line_style"] == "long-dash"

    # Verify topology edges use Bezier default type
    site = client.post("/api/v1/sites", json={"name": "Curve Lab"}).json()
    d1 = client.post("/api/v1/devices", json={"name": "r1", "role": "router", "site_id": site["id"]}).json()
    d2 = client.post("/api/v1/devices", json={"name": "s1", "role": "switch", "site_id": site["id"]}).json()
    lk = client.post("/api/v1/links", json={"source_device_id": d1["id"], "target_device_id": d2["id"], "link_type": "dac"}).json()
    topo = client.get("/api/v1/topology?mode=physical").json()
    edge = next(e for e in topo["edges"] if e["id"] == f"link-{lk['id']}")
    assert edge["type"] == "default"

    # Backup round-trip preserves option_items color & line_style
    exported = client.get("/api/v1/backup/export").json()
    assert client.post("/api/v1/backup/import", json=exported).status_code == 200
    opts_after = client.get("/api/v1/options?category=link_type").json()
    eth_after = next(o for o in opts_after if o["name"] == "ethernet")
    assert eth_after["color"] == "#22c55e"
    assert eth_after["line_style"] == "long-dash"


def test_domain_invariants_and_search_enhancements(client):
    s1 = client.post("/api/v1/sites", json={"name": "Main House"}).json()
    s2 = client.post("/api/v1/sites", json={"name": "Garage Lab"}).json()

    # Duplicate site name on update rejected cleanly with 409
    assert client.put(f"/api/v1/sites/{s2['id']}", json={"name": "Main House"}).status_code == 409

    # Cross-site VLAN assignment on Subnet & Wireless rejected
    v_s1 = client.post("/api/v1/vlans", json={"vlan_id": 40, "name": "IoT", "site_id": s1["id"]}).json()
    bad_sub = client.post("/api/v1/subnets", json={"cidr": "10.40.0.0/24", "site_id": s2["id"], "vlan_id": v_s1["id"]})
    assert bad_sub.status_code == 400
    bad_wifi = client.post("/api/v1/wireless", json={"ssid": "GarageIoT", "site_id": s2["id"], "vlan_id": v_s1["id"]})
    assert bad_wifi.status_code == 400

    # Subnet next_available_ip skips dynamic DHCP pool when static host space exists
    sub = client.post("/api/v1/subnets", json={
        "cidr": "10.40.0.0/24",
        "site_id": s1["id"],
        "vlan_id": v_s1["id"],
        "gateway_ip": "10.40.0.1",
        "dhcp_start": "10.40.0.2",
        "dhcp_end": "10.40.0.50",
    }).json()
    assert sub["next_available_ip"] == "10.40.0.51"

    # Half-defined DHCP pool rejected
    half_dhcp = client.post("/api/v1/subnets", json={
        "cidr": "10.41.0.0/24",
        "site_id": s1["id"],
        "dhcp_start": "10.41.0.10",
    })
    assert half_dhcp.status_code == 400

    # Multi-hop parent_device_id cycle rejected
    d_a = client.post("/api/v1/devices", json={"name": "pve-host", "role": "server", "site_id": s1["id"]}).json()
    d_b = client.post("/api/v1/devices", json={"name": "nested-vm", "role": "vm", "site_id": s1["id"], "parent_device_id": d_a["id"]}).json()
    cycle = client.put(f"/api/v1/devices/{d_a['id']}", json={"parent_device_id": d_b["id"]})
    assert cycle.status_code == 400

    # Link self-loop rejected
    assert client.post("/api/v1/links", json={"source_device_id": d_a["id"], "target_device_id": d_a["id"]}).status_code == 400

    # Rack shrinking below mounted device height rejected
    rack = client.post("/api/v1/racks", json={"name": "Closet 12U", "site_id": s1["id"], "total_u_height": 12}).json()
    assert client.put(f"/api/v1/devices/{d_a['id']}", json={"rack_id": rack["id"], "rack_u_position": 10, "rack_u_height": 2}).status_code == 200
    assert client.put(f"/api/v1/racks/{rack['id']}", json={"total_u_height": 8}).status_code == 409

    # Primary IP auto-cleared when IP is released
    ip_rec = client.post("/api/v1/ips", json={"ip_address": "10.40.0.51", "subnet_id": sub["id"], "device_id": d_a["id"]}).json()
    assert client.put(f"/api/v1/devices/{d_a['id']}", json={"primary_ip_id": ip_rec["id"]}).status_code == 200
    assert client.delete(f"/api/v1/ips/{ip_rec['id']}").status_code == 204
    d_a_after = next(d for d in client.get("/api/v1/devices").json() if d["id"] == d_a["id"])
    assert d_a_after["primary_ip_id"] is None

    # Global search finds VLAN by numeric tag ("VLAN 40") and finds Rack by name
    s_vlan = client.get("/api/v1/search?q=VLAN%2040").json()
    assert any(item["entity_type"] == "vlan" and item["id"] == v_s1["id"] for item in s_vlan["results"])
    s_rack = client.get("/api/v1/search?q=Closet").json()
    assert any(item["entity_type"] == "rack" and item["id"] == rack["id"] for item in s_rack["results"])








