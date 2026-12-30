from __future__ import annotations

import json

from app.services.smart_parser import (
    parse_smart_data,
    parse_smart_data_candidates,
    select_best_smart_candidate,
)


def test_smart_parser_nvme_json():
    payload = json.dumps({
        "model_name": "Samsung SSD 980 PRO 1TB",
        "serial_number": "S5GXNX0R123456",
        "user_capacity": {"bytes": 1000204886016},
        "smart_status": {"passed": True},
        "temperature": {"current": 37},
        "power_on_time": {"hours": 4120},
        "power_cycle_count": 52,
        "nvme_smart_health_information_log": {
            "critical_warning": 0,
            "temperature": 37,
            "available_spare": 100,
            "percentage_used": 6,
            "power_on_hours": 4120,
            "power_cycles": 52,
            "media_errors": 0,
            "data_units_written": 42000000,
        },
    })
    res = parse_smart_data(payload)
    assert res.raw_format == "smartctl-json"
    assert res.health_status == "PASSED"
    assert res.model == "Samsung SSD 980 PRO 1TB"
    assert res.serial_number == "S5GXNX0R123456"
    assert res.temperature_c == 37
    assert res.power_on_hours == 4120
    assert res.wear_level_pct == 6
    assert res.data_units_written_tb == 21.5


def test_smart_parser_ata_warning():
    payload = json.dumps({
        "model_name": "ST8000VN004-2M2101",
        "serial_number": "WSD12345",
        "smart_status": {"passed": True},
        "ata_smart_attributes": {
            "table": [
                {"id": 5, "name": "Reallocated_Sector_Ct", "value": 99, "worst": 99, "thresh": 10, "raw": {"value": 4, "string": "4"}},
                {"id": 9, "name": "Power_On_Hours", "value": 85, "worst": 85, "thresh": 0, "raw": {"value": 12345, "string": "12345"}},
                {"id": 194, "name": "Temperature_Celsius", "value": 34, "worst": 48, "thresh": 0, "raw": {"value": 34, "string": "34"}},
            ]
        },
    })
    res = parse_smart_data(payload)
    assert res.health_status == "WARNING"
    assert res.reallocated_sectors == 4
    assert res.power_on_hours == 12345
    assert res.temperature_c == 34


def test_smart_parser_smartctl_text():
    raw = """smartctl 7.4
Device Model:     Crucial MX500
Serial Number:    2109E4ABC123
User Capacity:    1,000,204,886,016 bytes [1.00 TB]
SMART overall-health self-assessment test result: PASSED
  5 Reallocated_Sector_Ct   0x0032   100   100   000    Old_age   Always       -       0
  9 Power_On_Hours          0x0032   098   098   000    Old_age   Always       -       1500
194 Temperature_Celsius     0x0022   065   055   000    Old_age   Always       -       35
"""
    res = parse_smart_data(raw)
    assert res.raw_format == "smartctl-text"
    assert res.health_status == "PASSED"
    assert res.model == "Crucial MX500"
    assert res.capacity_gb == 1000.0
    assert res.temperature_c == 35
    assert res.power_on_hours == 1500


def test_smart_parser_crystaldiskinfo_multi_drive():
    raw = """----------------------------------------------------------------------------
CrystalDiskInfo 9.2.3
----------------------------------------------------------------------------
 (01) Samsung SSD 970 EVO 500GB
----------------------------------------------------------------------------
           Model : Samsung SSD 970 EVO 500GB
   Serial Number : S466NX0K111111
       Disk Size : 500.1 GB
   Health Status : Good (97 %)
     Temperature : 38 C
  Power On Hours : 8200 hours
  Power On Count : 410 count
----------------------------------------------------------------------------
 (02) WDC WD40EFZX-68AWUN0
----------------------------------------------------------------------------
           Model : WDC WD40EFZX-68AWUN0
   Serial Number : WD-WX1234567890
       Disk Size : 4000.7 GB
   Health Status : Caution
     Temperature : 31 C
  Power On Hours : 14000 hours
  Power On Count : 95 count
05 100 100 __0 000000000002 Reallocated Sectors Count
"""
    candidates = parse_smart_data_candidates(raw)
    assert len(candidates) == 2
    selected, idx = select_best_smart_candidate(candidates, serial_number="WD-WX1234567890")
    assert idx == 1
    assert selected.health_status == "WARNING"
    assert selected.reallocated_sectors == 2
    assert selected.capacity_gb == 4000.7


