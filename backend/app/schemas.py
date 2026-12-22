from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


SubnetStatus = Literal["active", "reserved", "planned"]
IPStatus = Literal["static", "dhcp", "reserved", "deprecated"]
DeviceRole = Literal[
    "router",
    "switch",
    "ap",
    "server",
    "vm",
    "lxc",
    "nas",
    "iot",
    "workstation",
    "other",
]
LinkType = Literal["ethernet", "fiber", "wireless", "vpn", "virtual"]
WirelessSecurity = Literal["WPA3", "WPA2/WPA3", "Open", "Captive Portal"]
VPNProtocol = Literal["WireGuard", "Tailscale", "OpenVPN", "IPsec"]


# --- Sites ---
class SiteBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    location: str | None = None
    description: str | None = None


class SiteCreate(SiteBase):
    pass


class SiteUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    location: str | None = None
    description: str | None = None


class SiteRead(SiteBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    created_at: datetime
    updated_at: datetime
    rack_count: int = 0
    vlan_count: int = 0
    subnet_count: int = 0
    device_count: int = 0


# --- Racks ---
class RackBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    site_id: int
    total_u_height: int = Field(default=42, ge=1, le=100)
    description: str | None = None


class RackCreate(RackBase):
    pass


class RackUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    site_id: int | None = None
    total_u_height: int | None = Field(default=None, ge=1, le=100)
    description: str | None = None


class RackRead(RackBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    site_name: str | None = None
    used_u: int = 0
    device_count: int = 0


# --- VLANs ---
class VLANBase(BaseModel):
    vlan_id: int = Field(..., ge=1, le=4094)
    name: str = Field(..., min_length=1, max_length=120)
    description: str | None = None
    site_id: int
    color: str = Field(default="#3b82f6", max_length=32)


class VLANCreate(VLANBase):
    pass


class VLANUpdate(BaseModel):
    vlan_id: int | None = Field(default=None, ge=1, le=4094)
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = None
    site_id: int | None = None
    color: str | None = Field(default=None, max_length=32)


class VLANRead(VLANBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    site_name: str | None = None
    subnet_count: int = 0


# --- Subnets ---
class SubnetBase(BaseModel):
    cidr: str = Field(..., min_length=7, max_length=64)
    site_id: int
    vlan_id: int | None = None
    gateway_ip: str | None = None
    dhcp_start: str | None = None
    dhcp_end: str | None = None
    status: SubnetStatus = "active"
    description: str | None = None


class SubnetCreate(SubnetBase):
    pass


class SubnetUpdate(BaseModel):
    cidr: str | None = Field(default=None, min_length=7, max_length=64)
    site_id: int | None = None
    vlan_id: int | None = None
    gateway_ip: str | None = None
    dhcp_start: str | None = None
    dhcp_end: str | None = None
    status: SubnetStatus | None = None
    description: str | None = None


class SubnetRead(SubnetBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    site_name: str | None = None
    vlan_name: str | None = None
    vlan_tag: int | None = None
    vlan_color: str | None = None
    total_usable: int = 0
    allocated_count: int = 0
    utilization_pct: float = 0.0
    next_available_ip: str | None = None
    network_address: str | None = None
    broadcast_address: str | None = None
    prefix_len: int = 0


class SubnetGridSlot(BaseModel):
    ip: str
    status: Literal["free", "static", "dhcp", "reserved", "deprecated", "gateway", "dhcp_pool", "network", "broadcast"]
    ip_record_id: int | None = None
    hostname: str | None = None
    mac_address: str | None = None
    device_id: int | None = None
    device_name: str | None = None
    interface_name: str | None = None
    access_url: str | None = None
    description: str | None = None


class SubnetGridResponse(BaseModel):
    subnet: SubnetRead
    page: int
    total_pages: int
    page_cidr: str
    slots: list[SubnetGridSlot]


# --- IP Addresses ---
class IPAddressBase(BaseModel):
    ip_address: str = Field(..., min_length=7, max_length=64)
    subnet_id: int
    status: IPStatus = "static"
    hostname: str | None = None
    mac_address: str | None = None
    device_id: int | None = None
    interface_name: str | None = None
    access_url: str | None = None
    description: str | None = None


class IPAddressCreate(IPAddressBase):
    pass


class IPAddressUpdate(BaseModel):
    ip_address: str | None = None
    subnet_id: int | None = None
    status: IPStatus | None = None
    hostname: str | None = None
    mac_address: str | None = None
    device_id: int | None = None
    interface_name: str | None = None
    access_url: str | None = None
    description: str | None = None


class IPAddressRead(IPAddressBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    ip_int: int
    subnet_cidr: str | None = None
    site_name: str | None = None
    device_name: str | None = None


# --- Devices ---
class DeviceBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    role: DeviceRole = "server"
    manufacturer: str | None = None
    model: str | None = None
    serial_number: str | None = None
    site_id: int
    rack_id: int | None = None
    rack_u_position: int | None = Field(default=None, ge=1)
    rack_u_height: int = Field(default=1, ge=1, le=60)
    primary_ip_id: int | None = None
    management_url: str | None = None
    parent_device_id: int | None = None
    notes: str | None = None


class DeviceCreate(DeviceBase):
    pass


class DeviceUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    role: DeviceRole | None = None
    manufacturer: str | None = None
    model: str | None = None
    serial_number: str | None = None
    site_id: int | None = None
    rack_id: int | None = None
    rack_u_position: int | None = Field(default=None, ge=1)
    rack_u_height: int | None = Field(default=None, ge=1, le=60)
    primary_ip_id: int | None = None
    management_url: str | None = None
    parent_device_id: int | None = None
    notes: str | None = None


class DeviceRead(DeviceBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    site_name: str | None = None
    rack_name: str | None = None
    primary_ip_address: str | None = None
    parent_device_name: str | None = None
    ip_count: int = 0
    child_count: int = 0


# --- Links ---
class LinkBase(BaseModel):
    source_device_id: int
    source_interface: str = ""
    target_device_id: int
    target_interface: str = ""
    link_type: LinkType = "ethernet"
    speed: str | None = None
    untagged_vlan_id: int | None = None
    tagged_vlan_ids: list[int] = Field(default_factory=list)
    notes: str | None = None


class LinkCreate(LinkBase):
    pass


class LinkUpdate(BaseModel):
    source_device_id: int | None = None
    source_interface: str | None = None
    target_device_id: int | None = None
    target_interface: str | None = None
    link_type: LinkType | None = None
    speed: str | None = None
    untagged_vlan_id: int | None = None
    tagged_vlan_ids: list[int] | None = None
    notes: str | None = None


class LinkRead(BaseModel):
    id: int
    source_device_id: int
    source_device_name: str | None = None
    source_interface: str
    target_device_id: int
    target_device_name: str | None = None
    target_interface: str
    link_type: LinkType
    speed: str | None = None
    untagged_vlan_id: int | None = None
    untagged_vlan_name: str | None = None
    tagged_vlan_ids: list[int] = Field(default_factory=list)
    tagged_vlan_tags: list[int] = Field(default_factory=list)
    notes: str | None = None


# --- Wireless SSIDs ---
class WirelessBase(BaseModel):
    ssid: str = Field(..., min_length=1, max_length=120)
    security: WirelessSecurity = "WPA2/WPA3"
    bands: list[str] = Field(default_factory=lambda: ["2.4GHz", "5GHz"])
    vlan_id: int | None = None
    site_id: int
    ap_device_ids: list[int] = Field(default_factory=list)
    hidden: bool = False
    notes: str | None = None


class WirelessCreate(WirelessBase):
    pass


class WirelessUpdate(BaseModel):
    ssid: str | None = Field(default=None, min_length=1, max_length=120)
    security: WirelessSecurity | None = None
    bands: list[str] | None = None
    vlan_id: int | None = None
    site_id: int | None = None
    ap_device_ids: list[int] | None = None
    hidden: bool | None = None
    notes: str | None = None


class WirelessRead(BaseModel):
    id: int
    ssid: str
    security: WirelessSecurity
    bands: list[str]
    vlan_id: int | None = None
    vlan_name: str | None = None
    vlan_tag: int | None = None
    site_id: int
    site_name: str | None = None
    ap_device_ids: list[int] = Field(default_factory=list)
    ap_device_names: list[str] = Field(default_factory=list)
    hidden: bool
    notes: str | None = None


# --- VPNs ---
class VPNPeer(BaseModel):
    name: str
    tunnel_ip: str | None = None
    public_key: str | None = None
    allowed_ips: str | None = None
    notes: str | None = None


class VPNBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    protocol: VPNProtocol = "WireGuard"
    tunnel_subnet: str | None = None
    endpoint: str | None = None
    listen_port: int | None = Field(default=None, ge=1, le=65535)
    gateway_device_id: int | None = None
    peers: list[VPNPeer] = Field(default_factory=list)
    notes: str | None = None


class VPNCreate(VPNBase):
    pass


class VPNUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    protocol: VPNProtocol | None = None
    tunnel_subnet: str | None = None
    endpoint: str | None = None
    listen_port: int | None = Field(default=None, ge=1, le=65535)
    gateway_device_id: int | None = None
    peers: list[VPNPeer] | None = None
    notes: str | None = None


class VPNRead(VPNBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    gateway_device_name: str | None = None


# --- Dashboard / Audit / Search ---
class AuditLogRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    action: str
    entity_type: str
    entity_id: int | None = None
    summary: str
    created_at: datetime


class DashboardResponse(BaseModel):
    total_sites: int
    total_racks: int
    total_vlans: int
    total_subnets: int
    total_ips: int
    total_devices: int
    total_links: int
    total_ssids: int
    total_vpns: int
    subnets: list[SubnetRead]
    recent_changes: list[AuditLogRead]


class SearchResultItem(BaseModel):
    entity_type: str
    id: int
    title: str
    subtitle: str
    href: str


class SearchResponse(BaseModel):
    query: str
    results: list[SearchResultItem]


# --- Topology ---
class LayoutNodePosition(BaseModel):
    node_id: str
    x: float
    y: float


class TopologyLayoutSave(BaseModel):
    mode: Literal["physical", "logical"]
    scope_key: str
    positions: list[LayoutNodePosition]


class TopologyResponse(BaseModel):
    mode: Literal["physical", "logical"]
    scope_key: str
    has_saved_layout: bool
    nodes: list[dict[str, Any]]
    edges: list[dict[str, Any]]


# --- Backup ---
class BackupPayload(BaseModel):
    schema_version: str = "1"
    exported_at: str | None = None
    data: dict[str, list[dict[str, Any]]]


# --- Auth & Users ---
UserRole = Literal["admin", "editor", "viewer"]


class AuthStatusResponse(BaseModel):
    auth_enabled: bool
    needs_setup: bool


class SetupRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=64)
    password: str = Field(..., min_length=8, max_length=200)
    email: str | None = Field(default=None, max_length=255)
    full_name: str | None = Field(default=None, max_length=120)


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=64)
    password: str = Field(..., min_length=1, max_length=200)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=200)
    new_password: str = Field(..., min_length=8, max_length=200)


class UserCreate(BaseModel):
    username: str = Field(..., min_length=3, max_length=64)
    password: str = Field(..., min_length=8, max_length=200)
    email: str | None = Field(default=None, max_length=255)
    full_name: str | None = Field(default=None, max_length=120)
    role: UserRole = "viewer"
    is_active: bool = True


class UserUpdate(BaseModel):
    email: str | None = Field(default=None, max_length=255)
    full_name: str | None = Field(default=None, max_length=120)
    role: UserRole | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=8, max_length=200)


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    username: str
    email: str | None = None
    full_name: str | None = None
    role: UserRole
    is_active: bool
    last_login_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserRead

