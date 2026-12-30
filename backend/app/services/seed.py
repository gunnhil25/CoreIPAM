from __future__ import annotations

import ipaddress

from sqlalchemy.orm import Session

from app.models import (
    Device,
    DeviceComponent,
    IPAddress,
    Link,
    Rack,
    Site,
    SmartSnapshot,
    StorageDrive,
    Subnet,
    Transaction,
    TransactionSubitem,
    VLAN,
    VPN,
    WirelessSSID,
    WishlistItem,
)
from app.services.audit import log_change
from app.services.ipam import make_ip_sort_key


def _ip_int(ip_str: str) -> int:
    return int(ipaddress.IPv4Address(ip_str))


def seed_homelab_data(db: Session) -> dict[str, int]:
    if db.query(Site).count() > 0:
        return {"skipped": 1, "sites": db.query(Site).count()}

    home = Site(name="Home Lab", location="Main Residence · Closet", description="Primary homelab network & rack")
    vps = Site(name="Cloud VPS", location="Frankfurt (EU)", description="Remote reverse-proxy & WireGuard relay")
    db.add_all([home, vps])
    db.flush()

    rack_main = Rack(name="Main 12U Rack", site_id=home.id, total_u_height=12, description="Sysracks 12U wall-mount cabinet")
    db.add(rack_main)
    db.flush()

    vlan_mgmt = VLAN(vlan_id=10, name="Management", description="Network gear & IPMI/BMC", site_id=home.id, color="#3b82f6")
    vlan_lan = VLAN(vlan_id=20, name="Trusted LAN", description="Workstations, phones & laptops", site_id=home.id, color="#10b981")
    vlan_srv = VLAN(vlan_id=30, name="Servers", description="Hypervisors, VMs, LXCs & NAS", site_id=home.id, color="#8b5cf6")
    vlan_iot = VLAN(vlan_id=40, name="IoT", description="Isolated smart home devices", site_id=home.id, color="#f59e0b")
    db.add_all([vlan_mgmt, vlan_lan, vlan_srv, vlan_iot])
    db.flush()

    sub_mgmt = Subnet(
        cidr="10.10.10.0/24", site_id=home.id, vlan_id=vlan_mgmt.id,
        gateway_ip="10.10.10.1", dhcp_start="10.10.10.100", dhcp_end="10.10.10.150",
        status="active", description="Core management network",
    )
    sub_lan = Subnet(
        cidr="10.10.20.0/24", site_id=home.id, vlan_id=vlan_lan.id,
        gateway_ip="10.10.20.1", dhcp_start="10.10.20.100", dhcp_end="10.10.20.220",
        status="active", description="Trusted client devices",
    )
    sub_srv = Subnet(
        cidr="10.10.30.0/24", site_id=home.id, vlan_id=vlan_srv.id,
        gateway_ip="10.10.30.1", dhcp_start="10.10.30.150", dhcp_end="10.10.30.200",
        status="active", description="Homelab servers & services",
    )
    sub_iot = Subnet(
        cidr="10.10.40.0/24", site_id=home.id, vlan_id=vlan_iot.id,
        gateway_ip="10.10.40.1", dhcp_start="10.10.40.50", dhcp_end="10.10.40.200",
        status="active", description="Untrusted IoT devices",
    )
    db.add_all([sub_mgmt, sub_lan, sub_srv, sub_iot])
    db.flush()

    udm = Device(
        name="udm-pro", role="router", manufacturer="Ubiquiti", model="UDM Pro",
        site_id=home.id, rack_id=rack_main.id, rack_u_position=12, rack_u_height=1,
        management_url="https://10.10.10.1", notes="Primary firewall & gateway",
    )
    sw = Device(
        name="usw-24-poe", role="switch", manufacturer="Ubiquiti", model="USW-Pro-24-PoE",
        site_id=home.id, rack_id=rack_main.id, rack_u_position=10, rack_u_height=1,
        management_url="https://10.10.10.2", notes="Core L2/L3 PoE switch",
    )
    ap = Device(
        name="u6-pro-office", role="ap", manufacturer="Ubiquiti", model="U6 Pro",
        site_id=home.id, management_url="https://10.10.10.3", notes="Ceiling-mounted Wi-Fi 6 AP",
    )
    pve = Device(
        name="pve-01", role="server", manufacturer="Supermicro", model="SYS-5019S",
        site_id=home.id, rack_id=rack_main.id, rack_u_position=7, rack_u_height=2,
        management_url="https://10.10.30.10:8006", notes="Primary Proxmox VE hypervisor",
        status="Active", hardware_type="Server", os="Proxmox VE 8.3", hardware_tracked=True, hardware_sort_order=0,
    )
    nas = Device(
        name="truenas-01", role="nas", manufacturer="Fractal", model="Node 804",
        site_id=home.id, rack_id=rack_main.id, rack_u_position=1, rack_u_height=4,
        management_url="https://10.10.30.20", notes="6x12TB RAIDZ2 storage array",
        status="Active", hardware_type="NAS", os="TrueNAS SCALE 24.10", hardware_tracked=True, hardware_sort_order=1,
    )
    workstation = Device(
        name="dev-ws", role="workstation", manufacturer="Custom", model="Ryzen 9",
        site_id=home.id, notes="Primary desktop workstation",
        status="Active", hardware_type="Workstation", os="Windows 11 Pro", hardware_tracked=True, hardware_sort_order=2,
    )
    ha = Device(
        name="home-assistant", role="iot", manufacturer="Nabu Casa", model="VM",
        site_id=home.id, management_url="http://10.10.30.30:8123", notes="Home automation hub",
    )
    vps_gw = Device(
        name="vps-eu-01", role="server", manufacturer="Hetzner", model="CX22",
        site_id=vps.id, management_url="https://vps.example.com", notes="Public edge & WireGuard relay",
    )
    db.add_all([udm, sw, ap, pve, nas, workstation, ha, vps_gw])
    db.flush()

    vm_docker = Device(
        name="docker-01", role="vm", site_id=home.id, parent_device_id=pve.id,
        management_url="http://10.10.30.11:9000", notes="Core Docker & reverse proxy VM",
    )
    lxc_pihole = Device(
        name="pihole-01", role="lxc", site_id=home.id, parent_device_id=pve.id,
        management_url="http://10.10.30.12/admin", notes="Primary DNS & ad-blocker",
    )
    lxc_grafana = Device(
        name="monitoring-01", role="lxc", site_id=home.id, parent_device_id=pve.id,
        management_url="http://10.10.30.13:3000", notes="Prometheus + Grafana stack",
    )
    ha.parent_device_id = pve.id
    db.add_all([vm_docker, lxc_pihole, lxc_grafana])
    db.flush()

    ip_specs = [
        (sub_mgmt, "10.10.10.1", "static", "udm-pro.home.lan", "24:5a:4c:10:00:01", udm, "br0", "Gateway", "https://10.10.10.1"),
        (sub_mgmt, "10.10.10.2", "static", "usw-24-poe.home.lan", "24:5a:4c:10:00:02", sw, "mgmt", "Core switch", "https://10.10.10.2"),
        (sub_mgmt, "10.10.10.3", "static", "u6-pro.home.lan", "24:5a:4c:10:00:03", ap, "eth0", "Office AP", "https://10.10.10.3"),
        (sub_mgmt, "10.10.10.10", "static", "pve-ipmi.home.lan", "0c:c4:7a:11:22:33", pve, "ipmi", "BMC / IPMI", "https://10.10.10.10"),
        (sub_mgmt, "10.10.10.20", "reserved", "pdu-01.home.lan", "00:1a:2b:3c:4d:5e", None, None, "Future smart PDU", None),
        (sub_lan, "10.10.20.10", "static", "dev-ws.home.lan", "a8:a1:59:20:00:10", workstation, "enp5s0", "Main desk", None),
        (sub_lan, "10.10.20.101", "dhcp", "laptop-nick.home.lan", "f4:d4:88:20:01:01", None, "wlan0", "DHCP lease", None),
        (sub_srv, "10.10.30.10", "static", "pve-01.home.lan", "0c:c4:7a:30:00:10", pve, "vmbr0", "Proxmox VE", "https://10.10.30.10:8006"),
        (sub_srv, "10.10.30.11", "static", "docker-01.home.lan", "bc:24:11:30:00:11", vm_docker, "eth0", "Docker host", "http://10.10.30.11:9000"),
        (sub_srv, "10.10.30.12", "static", "pihole-01.home.lan", "bc:24:11:30:00:12", lxc_pihole, "eth0", "DNS", "http://10.10.30.12/admin"),
        (sub_srv, "10.10.30.13", "static", "monitoring-01.home.lan", "bc:24:11:30:00:13", lxc_grafana, "eth0", "Grafana", "http://10.10.30.13:3000"),
        (sub_srv, "10.10.30.20", "static", "truenas-01.home.lan", "d0:50:99:30:00:20", nas, "enp4s0", "TrueNAS 10G", "https://10.10.30.20"),
        (sub_srv, "10.10.30.30", "static", "ha.home.lan", "bc:24:11:30:00:30", ha, "eth0", "Home Assistant", "http://10.10.30.30:8123"),
        (sub_iot, "10.10.40.10", "static", "apple-tv.iot.lan", "aa:bb:cc:40:00:10", None, "eth0", "Living room", None),
        (sub_iot, "10.10.40.51", "dhcp", "esp-garage.iot.lan", "24:6f:28:40:00:51", None, "wlan0", "Garage sensor", None),
    ]
    created_ips: dict[str, IPAddress] = {}
    for sub, addr, status, host, mac, dev, iface, desc, access_url in ip_specs:
        parsed_ip = ipaddress.ip_address(addr)
        ip_obj = IPAddress(
            ip_address=addr,
            ip_int=_ip_int(addr) if parsed_ip.version == 4 else 0,
            ip_version=parsed_ip.version,
            ip_sort_key=make_ip_sort_key(parsed_ip),
            subnet_id=sub.id,
            status=status, hostname=host, mac_address=mac,
            device_id=dev.id if dev else None, interface_name=iface, access_url=access_url, description=desc,
        )
        db.add(ip_obj)
        db.flush()
        created_ips[addr] = ip_obj

    udm.primary_ip_id = created_ips["10.10.10.1"].id
    sw.primary_ip_id = created_ips["10.10.10.2"].id
    ap.primary_ip_id = created_ips["10.10.10.3"].id
    pve.primary_ip_id = created_ips["10.10.30.10"].id
    nas.primary_ip_id = created_ips["10.10.30.20"].id
    workstation.primary_ip_id = created_ips["10.10.20.10"].id
    vm_docker.primary_ip_id = created_ips["10.10.30.11"].id
    lxc_pihole.primary_ip_id = created_ips["10.10.30.12"].id
    lxc_grafana.primary_ip_id = created_ips["10.10.30.13"].id
    ha.primary_ip_id = created_ips["10.10.30.30"].id

    l1 = Link(source_device_id=udm.id, source_interface="sfp+1", target_device_id=sw.id, target_interface="sfp+1", link_type="fiber", speed="10G", untagged_vlan_id=vlan_mgmt.id, tagged_vlans=[vlan_lan, vlan_srv, vlan_iot])
    l2 = Link(source_device_id=sw.id, source_interface="port1", target_device_id=ap.id, target_interface="eth0", link_type="ethernet", speed="2.5G", untagged_vlan_id=vlan_mgmt.id, tagged_vlans=[vlan_lan, vlan_iot])
    l3 = Link(source_device_id=sw.id, source_interface="sfp+2", target_device_id=pve.id, target_interface="sfp0", link_type="fiber", speed="10G", tagged_vlans=[vlan_mgmt, vlan_srv])
    l4 = Link(source_device_id=sw.id, source_interface="port2", target_device_id=nas.id, target_interface="enp4s0", link_type="fiber", speed="10G", untagged_vlan_id=vlan_srv.id)
    l5 = Link(source_device_id=sw.id, source_interface="port5", target_device_id=workstation.id, target_interface="enp5s0", link_type="ethernet", speed="2.5G", untagged_vlan_id=vlan_lan.id)
    db.add_all([l1, l2, l3, l4, l5])

    w1 = WirelessSSID(ssid="CoreNet", security="WPA3", bands=["5GHz", "6GHz"], vlan_id=vlan_lan.id, site_id=home.id, broadcasting_aps=[ap], notes="Primary high-speed Wi-Fi")
    w2 = WirelessSSID(ssid="CoreNet-IoT", security="WPA2/WPA3", bands=["2.4GHz"], vlan_id=vlan_iot.id, site_id=home.id, broadcasting_aps=[ap], notes="Isolated smart home SSID")
    w3 = WirelessSSID(ssid="CoreNet-Mgmt", security="WPA3", bands=["5GHz"], vlan_id=vlan_mgmt.id, site_id=home.id, hidden=True, broadcasting_aps=[ap], notes="Hidden admin network")
    db.add_all([w1, w2, w3])

    vpn_wg = VPN(
        name="Home WireGuard", protocol="WireGuard", tunnel_subnet="10.99.0.0/24",
        endpoint="vpn.example.com:51820", listen_port=51820, gateway_device_id=udm.id,
        peers=[
            {"name": "nick-phone", "tunnel_ip": "10.99.0.2", "public_key": "wgPubKey...phone", "allowed_ips": "10.10.0.0/16"},
            {"name": "nick-laptop", "tunnel_ip": "10.99.0.3", "public_key": "wgPubKey...laptop", "allowed_ips": "10.10.0.0/16"},
            {"name": "vps-eu-01", "tunnel_ip": "10.99.0.10", "public_key": "wgPubKey...vps", "allowed_ips": "10.99.0.10/32"},
        ],
        notes="Remote admin access into homelab",
    )
    vpn_ts = VPN(
        name="Tailscale Mesh", protocol="Tailscale", tunnel_subnet="100.64.0.0/10",
        gateway_device_id=vm_docker.id,
        peers=[
            {"name": "docker-01", "tunnel_ip": "100.64.0.11", "public_key": "", "allowed_ips": "10.10.30.0/24"},
            {"name": "dev-ws", "tunnel_ip": "100.64.0.12", "public_key": "", "allowed_ips": "100.64.0.12/32"},
        ],
        notes="Mesh access for travel",
    )
    db.add_all([vpn_wg, vpn_ts])

    # Sample hardware components, storage drives, SMART snapshot, ledger & wishlist
    pve_cpu = DeviceComponent(device_id=pve.id, category="CPU", model_spec="Intel Xeon E-2236", summary="6C / 12T", sort_order=0)
    pve_ram = DeviceComponent(device_id=pve.id, category="RAM", model_spec="64GB DDR4 ECC UDIMM", summary="64GB ECC", quantity=2, sort_order=1)
    nas_ram = DeviceComponent(device_id=nas.id, category="RAM", model_spec="32GB DDR4 ECC", summary="32GB ECC", sort_order=0)
    db.add_all([pve_cpu, pve_ram, nas_ram])
    db.flush()

    tx_pve = Transaction(
        item_name="Supermicro SYS-5019S Barebone",
        category="Server / PC",
        quantity=1,
        cost=680.0,
        purchase_date="2025-06-15",
        vendor="eBay",
        status="Owned",
        description="1U hypervisor host",
        linked_device_id=pve.id,
        sort_order=0,
    )
    tx_ap = Transaction(
        item_name="Ubiquiti U6 Pro",
        category="Networking",
        quantity=1,
        cost=249.0,
        purchase_date="2025-08-02",
        vendor="Ubiquiti Store",
        status="Owned",
        description="Office ceiling AP",
        linked_device_id=ap.id,
        sort_order=1,
    )
    db.add_all([tx_pve, tx_ap])
    db.flush()

    db.add(TransactionSubitem(
        transaction_id=tx_pve.id,
        name="64GB DDR4 ECC Kit",
        category="RAM",
        quantity=2,
        status="Owned",
        linked_device_id=pve.id,
        linked_component_id=pve_ram.id,
        sort_order=0,
    ))

    drv_nvme = StorageDrive(
        name="PVE Boot NVMe",
        model="Samsung SSD 980 PRO 1TB",
        drive_type="NVMe SSD",
        interface="NVMe PCIe",
        capacity_gb=1000.0,
        capacity_label="1 TB",
        serial_number="S5GXNX0R000111",
        device_id=pve.id,
        status="In Use",
        description="Proxmox OS & VM pool",
    )
    drv_hdd = StorageDrive(
        name="NAS Parity Array #1",
        model="Seagate IronWolf 12TB",
        drive_type='3.5" HDD',
        interface="SATA III",
        capacity_gb=12000.0,
        capacity_label="12 TB",
        serial_number="ZA200001",
        device_id=nas.id,
        status="In Use",
        description="RAIDZ2 pool member",
    )
    db.add_all([drv_nvme, drv_hdd])
    db.flush()

    db.add(SmartSnapshot(
        drive_id=drv_nvme.id,
        health_status="PASSED",
        temperature_c=36.0,
        power_on_hours=3400,
        power_cycle_count=28,
        wear_level_pct=4.0,
        data_units_written_tb=14.2,
        raw_format="smartctl-json",
        raw_payload="{}",
        parsed_attributes=[{"id": "temperature", "name": "Temperature (°C)", "value": "36"}],
    ))

    db.add(WishlistItem(
        name="UniFi Pro Max 16 PoE",
        role="Core Switch",
        brand="Ubiquiti",
        model="USW-Pro-Max-16-PoE",
        estimated_cost=649.0,
        priority="High",
        status="Ready to Buy",
        url="https://store.ui.com",
        description="Upgrade core switching to 2.5GbE PoE++",
    ))

    log_change(db, "seed", "system", None, "Loaded sample homelab dataset")
    db.commit()

    return {
        "sites": 2,
        "racks": 1,
        "vlans": 4,
        "subnets": 4,
        "devices": 11,
        "ip_addresses": len(ip_specs),
        "links": 5,
        "wireless_ssids": 3,
        "vpns": 2,
    }