def test_hardware_components_and_settings_api(client):
    site = client.post("/api/v1/sites", json={"name": "HW Lab"}).json()
    dev = client.post("/api/v1/devices", json={
        "name": "pn01",
        "role": "server",
        "site_id": site["id"],
        "os": "Proxmox VE 8.3",
        "hardware_type": "Mini PC",
    }).json()
    assert dev["os"] == "Proxmox VE 8.3"
    assert dev["hardware_type"] == "Mini PC"
    assert dev["hardware_tracked"] is False

    # Adding a component automatically marks device as hardware_tracked
    comp = client.post(f"/api/v1/devices/{dev['id']}/components", json={
        "category": "CPU",
        "model_spec": "Intel Core i5-8500",
        "summary": "6C / 6T",
        "quantity": 1,
    })
    assert comp.status_code == 201
    comp_id = comp.json()["id"]

    hw_list = client.get("/api/v1/hardware?include_all_physical=false").json()
    assert len(hw_list) == 1
    assert hw_list[0]["id"] == dev["id"]
    assert hw_list[0]["hardware_tracked"] is True
    assert hw_list[0]["components"][0]["model_spec"] == "Intel Core i5-8500"

    upd = client.put(f"/api/v1/components/{comp_id}", json={"summary": "6 cores"})
    assert upd.status_code == 200
    assert upd.json()["summary"] == "6 cores"

    assert client.post(f"/api/v1/devices/{dev['id']}/components/reorder", json={"ordered_ids": [comp_id]}).status_code == 200
    assert client.post("/api/v1/hardware/reorder", json={"ordered_ids": [dev["id"]]}).status_code == 200
    assert client.delete(f"/api/v1/components/{comp_id}").status_code == 204

    # Settings & custom field templates
    s = client.get("/api/v1/settings").json()
    assert s["currency_code"] == "AUD"
    s2 = client.put("/api/v1/settings", json={"currency_code": "USD", "compact_tables": True}).json()
    assert s2["currency_code"] == "USD"
    assert s2["compact_tables"] == "true"

    fd = client.post("/api/v1/field-defs", json={
        "entity_type": "device",
        "field_name": "Idle Power",
        "field_type": "number",
        "unit": "W",
    })
    assert fd.status_code == 201
    fd_id = fd.json()["id"]
    assert any(d["id"] == fd_id for d in client.get("/api/v1/field-defs?entity_type=device").json())
    assert client.delete(f"/api/v1/field-defs/{fd_id}").status_code == 204


def test_transactions_bundles_and_wishlist_api(client):
    site = client.post("/api/v1/sites", json={"name": "Ledger Lab"}).json()
    dev = client.post("/api/v1/devices", json={"name": "pn01", "role": "server", "site_id": site["id"]}).json()
    comp = client.post(f"/api/v1/devices/{dev['id']}/components", json={
        "category": "RAM",
        "model_spec": "SK Hynix 16GB DDR4",
        "summary": "16GB",
    }).json()

    # Create bundle transaction with 2 subitems
    tx = client.post("/api/v1/transactions", json={
        "item_name": "HP EliteDesk 800 G4 Bundle",
        "category": "Server / PC",
        "quantity": 1,
        "cost": 350.0,
        "vendor": "eBay",
        "purchase_date": "2026-01-10",
        "linked_device_id": dev["id"],
        "subitems": [
            {"name": "16GB DDR4 Stick", "category": "RAM", "linked_device_id": dev["id"], "linked_component_id": comp["id"]},
            {"name": "Stock 256GB SSD", "category": "Storage (OS)", "sold_price": 30.0, "status": "Sold"},
        ],
    })
    assert tx.status_code == 201
    tx_body = tx.json()
    assert tx_body["subitems_sold_total"] == 30.0
    assert tx_body["effective_sold_price"] == 30.0
    assert len(tx_body["subitems"]) == 2

    # Reorder & update subitem
    sub_id = tx_body["subitems"][1]["id"]
    upd_sub = client.put(f"/api/v1/transactions/subitems/{sub_id}", json={"sold_price": 40.0})
    assert upd_sub.status_code == 200
    tx_after = client.get("/api/v1/transactions").json()[0]
    assert tx_after["effective_sold_price"] == 40.0

    # Wishlist -> Mark Purchased converts cleanly to Transaction
    wish = client.post("/api/v1/wishlist", json={
        "name": "U7 Lite",
        "role": "AP",
        "brand": "Ubiquiti",
        "estimated_cost": 180.0,
        "priority": "High",
        "url": "store.ui.com/u7-lite",
    })
    assert wish.status_code == 201
    wish_id = wish.json()["id"]
    assert wish.json()["url"] == "http://store.ui.com/u7-lite"

    purchased = client.post(f"/api/v1/wishlist/{wish_id}/purchase", json={
        "actual_cost": 165.0,
        "vendor": "Ubiquiti Store",
        "linked_device_id": dev["id"],
    })
    assert purchased.status_code == 201
    assert purchased.json()["wishlist_item"]["status"] == "Purchased"
    assert purchased.json()["transaction"]["cost"] == 165.0
    assert purchased.json()["transaction"]["linked_device_id"] == dev["id"]


def test_storage_drives_and_smart_import_api(client):
    site = client.post("/api/v1/sites", json={"name": "Storage Lab"}).json()
    dev = client.post("/api/v1/devices", json={"name": "truenas-01", "role": "nas", "site_id": site["id"]}).json()

    drive = client.post("/api/v1/drives", json={
        "name": "Boot NVMe",
        "drive_type": "NVMe SSD",
        "interface": "NVMe PCIe",
        "capacity_gb": 500,
        "device_id": dev["id"],
    })
    assert drive.status_code == 201
    drive_id = drive.json()["id"]
    assert drive.json()["capacity_label"] == "500 GB"
    assert drive.json()["device_name"] == "truenas-01"

    smart_json = json.dumps({
        "model_name": "WD_BLACK SN770 1TB",
        "serial_number": "SN770-ABC",
        "user_capacity": {"bytes": 1000000000000},
        "smart_status": {"passed": True},
        "nvme_smart_health_information_log": {"temperature": 39, "power_on_hours": 850, "percentage_used": 2},
    })
    insp = client.post("/api/v1/drives/smart/inspect", json={"raw_payload": smart_json, "drive_id": drive_id})
    assert insp.status_code == 200
    assert insp.json()["count"] == 1

    imp = client.post(f"/api/v1/drives/{drive_id}/smart", json={"raw_payload": smart_json, "auto_fill": True})
    assert imp.status_code == 201
    assert imp.json()["health_status"] == "PASSED"
    snap_id = imp.json()["id"]

    # Auto-fill updated drive model, serial, capacity
    drives = client.get("/api/v1/drives").json()
    d = next(x for x in drives if x["id"] == drive_id)
    assert d["model"] == "WD_BLACK SN770 1TB"
    assert d["serial_number"] == "SN770-ABC"
    assert d["capacity_label"] == "1 TB"
    assert d["latest_smart"]["temperature_c"] == 39

    assert client.delete(f"/api/v1/drives/smart/{snap_id}").status_code == 204
    assert client.delete(f"/api/v1/drives/{drive_id}").status_code == 204


