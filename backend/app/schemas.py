from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


SubnetStatus = Literal["active", "reserved", "planned"]
IPStatus = Literal["static", "dhcp", "reserved", "deprecated"]
DeviceRole = str
LinkType = str
WirelessSecurity = str
VPNProtocol = str
CustomFields = dict[str, str]


# --- Sites ---
class SiteBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    location: str | None = None
    description: str | None = None
    custom_fields: CustomFields = Field(default_factory=dict)


class SiteCreate(SiteBase):
    pass


class SiteUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    location: str | None = None
    description: str | None = None
    custom_fields: CustomFields | None = None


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
    custom_fields: CustomFields = Field(default_factory=dict)


class RackCreate(RackBase):
    pass


class RackUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    site_id: int | None = None
    total_u_height: int | None = Field(default=None, ge=1, le=100)
    description: str | None = None
    custom_fields: CustomFields | None = None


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
    custom_fields: CustomFields = Field(default_factory=dict)


class VLANCreate(VLANBase):
    pass


class VLANUpdate(BaseModel):
    vlan_id: int | None = Field(default=None, ge=1, le=4094)
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = None
    site_id: int | None = None
    color: str | None = Field(default=None, max_length=32)
    custom_fields: CustomFields | None = None


class VLANRead(VLANBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    site_name: str | None = None
    subnet_count: int = 0


# --- Subnets ---
class SubnetBase(BaseModel):
    cidr: str = Field(..., min_length=3, max_length=64)
    site_id: int
    vlan_id: int | None = None
    gateway_ip: str | None = None
    dhcp_start: str | None = None
    dhcp_end: str | None = None
    status: SubnetStatus = "active"
    description: str | None = None
    custom_fields: CustomFields = Field(default_factory=dict)


class SubnetCreate(SubnetBase):
    pass


class SubnetUpdate(BaseModel):
    cidr: str | None = Field(default=None, min_length=3, max_length=64)
    site_id: int | None = None
    vlan_id: int | None = None
    gateway_ip: str | None = None
    dhcp_start: str | None = None
    dhcp_end: str | None = None
    status: SubnetStatus | None = None
    description: str | None = None
    custom_fields: CustomFields | None = None


class SubnetRead(SubnetBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    ip_version: Literal[4, 6] = 4
    site_name: str | None = None
    vlan_name: str | None = None
    vlan_tag: int | None = None
    vlan_color: str | None = None
    total_usable: int = 0
    total_usable_display: str = "0"
    supports_grid: bool = True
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
    supports_grid: bool = True
    page: int
    total_pages: int
    page_cidr: str
    slots: list[SubnetGridSlot]
    allocated_ips: list[SubnetGridSlot] = Field(default_factory=list)


# --- IP Addresses ---
class IPAddressBase(BaseModel):
    ip_address: str = Field(..., min_length=2, max_length=64)
    subnet_id: int
    status: IPStatus = "static"
    hostname: str | None = None
    mac_address: str | None = None
    device_id: int | None = None
    interface_name: str | None = None
    access_url: str | None = None
    description: str | None = None
    custom_fields: CustomFields = Field(default_factory=dict)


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
    custom_fields: CustomFields | None = None


class IPAddressRead(IPAddressBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    ip_int: int
    ip_version: Literal[4, 6] = 4
    subnet_cidr: str | None = None
    site_name: str | None = None
    device_name: str | None = None


# --- Device Roles ---
class DeviceRoleOptionBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)


class DeviceRoleOptionCreate(DeviceRoleOptionBase):
    pass


class DeviceRoleOptionUpdate(DeviceRoleOptionBase):
    pass


class DeviceRoleOptionRead(DeviceRoleOptionBase):
    model_config = ConfigDict(from_attributes=True)
    id: int


# --- Generic Dropdown Options ---
OptionCategory = Literal[
    "link_type",
    "wireless_security",
    "vpn_protocol",
    "hardware_type",
    "device_status",
    "component_category",
    "drive_type",
    "drive_interface",
    "drive_status",
    "purchase_category",
    "purchase_status",
    "wishlist_role",
    "wishlist_status",
]
LineStyle = Literal["solid", "dashed", "dotted", "long-dash"]


class OptionItemCreate(BaseModel):
    category: OptionCategory
    name: str = Field(..., min_length=1, max_length=64)
    color: str | None = Field(default=None, max_length=32)
    line_style: LineStyle | None = None
    sort_order: int = 0


class OptionItemUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=64)
    color: str | None = Field(default=None, max_length=32)
    line_style: LineStyle | None = None
    sort_order: int | None = None


class OptionItemRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    category: OptionCategory
    name: str
    color: str | None = None
    line_style: LineStyle | None = None
    sort_order: int = 0


# --- Devices ---
class DeviceBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    role: DeviceRole = Field(default="server", min_length=1, max_length=64)
    manufacturer: str | None = None
    model: str | None = None
    serial_number: str | None = None
    mac_address: str | None = Field(default=None, max_length=64)
    site_id: int
    rack_id: int | None = None
    rack_u_position: int | None = Field(default=None, ge=1)
    rack_u_height: int = Field(default=1, ge=1, le=60)
    primary_ip_id: int | None = None
    management_url: str | None = None
    parent_device_id: int | None = None
    color: str | None = Field(default=None, max_length=32)
    notes: str | None = None
    custom_fields: CustomFields = Field(default_factory=dict)
    status: str = Field(default="Active", max_length=32)
    hardware_type: str | None = Field(default=None, max_length=64)
    os: str | None = Field(default=None, max_length=120)
    location: str | None = Field(default=None, max_length=255)
    hardware_tracked: bool = False
    hardware_sort_order: int = 0


class DeviceCreate(DeviceBase):
    pass


class DeviceUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    role: DeviceRole | None = Field(default=None, min_length=1, max_length=64)
    manufacturer: str | None = None
    model: str | None = None
    serial_number: str | None = None
    mac_address: str | None = Field(default=None, max_length=64)
    site_id: int | None = None
    rack_id: int | None = None
    rack_u_position: int | None = Field(default=None, ge=1)
    rack_u_height: int | None = Field(default=None, ge=1, le=60)
    primary_ip_id: int | None = None
    management_url: str | None = None
    parent_device_id: int | None = None
    color: str | None = Field(default=None, max_length=32)
    notes: str | None = None
    custom_fields: CustomFields | None = None
    status: str | None = Field(default=None, max_length=32)
    hardware_type: str | None = Field(default=None, max_length=64)
    os: str | None = Field(default=None, max_length=120)
    location: str | None = Field(default=None, max_length=255)
    hardware_tracked: bool | None = None
    hardware_sort_order: int | None = None


class DeviceRead(DeviceBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    site_name: str | None = None
    rack_name: str | None = None
    primary_ip_address: str | None = None
    parent_device_name: str | None = None
    ip_count: int = 0
    child_count: int = 0
    component_count: int = 0
    drive_count: int = 0
    total_linked_cost: float = 0.0


# --- Links ---
HandlePosition = Literal["top", "right", "bottom", "left"]


class LinkBase(BaseModel):
    source_device_id: int
    source_interface: str = ""
    source_handle: HandlePosition | None = None
    target_device_id: int
    target_interface: str = ""
    target_handle: HandlePosition | None = None
    link_type: LinkType = Field(default="ethernet", min_length=1, max_length=64)
    speed: str | None = None
    untagged_vlan_id: int | None = None
    tagged_vlan_ids: list[int] = Field(default_factory=list)
    notes: str | None = None
    custom_fields: CustomFields = Field(default_factory=dict)


class LinkCreate(LinkBase):
    pass


class LinkUpdate(BaseModel):
    source_device_id: int | None = None
    source_interface: str | None = None
    source_handle: HandlePosition | None = None
    target_device_id: int | None = None
    target_interface: str | None = None
    target_handle: HandlePosition | None = None
    link_type: LinkType | None = Field(default=None, min_length=1, max_length=64)
    speed: str | None = None
    untagged_vlan_id: int | None = None
    tagged_vlan_ids: list[int] | None = None
    notes: str | None = None
    custom_fields: CustomFields | None = None


class LinkRead(BaseModel):
    id: int
    source_device_id: int
    source_device_name: str | None = None
    source_interface: str
    source_handle: HandlePosition | None = None
    target_device_id: int
    target_device_name: str | None = None
    target_interface: str
    target_handle: HandlePosition | None = None
    link_type: LinkType
    speed: str | None = None
    untagged_vlan_id: int | None = None
    untagged_vlan_name: str | None = None
    tagged_vlan_ids: list[int] = Field(default_factory=list)
    tagged_vlan_tags: list[int] = Field(default_factory=list)
    notes: str | None = None
    custom_fields: CustomFields = Field(default_factory=dict)


# --- Wireless SSIDs ---
class WirelessBase(BaseModel):
    ssid: str = Field(..., min_length=1, max_length=120)
    security: WirelessSecurity = Field(default="WPA2/WPA3", min_length=1, max_length=64)
    bands: list[str] = Field(default_factory=lambda: ["2.4GHz", "5GHz"])
    vlan_id: int | None = None
    site_id: int
    ap_device_ids: list[int] = Field(default_factory=list)
    hidden: bool = False
    notes: str | None = None
    custom_fields: CustomFields = Field(default_factory=dict)


class WirelessCreate(WirelessBase):
    pass


class WirelessUpdate(BaseModel):
    ssid: str | None = Field(default=None, min_length=1, max_length=120)
    security: WirelessSecurity | None = Field(default=None, min_length=1, max_length=64)
    bands: list[str] | None = None
    vlan_id: int | None = None
    site_id: int | None = None
    ap_device_ids: list[int] | None = None
    hidden: bool | None = None
    notes: str | None = None
    custom_fields: CustomFields | None = None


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
    custom_fields: CustomFields = Field(default_factory=dict)


# --- VPNs ---
class VPNPeer(BaseModel):
    name: str
    tunnel_ip: str | None = None
    public_key: str | None = None
    allowed_ips: str | None = None
    notes: str | None = None


class VPNBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    protocol: VPNProtocol = Field(default="WireGuard", min_length=1, max_length=64)
    tunnel_subnet: str | None = None
    endpoint: str | None = None
    listen_port: int | None = Field(default=None, ge=1, le=65535)
    gateway_device_id: int | None = None
    peers: list[VPNPeer] = Field(default_factory=list)
    notes: str | None = None
    custom_fields: CustomFields = Field(default_factory=dict)


class VPNCreate(VPNBase):
    pass


class VPNUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    protocol: VPNProtocol | None = Field(default=None, min_length=1, max_length=64)
    tunnel_subnet: str | None = None
    endpoint: str | None = None
    listen_port: int | None = Field(default=None, ge=1, le=65535)
    gateway_device_id: int | None = None
    peers: list[VPNPeer] | None = None
    notes: str | None = None
    custom_fields: CustomFields | None = None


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


class StorageBreakdownItem(BaseModel):
    drive_type: str
    count: int
    capacity_gb: float


class DashboardHardwareSummary(BaseModel):
    tracked_devices: int = 0
    active_devices: int = 0
    total_components: int = 0
    total_drives: int = 0
    total_capacity_gb: float = 0.0
    drives_in_use: int = 0
    drives_spare: int = 0
    storage_by_type: list[StorageBreakdownItem] = Field(default_factory=list)
    health_counts: dict[str, int] = Field(
        default_factory=lambda: {"PASSED": 0, "WARNING": 0, "FAILED": 0, "UNKNOWN": 0}
    )
    total_transactions: int = 0
    total_spent: float = 0.0
    total_sold: float = 0.0
    net_cost: float = 0.0
    wishlist_count: int = 0
    wishlist_active_budget: float = 0.0
    wishlist_high_priority: int = 0
    currency_symbol: str = "$"
    currency_code: str = "AUD"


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
    hardware_summary: DashboardHardwareSummary = Field(default_factory=DashboardHardwareSummary)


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
TopologyMode = Literal["physical", "logical", "rack", "site"]
LayoutDirection = Literal["DOWN", "RIGHT", "COMPACT"]
AnnotationKind = Literal["zone", "note"]


class LayoutNodePosition(BaseModel):
    node_id: str
    x: float
    y: float
    width: float | None = Field(default=None, ge=40.0, le=3000.0)
    height: float | None = Field(default=None, ge=40.0, le=3000.0)


class TopologyLayoutSave(BaseModel):
    mode: TopologyMode
    scope_key: str
    positions: list[LayoutNodePosition]


class TopologyAnnotationBase(BaseModel):
    view_mode: TopologyMode = "physical"
    scope_key: str = "site=all:vlan=all:role=all"
    kind: AnnotationKind = "zone"
    label: str = Field(..., min_length=1, max_length=120)
    text: str | None = None
    color: str = Field(default="#6366f1", max_length=32)
    x: float = 0.0
    y: float = 0.0
    width: float = Field(default=280.0, ge=80.0, le=3000.0)
    height: float = Field(default=180.0, ge=60.0, le=3000.0)


class TopologyAnnotationCreate(TopologyAnnotationBase):
    pass


class TopologyAnnotationUpdate(BaseModel):
    label: str | None = Field(default=None, min_length=1, max_length=120)
    text: str | None = None
    color: str | None = Field(default=None, max_length=32)
    x: float | None = None
    y: float | None = None
    width: float | None = Field(default=None, ge=80.0, le=3000.0)
    height: float | None = Field(default=None, ge=60.0, le=3000.0)


class TopologyAnnotationRead(TopologyAnnotationBase):
    model_config = ConfigDict(from_attributes=True)
    id: int


class TopologyViewBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    description: str | None = None
    view_mode: TopologyMode = "physical"
    layout_direction: LayoutDirection = "DOWN"
    filters: dict[str, Any] = Field(default_factory=dict)
    positions: dict[str, dict[str, float]] = Field(default_factory=dict)
    annotations: list[dict[str, Any]] = Field(default_factory=list)


class TopologyViewCreate(TopologyViewBase):
    pass


class TopologyViewUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = None
    view_mode: TopologyMode | None = None
    layout_direction: LayoutDirection | None = None
    filters: dict[str, Any] | None = None
    positions: dict[str, dict[str, float]] | None = None
    annotations: list[dict[str, Any]] | None = None


class TopologyViewRead(TopologyViewBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    created_at: datetime
    updated_at: datetime


class TopologyResponse(BaseModel):
    mode: TopologyMode
    scope_key: str
    has_saved_layout: bool
    nodes: list[dict[str, Any]]
    edges: list[dict[str, Any]]
    annotations: list[TopologyAnnotationRead] = Field(default_factory=list)


# --- Backup ---
class BackupPayload(BaseModel):
    schema_version: str = "1"
    exported_at: str | None = None
    data: dict[str, list[dict[str, Any]]]


# --- Auth & Users ---
UserRole = Literal["admin", "user"]


class AuthStatusResponse(BaseModel):
    auth_enabled: bool
    needs_setup: bool
    allow_registration: bool = False


class SetupRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=64)
    password: str = Field(..., min_length=8, max_length=200)
    email: str | None = Field(default=None, max_length=255)
    full_name: str | None = Field(default=None, max_length=120)


class RegisterRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=64)
    password: str = Field(..., min_length=8, max_length=200)
    email: str | None = Field(default=None, max_length=255)
    full_name: str | None = Field(default=None, max_length=120)
    seed_mode: Literal["clean", "demo"] = "clean"


class ProfileUpdateRequest(BaseModel):
    email: str | None = Field(default=None, max_length=255)
    full_name: str | None = Field(default=None, max_length=120)


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=64)
    password: str = Field(..., min_length=1, max_length=200)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=200)
    new_password: str = Field(..., min_length=8, max_length=200)