def test_backup_csv_dashboard_and_search_include_hardware(client):
    assert client.post("/api/v1/seed/homelab").status_code == 200

    dash = client.get("/api/v1/dashboard").json()
    hw = dash["hardware_summary"]
    assert hw["tracked_devices"] == 3
    assert hw["total_drives"] == 2
    assert hw["health_counts"]["PASSED"] == 1
    assert hw["total_spent"] == 929.0
    assert hw["wishlist_count"] == 1

    # Search finds component, drive, purchase, and wishlist
    assert any(r["entity_type"] == "drive" for r in client.get("/api/v1/search?q=IronWolf").json()["results"])
    assert any(r["entity_type"] == "component" for r in client.get("/api/v1/search?q=E-2236").json()["results"])
    assert any(r["entity_type"] == "purchase" for r in client.get("/api/v1/search?q=Supermicro").json()["results"])
    assert any(r["entity_type"] == "wishlist" for r in client.get("/api/v1/search?q=Pro%20Max").json()["results"])

    # CSV exports for drives & transactions
    for entity in ("drives", "transactions"):
        resp = client.get(f"/api/v1/backup/export/csv?entity={entity}")
        assert resp.status_code == 200
        assert "text/csv" in resp.headers.get("content-type", "")
        assert len(resp.text.splitlines()) >= 3

    # Full JSON backup round-trip preserves hardware tables
    exported = client.get("/api/v1/backup/export").json()
    assert len(exported["data"]["device_components"]) == 3
    assert len(exported["data"]["storage_drives"]) == 2
    assert len(exported["data"]["smart_snapshots"]) == 1
    assert len(exported["data"]["transactions"]) == 2
    assert len(exported["data"]["transaction_subitems"]) == 1
    assert len(exported["data"]["wishlist_items"]) == 1

    restored = client.post("/api/v1/backup/import", json=exported)
    assert restored.status_code == 200
    assert restored.json()["restored"]["storage_drives"] == 2
    assert restored.json()["restored"]["device_components"] == 3


def test_hardware_tracker_reconciliation_importer(client):
    # Set up existing CoreIPAM devices matching the user's real clash scenarios
    site = client.post("/api/v1/sites", json={"name": "Home"}).json()
    sub = client.post("/api/v1/subnets", json={"cidr": "10.0.0.0/24", "site_id": site["id"]}).json()

    pn01 = client.post("/api/v1/devices", json={"name": "pn01", "role": "server", "site_id": site["id"]}).json()
    opn = client.post("/api/v1/devices", json={"name": "opnsense", "role": "router", "site_id": site["id"]}).json()
    ip_opn = client.post("/api/v1/ips", json={"ip_address": "10.0.0.1", "subnet_id": sub["id"], "device_id": opn["id"]}).json()
    client.put(f"/api/v1/devices/{opn['id']}", json={"primary_ip_id": ip_opn["id"]})
    wap01 = client.post("/api/v1/devices", json={"name": "WAP01", "role": "ap", "site_id": site["id"]}).json()

    ht_payload = {
        "version": 1,
        "app_settings": [{"key": "currency_code", "value": "AUD"}],
        "custom_options": [{"scope": "wishlist_role", "label": "Zigbee Hub", "color": "#FF6B00"}],
        "custom_field_defs": [{"entity_type": "node", "field_name": "TDP", "field_type": "number", "unit": "W"}],
        "nodes": [
            {
                "id": "uuid-pn01",
                "name": "pn01",
                "node_role": "Proxmox Host",
                "node_type": "Server",
                "status": "Active",
                "ip_address": "10.0.0.10",
                "os": "Proxmox VE 8.3",
                "custom_fields": json.dumps([{"key": "TDP", "value": "65W"}]),
            },
            {
                "id": "uuid-p330",
                "name": "Lenovo P330 Tiny",
                "node_role": "OPNsense Router",
                "node_type": "Router / Firewall",
                "status": "Active",
                "ip_address": "10.0.0.1",
                "os": "OPNsense 24.7",
                "custom_fields": [],
            },
        ],
        "node_components": [
            {"id": "comp-1", "node_id": "uuid-pn01", "category": "CPU", "model_spec": "i5-8500", "summary": "6C/6T", "quantity": 1},
            {"id": "comp-2", "node_id": "uuid-p330", "category": "NIC", "model_spec": "Intel I350-T4", "summary": "4x1GbE", "quantity": 1},
        ],
        "transactions": [
            {
                "id": "tx-p330",
                "item_name": "Lenovo P330 Tiny",
                "category": "Server / PC",
                "cost": 420.0,
                "status": "Owned",
                "linked_node_id": "uuid-p330",
                "linked_component_id": None,
            },
            {
                "id": "tx-u7",
                "item_name": "Ubiquiti U7 Lite",
                "category": "Networking",
                "cost": 185.0,
                "status": "Owned",
                "linked_node_id": None,
                "linked_component_id": None,
            },
        ],
        "transaction_subitems": [
            {"id": "sub-1", "transaction_id": "tx-p330", "name": "Intel I350-T4", "category": "NIC", "linked_node_id": "uuid-p330", "linked_component_id": "comp-2"},
        ],
        "drives": [
            {
                "id": "drv-1",
                "name": "PVE OS NVMe",
                "model": "Samsung 980",
                "drive_type": "NVMe SSD",
                "interface": "NVMe PCIe",
                "capacity_gb": 1000,
                "serial_number": "HT-SN-001",
                "assigned_node_id": "uuid-pn01",
                "linked_transaction_id": None,
                "status": "In Use",
            }
        ],
        "smart_snapshots": [
            {
                "id": "snap-1",
                "drive_id": "drv-1",
                "recorded_at": "2026-12-01T12:00:00Z",
                "health_status": "PASSED",
                "temperature_c": 35,
                "power_on_hours": 1200,
                "raw_format": "smartctl-json",
                "raw_payload": "{}",
                "parsed_attributes": json.dumps([{"id": "temperature", "name": "Temp", "value": "35"}]),
            }
        ],
        "wishlist_items": [
            {"id": "wish-1", "name": "SLZB-06", "role": "Zigbee Hub", "brand": "SMLIGHT", "estimated_cost": 55.0, "priority": "High", "status": "Ready to Buy"}
        ],
    }

    # Preview auto-matches all 3 scenarios
    prev = client.post("/api/v1/backup/hardware-tracker/preview", json=ht_payload)
    assert prev.status_code == 200
    body = prev.json()
    np_map = {n["ht_id"]: n for n in body["node_previews"]}
    assert np_map["uuid-pn01"]["suggested_action"] == "merge"
    assert np_map["uuid-pn01"]["suggested_device_id"] == pn01["id"]
    assert np_map["uuid-p330"]["suggested_action"] == "merge"
    assert np_map["uuid-p330"]["suggested_device_id"] == opn["id"]
    assert np_map["uuid-p330"]["suggest_backfill_model"] is True

    u7_prev = next(t for t in body["unlinked_tx_previews"] if t["ht_id"] == "tx-u7")
    assert u7_prev["suggested_device_id"] == wap01["id"]

    # Commit with model backfill & WAP01 link
    commit = client.post("/api/v1/backup/hardware-tracker/commit", json={
        "payload": ht_payload,
        "node_mappings": [
            {"ht_id": "uuid-pn01", "action": "merge", "target_device_id": pn01["id"], "backfill_model": False},
            {"ht_id": "uuid-p330", "action": "merge", "target_device_id": opn["id"], "backfill_model": True},
        ],
        "unlinked_tx_links": [
            {"ht_id": "tx-u7", "target_device_id": wap01["id"], "backfill_model": True},
        ],
    })
    assert commit.status_code == 200
    res = commit.json()
    assert res["pre_import_snapshot"].startswith("coreipam-snapshot-")
    assert res["imported"]["nodes_merged"] == 2
    assert res["imported"]["components"] == 2
    assert res["imported"]["transactions"] == 2
    assert res["imported"]["subitems"] == 1
    assert res["imported"]["drives"] == 1
    assert res["imported"]["smart_snapshots"] == 1
    assert res["imported"]["wishlist_items"] == 1

    # Verify CoreIPAM names preserved & metadata enriched
    devs = {d["id"]: d for d in client.get("/api/v1/devices").json()}
    assert devs[opn["id"]]["name"] == "opnsense"
    assert devs[opn["id"]]["model"] == "Lenovo P330 Tiny"
    assert devs[opn["id"]]["primary_ip_address"] == "10.0.0.1"
    assert devs[wap01["id"]]["model"] == "Ubiquiti U7 Lite"
    assert devs[wap01["id"]]["total_linked_cost"] == 185.0
    assert devs[pn01["id"]]["custom_fields"]["TDP"] == "65W"
    assert len(devs) == 3  # zero duplicate devices created!

    # Verify UUID -> int FK remapping on drives & SMART
    drives = client.get("/api/v1/drives").json()
    assert drives[0]["device_id"] == pn01["id"]
    assert drives[0]["latest_smart"]["health_status"] == "PASSED"