class AdminResetPasswordRequest(BaseModel):
    new_password: str = Field(..., min_length=8, max_length=200)


class WorkspaceResetRequest(BaseModel):
    mode: Literal["clean", "demo"] = "clean"
    create_pre_snapshot: bool = True


class RegistrationSettingsPayload(BaseModel):
    allow_registration: bool


class UserCreate(BaseModel):
    username: str = Field(..., min_length=3, max_length=64)
    password: str = Field(..., min_length=8, max_length=200)
    email: str | None = Field(default=None, max_length=255)
    full_name: str | None = Field(default=None, max_length=120)
    role: UserRole = "user"
    is_active: bool = True
    seed_mode: Literal["clean", "demo"] = "clean"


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
    workspace_key: str = ""
    last_login_at: datetime | None = None
    created_at: datetime
    updated_at: datetime

    @field_validator("role", mode="before")
    @classmethod
    def _normalize_role(cls, value: Any) -> str:
        return "admin" if value == "admin" else "user"


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserRead


# --- Hardware Components, Storage/SMART, Ledger & Wishlist ---
class LinkedDriveRef(BaseModel):
    id: int
    name: str


class LinkedTxSummary(BaseModel):
    id: int
    item_name: str
    cost: float
    quantity: int
    sold_price: float | None = None
    purchase_date: str = ""
    vendor: str = ""
    status: str = "Owned"
    linked_device_id: int | None = None
    linked_component_id: int | None = None


class LinkedSubitemSummary(BaseModel):
    id: int
    transaction_id: int
    name: str
    category: str
    quantity: int
    status: str = "Owned"
    linked_device_id: int | None = None
    linked_component_id: int | None = None
    bundle_name: str = ""
    bundle_cost: float = 0.0
    purchase_date: str = ""
    vendor: str = ""


class ReorderRequest(BaseModel):
    ordered_ids: list[int] = Field(default_factory=list)


class DeviceComponentCreate(BaseModel):
    category: str = Field(..., min_length=1, max_length=64)
    model_spec: str = Field(default="", max_length=255)
    summary: str = Field(default="", max_length=255)
    quantity: int = Field(default=1, ge=1)
    custom_fields: CustomFields = Field(default_factory=dict)
    linked_transaction_ids: list[int] | None = None
    linked_subitem_ids: list[int] | None = None


class DeviceComponentUpdate(BaseModel):
    category: str | None = Field(default=None, min_length=1, max_length=64)
    model_spec: str | None = Field(default=None, max_length=255)
    summary: str | None = Field(default=None, max_length=255)
    quantity: int | None = Field(default=None, ge=1)
    custom_fields: CustomFields | None = None
    linked_transaction_ids: list[int] | None = None
    linked_subitem_ids: list[int] | None = None


class DeviceComponentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    device_id: int
    category: str
    model_spec: str = ""
    summary: str = ""
    quantity: int = 1
    custom_fields: CustomFields = Field(default_factory=dict)
    sort_order: int = 0
    created_at: datetime
    updated_at: datetime
    linked_transactions: list[LinkedTxSummary] = Field(default_factory=list)
    linked_subitems: list[LinkedSubitemSummary] = Field(default_factory=list)


class SmartAttribute(BaseModel):
    id: str
    name: str
    value: str
    raw: str | None = None


class SmartSnapshotRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    drive_id: int
    recorded_at: datetime
    health_status: str = "UNKNOWN"
    temperature_c: float | None = None
    power_on_hours: int | None = None
    power_cycle_count: int | None = None
    wear_level_pct: float | None = None
    reallocated_sectors: int | None = None
    pending_sectors: int | None = None
    data_units_written_tb: float | None = None
    raw_format: str = "unknown"
    raw_payload: str = ""
    parsed_attributes: list[SmartAttribute] = Field(default_factory=list)


class SmartInspectRequest(BaseModel):
    raw_payload: str = Field(..., min_length=1)
    drive_id: int | None = None


class SmartInspectCandidate(BaseModel):
    index: int
    model: str | None = None
    serial_number: str | None = None
    capacity_gb: float | None = None
    health_status: str = "UNKNOWN"
    temperature_c: float | None = None
    power_on_hours: int | None = None
    raw_format: str = "unknown"


class SmartInspectResponse(BaseModel):
    count: int
    recommended_index: int
    candidates: list[SmartInspectCandidate] = Field(default_factory=list)


class SmartImportRequest(BaseModel):
    raw_payload: str = Field(..., min_length=1)
    auto_fill: bool = True
    drive_index: int | None = None


class StorageDriveBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    model: str = Field(default="", max_length=160)
    drive_type: str = Field(default="NVMe SSD", max_length=64)
    interface: str = Field(default="NVMe PCIe", max_length=64)
    capacity_gb: float = Field(default=0.0, ge=0.0)
    capacity_label: str = Field(default="", max_length=64)
    serial_number: str = Field(default="", max_length=120)
    device_id: int | None = None
    linked_transaction_id: int | None = None
    linked_subitem_id: int | None = None
    status: str = Field(default="In Use", max_length=32)
    description: str = ""
    custom_fields: CustomFields = Field(default_factory=dict)


class StorageDriveCreate(StorageDriveBase):
    pass


class StorageDriveUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    model: str | None = Field(default=None, max_length=160)
    drive_type: str | None = Field(default=None, max_length=64)
    interface: str | None = Field(default=None, max_length=64)
    capacity_gb: float | None = Field(default=None, ge=0.0)
    capacity_label: str | None = Field(default=None, max_length=64)
    serial_number: str | None = Field(default=None, max_length=120)
    device_id: int | None = None
    linked_transaction_id: int | None = None
    linked_subitem_id: int | None = None
    status: str | None = Field(default=None, max_length=32)
    description: str | None = None
    custom_fields: CustomFields | None = None


class StorageDriveRead(StorageDriveBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    created_at: datetime
    updated_at: datetime
    device_name: str | None = None
    linked_transaction_name: str | None = None
    linked_transaction_cost: float | None = None
    linked_transaction_date: str | None = None
    linked_subitem_name: str | None = None
    latest_smart: SmartSnapshotRead | None = None


class StorageDriveSummary(BaseModel):
    id: int
    name: str
    model: str = ""
    drive_type: str = "NVMe SSD"
    capacity_gb: float = 0.0
    capacity_label: str = ""
    status: str = "In Use"
    latest_health: str = "UNKNOWN"
    latest_temp_c: float | None = None


class HardwareDeviceRead(DeviceRead):
    components: list[DeviceComponentRead] = Field(default_factory=list)
    assigned_drives: list[StorageDriveSummary] = Field(default_factory=list)
    linked_transactions: list[LinkedTxSummary] = Field(default_factory=list)
    linked_subitems: list[LinkedSubitemSummary] = Field(default_factory=list)


class TransactionSubitemInput(BaseModel):
    id: int | None = None
    name: str = Field(..., min_length=1, max_length=255)
    category: str = Field(default="CPU", max_length=64)
    quantity: int = Field(default=1, ge=1)
    sold_price: float | None = None
    sold_date: str = Field(default="", max_length=32)
    buyer_notes: str = ""
    status: str | None = Field(default=None, max_length=32)
    linked_device_id: int | None = None
    linked_component_id: int | None = None


class TransactionSubitemUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    category: str | None = Field(default=None, max_length=64)
    quantity: int | None = Field(default=None, ge=1)
    sold_price: float | None = None
    sold_date: str | None = Field(default=None, max_length=32)
    buyer_notes: str | None = None
    status: str | None = Field(default=None, max_length=32)
    linked_device_id: int | None = None
    linked_component_id: int | None = None


class TransactionSubitemRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    transaction_id: int
    name: str
    category: str = "CPU"
    quantity: int = 1
    sold_price: float | None = None
    sold_date: str = ""
    buyer_notes: str = ""
    status: str = "Owned"
    linked_device_id: int | None = None
    linked_component_id: int | None = None
    linked_device_name: str | None = None
    linked_component_category: str | None = None
    linked_component_spec: str | None = None
    linked_drives: list[LinkedDriveRef] = Field(default_factory=list)
    sort_order: int = 0
    created_at: datetime
    updated_at: datetime


class TransactionCreate(BaseModel):
    item_name: str = Field(..., min_length=1, max_length=255)
    category: str = Field(default="Server / PC", max_length=64)
    quantity: int = Field(default=1, ge=1)
    cost: float = 0.0
    sold_price: float | None = None
    purchase_date: str = Field(default="", max_length=32)
    sold_date: str = Field(default="", max_length=32)
    vendor: str = Field(default="", max_length=120)
    status: str | None = Field(default=None, max_length=32)
    description: str = ""
    linked_device_id: int | None = None
    linked_component_id: int | None = None
    custom_fields: CustomFields = Field(default_factory=dict)
    subitems: list[TransactionSubitemInput] = Field(default_factory=list)


class TransactionUpdate(BaseModel):
    item_name: str | None = Field(default=None, min_length=1, max_length=255)
    category: str | None = Field(default=None, max_length=64)
    quantity: int | None = Field(default=None, ge=1)
    cost: float | None = None
    sold_price: float | None = None
    purchase_date: str | None = Field(default=None, max_length=32)
    sold_date: str | None = Field(default=None, max_length=32)
    vendor: str | None = Field(default=None, max_length=120)
    status: str | None = Field(default=None, max_length=32)
    description: str | None = None
    linked_device_id: int | None = None
    linked_component_id: int | None = None
    custom_fields: CustomFields | None = None
    subitems: list[TransactionSubitemInput] | None = None


class TransactionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    item_name: str
    category: str = "Server / PC"
    quantity: int = 1
    cost: float = 0.0
    sold_price: float | None = None
    purchase_date: str = ""
    sold_date: str = ""
    vendor: str = ""
    status: str = "Owned"
    description: str = ""
    linked_device_id: int | None = None
    linked_component_id: int | None = None
    linked_device_name: str | None = None
    linked_component_category: str | None = None
    linked_component_spec: str | None = None
    custom_fields: CustomFields = Field(default_factory=dict)
    sort_order: int = 0
    created_at: datetime
    updated_at: datetime
    linked_drives: list[LinkedDriveRef] = Field(default_factory=list)
    subitems: list[TransactionSubitemRead] = Field(default_factory=list)
    subitems_sold_total: float = 0.0
    effective_sold_price: float | None = None


class WishlistItemBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    role: str = Field(default="Storage", max_length=64)
    brand: str = Field(default="", max_length=120)
    model: str = Field(default="", max_length=120)
    estimated_cost: float | None = None
    priority: Literal["High", "Medium", "Low"] = "Medium"
    status: str = Field(default="Researching", max_length=32)
    url: str = Field(default="", max_length=500)
    description: str = ""
    custom_fields: CustomFields = Field(default_factory=dict)


class WishlistItemCreate(WishlistItemBase):
    pass


class WishlistItemUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    role: str | None = Field(default=None, max_length=64)
    brand: str | None = Field(default=None, max_length=120)
    model: str | None = Field(default=None, max_length=120)
    estimated_cost: float | None = None
    priority: Literal["High", "Medium", "Low"] | None = None
    status: str | None = Field(default=None, max_length=32)
    url: str | None = Field(default=None, max_length=500)
    description: str | None = None
    custom_fields: CustomFields | None = None


class WishlistItemRead(WishlistItemBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    created_at: datetime
    updated_at: datetime


class WishlistPurchaseRequest(BaseModel):
    actual_cost: float | None = None
    purchase_date: str | None = Field(default=None, max_length=32)
    vendor: str = Field(default="", max_length=120)
    linked_device_id: int | None = None


class WishlistPurchaseResponse(BaseModel):
    wishlist_item: WishlistItemRead
    transaction: TransactionRead


class CustomFieldDefCreate(BaseModel):
    entity_type: Literal["device", "component", "transaction", "drive", "wishlist"]
    field_name: str = Field(..., min_length=1, max_length=64)
    field_type: Literal["text", "number", "url", "date"] = "text"
    unit: str = Field(default="", max_length=32)


class CustomFieldDefUpdate(BaseModel):
    field_name: str | None = Field(default=None, min_length=1, max_length=64)
    field_type: Literal["text", "number", "url", "date"] | None = None
    unit: str | None = Field(default=None, max_length=32)


class CustomFieldDefRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    entity_type: str
    field_name: str
    field_type: str
    unit: str = ""
    sort_order: int = 0
    created_at: datetime


# --- Hardware Tracker Migration Wizard ---
class HTNodeMatchCandidate(BaseModel):
    device_id: int
    name: str
    role: str
    primary_ip: str | None = None
    model: str | None = None
    score: int
    reason: str


class HTNodePreview(BaseModel):
    ht_id: str
    name: str
    node_role: str = ""
    node_type: str = "Server"
    status: str = "Active"
    ip_address: str = ""
    os: str = ""
    location: str = ""
    component_count: int = 0
    drive_count: int = 0
    linked_tx_count: int = 0
    confidence: Literal["high", "medium", "low", "none"] = "none"
    suggested_action: Literal["merge", "create", "skip"] = "create"
    suggested_device_id: int | None = None
    suggest_backfill_model: bool = False
    match_reason: str = ""
    candidates: list[HTNodeMatchCandidate] = Field(default_factory=list)


class HTUnlinkedTxPreview(BaseModel):
    ht_id: str
    item_name: str
    category: str = ""
    cost: float = 0.0
    purchase_date: str = ""
    vendor: str = ""
    status: str = "Owned"
    suggested_device_id: int | None = None
    suggested_device_name: str | None = None
    confidence: Literal["high", "medium", "low", "none"] = "none"
    match_reason: str = ""
    is_duplicate: bool = False


class HTUnlinkedDrivePreview(BaseModel):
    ht_id: str
    name: str
    model: str = ""
    drive_type: str = ""
    capacity_label: str = ""
    serial_number: str = ""
    status: str = "In Use"
    suggested_device_id: int | None = None
    suggested_device_name: str | None = None
    confidence: Literal["high", "medium", "low", "none"] = "none"
    match_reason: str = ""
    is_duplicate: bool = False


class HTCoreDeviceOption(BaseModel):
    id: int
    name: str
    role: str
    site_id: int
    site_name: str | None = None
    primary_ip: str | None = None
    manufacturer: str | None = None
    model: str | None = None


class HTImportPreviewResponse(BaseModel):
    counts: dict[str, int] = Field(default_factory=dict)
    node_previews: list[HTNodePreview] = Field(default_factory=list)
    unlinked_tx_previews: list[HTUnlinkedTxPreview] = Field(default_factory=list)
    unlinked_drive_previews: list[HTUnlinkedDrivePreview] = Field(default_factory=list)
    duplicate_wishlist_ids: list[str] = Field(default_factory=list)
    physical_devices: list[HTCoreDeviceOption] = Field(default_factory=list)
    default_site_id: int | None = None


class HTNodeMappingDecision(BaseModel):
    ht_id: str
    action: Literal["merge", "create", "skip"] = "create"
    target_device_id: int | None = None
    site_id: int | None = None
    role: str | None = None
    backfill_model: bool = False


class HTDeviceLinkDecision(BaseModel):
    ht_id: str
    target_device_id: int | None = None
    backfill_model: bool = False
    skip: bool = False


class HTImportCommitRequest(BaseModel):
    payload: dict[str, Any]
    node_mappings: list[HTNodeMappingDecision] = Field(default_factory=list)
    unlinked_tx_links: list[HTDeviceLinkDecision] = Field(default_factory=list)
    unlinked_drive_links: list[HTDeviceLinkDecision] = Field(default_factory=list)
    skip_duplicate_wishlist_ids: list[str] = Field(default_factory=list)
    import_options: bool = True
    import_field_defs: bool = True
    import_settings: bool = True


class HTImportCommitResponse(BaseModel):
    status: str = "ok"
    pre_import_snapshot: str
    imported: dict[str, int] = Field(default_factory=dict)

