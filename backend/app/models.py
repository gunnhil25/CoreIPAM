from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import (
    BigInteger,
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Table,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


link_tagged_vlans = Table(
    "link_tagged_vlans",
    Base.metadata,
    Column("link_id", ForeignKey("links.id", ondelete="CASCADE"), primary_key=True),
    Column("vlan_id", ForeignKey("vlans.id", ondelete="CASCADE"), primary_key=True),
)

wireless_ssid_aps = Table(
    "wireless_ssid_aps",
    Base.metadata,
    Column("ssid_id", ForeignKey("wireless_ssids.id", ondelete="CASCADE"), primary_key=True),
    Column("device_id", ForeignKey("devices.id", ondelete="CASCADE"), primary_key=True),
)


class Site(Base):
    __tablename__ = "sites"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    location: Mapped[str | None] = mapped_column(String(255), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    custom_fields: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    racks: Mapped[list[Rack]] = relationship("Rack", back_populates="site", cascade="all, delete-orphan")
    vlans: Mapped[list[VLAN]] = relationship("VLAN", back_populates="site", cascade="all, delete-orphan")
    subnets: Mapped[list[Subnet]] = relationship("Subnet", back_populates="site", cascade="all, delete-orphan")
    devices: Mapped[list[Device]] = relationship("Device", back_populates="site", cascade="all, delete-orphan")
    wireless_ssids: Mapped[list[WirelessSSID]] = relationship("WirelessSSID", back_populates="site", cascade="all, delete-orphan")


class Rack(Base):
    __tablename__ = "racks"
    __table_args__ = (UniqueConstraint("site_id", "name", name="uq_racks_site_name"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    site_id: Mapped[int] = mapped_column(ForeignKey("sites.id", ondelete="CASCADE"), nullable=False, index=True)
    total_u_height: Mapped[int] = mapped_column(Integer, default=42, nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    custom_fields: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)

    site: Mapped[Site] = relationship("Site", back_populates="racks")
    devices: Mapped[list[Device]] = relationship("Device", back_populates="rack")


class VLAN(Base):
    __tablename__ = "vlans"
    __table_args__ = (UniqueConstraint("site_id", "vlan_id", name="uq_vlans_site_vlan_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    vlan_id: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    site_id: Mapped[int] = mapped_column(ForeignKey("sites.id", ondelete="CASCADE"), nullable=False, index=True)
    color: Mapped[str] = mapped_column(String(32), default="#3b82f6", nullable=False)
    custom_fields: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)

    site: Mapped[Site] = relationship("Site", back_populates="vlans")
    subnets: Mapped[list[Subnet]] = relationship("Subnet", back_populates="vlan")


class Subnet(Base):
    __tablename__ = "subnets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    cidr: Mapped[str] = mapped_column(String(64), nullable=False)
    ip_version: Mapped[int] = mapped_column(Integer, default=4, nullable=False, index=True)
    site_id: Mapped[int] = mapped_column(ForeignKey("sites.id", ondelete="CASCADE"), nullable=False, index=True)
    vlan_id: Mapped[int | None] = mapped_column(ForeignKey("vlans.id", ondelete="SET NULL"), nullable=True, index=True)
    gateway_ip: Mapped[str | None] = mapped_column(String(64), nullable=True)
    dhcp_start: Mapped[str | None] = mapped_column(String(64), nullable=True)
    dhcp_end: Mapped[str | None] = mapped_column(String(64), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="active", nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    custom_fields: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)

    site: Mapped[Site] = relationship("Site", back_populates="subnets")
    vlan: Mapped[VLAN | None] = relationship("VLAN", back_populates="subnets")
    ip_addresses: Mapped[list[IPAddress]] = relationship(
        "IPAddress",
        back_populates="subnet",
        cascade="all, delete-orphan",
        order_by="IPAddress.ip_sort_key",
    )


class DeviceRoleOption(Base):
    __tablename__ = "device_roles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)


class OptionItem(Base):
    __tablename__ = "option_items"
    __table_args__ = (UniqueConstraint("category", "name", name="uq_option_items_category_name"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    category: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    color: Mapped[str | None] = mapped_column(String(32), nullable=True)
    line_style: Mapped[str | None] = mapped_column(String(16), nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class Device(Base):
    __tablename__ = "devices"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    role: Mapped[str] = mapped_column(String(32), default="server", nullable=False, index=True)
    manufacturer: Mapped[str | None] = mapped_column(String(120), nullable=True)
    model: Mapped[str | None] = mapped_column(String(120), nullable=True)
    serial_number: Mapped[str | None] = mapped_column(String(120), nullable=True)
    mac_address: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    site_id: Mapped[int] = mapped_column(ForeignKey("sites.id", ondelete="CASCADE"), nullable=False, index=True)
    rack_id: Mapped[int | None] = mapped_column(ForeignKey("racks.id", ondelete="SET NULL"), nullable=True, index=True)
    rack_u_position: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rack_u_height: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    primary_ip_id: Mapped[int | None] = mapped_column(
        ForeignKey("ip_addresses.id", ondelete="SET NULL", use_alter=True, name="fk_devices_primary_ip_id"),
        nullable=True,
    )
    management_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    parent_device_id: Mapped[int | None] = mapped_column(ForeignKey("devices.id", ondelete="SET NULL"), nullable=True, index=True)
    color: Mapped[str | None] = mapped_column(String(32), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    custom_fields: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="Active", nullable=False)
    hardware_type: Mapped[str | None] = mapped_column(String(64), nullable=True)
    os: Mapped[str | None] = mapped_column(String(120), nullable=True)
    location: Mapped[str | None] = mapped_column(String(255), nullable=True)
    hardware_tracked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    hardware_sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    site: Mapped[Site] = relationship("Site", back_populates="devices")
    rack: Mapped[Rack | None] = relationship("Rack", back_populates="devices")
    parent_device: Mapped[Device | None] = relationship("Device", remote_side=[id], backref="child_devices")
    primary_ip: Mapped[IPAddress | None] = relationship(
        "IPAddress",
        foreign_keys=[primary_ip_id],
        post_update=True,
    )
    ip_addresses: Mapped[list[IPAddress]] = relationship(
        "IPAddress",
        back_populates="device",
        foreign_keys="IPAddress.device_id",
    )
    components: Mapped[list[DeviceComponent]] = relationship(
        "DeviceComponent",
        back_populates="device",
        cascade="all, delete-orphan",
        order_by="DeviceComponent.sort_order",
    )
    drives: Mapped[list[StorageDrive]] = relationship(
        "StorageDrive",
        back_populates="device",
    )


class IPAddress(Base):
    __tablename__ = "ip_addresses"
    __table_args__ = (UniqueConstraint("subnet_id", "ip_address", name="uq_ip_addresses_subnet_ip"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    ip_address: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    ip_int: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False, index=True)
    ip_version: Mapped[int] = mapped_column(Integer, default=4, nullable=False, index=True)
    ip_sort_key: Mapped[str] = mapped_column(String(34), default="", nullable=False, index=True)
    subnet_id: Mapped[int] = mapped_column(ForeignKey("subnets.id", ondelete="CASCADE"), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(32), default="static", nullable=False)
    hostname: Mapped[str | None] = mapped_column(String(255), nullable=True, index=True)
    mac_address: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    device_id: Mapped[int | None] = mapped_column(ForeignKey("devices.id", ondelete="SET NULL"), nullable=True, index=True)
    interface_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    access_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    custom_fields: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)

    subnet: Mapped[Subnet] = relationship("Subnet", back_populates="ip_addresses")
    device: Mapped[Device | None] = relationship("Device", back_populates="ip_addresses", foreign_keys=[device_id])


class Link(Base):
    __tablename__ = "links"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    source_device_id: Mapped[int] = mapped_column(ForeignKey("devices.id", ondelete="CASCADE"), nullable=False, index=True)
    source_interface: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    source_handle: Mapped[str | None] = mapped_column(String(16), nullable=True)
    target_device_id: Mapped[int] = mapped_column(ForeignKey("devices.id", ondelete="CASCADE"), nullable=False, index=True)
    target_interface: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    target_handle: Mapped[str | None] = mapped_column(String(16), nullable=True)
    link_type: Mapped[str] = mapped_column(String(32), default="ethernet", nullable=False)
    speed: Mapped[str | None] = mapped_column(String(32), nullable=True)
    untagged_vlan_id: Mapped[int | None] = mapped_column(ForeignKey("vlans.id", ondelete="SET NULL"), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    custom_fields: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)

    source_device: Mapped[Device] = relationship("Device", foreign_keys=[source_device_id])
    target_device: Mapped[Device] = relationship("Device", foreign_keys=[target_device_id])
    untagged_vlan: Mapped[VLAN | None] = relationship("VLAN", foreign_keys=[untagged_vlan_id])
    tagged_vlans: Mapped[list[VLAN]] = relationship("VLAN", secondary=link_tagged_vlans)


class WirelessSSID(Base):
    __tablename__ = "wireless_ssids"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    ssid: Mapped[str] = mapped_column(String(120), nullable=False)
    security: Mapped[str] = mapped_column(String(32), default="WPA2/WPA3", nullable=False)
    bands: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    vlan_id: Mapped[int | None] = mapped_column(ForeignKey("vlans.id", ondelete="SET NULL"), nullable=True)
    site_id: Mapped[int] = mapped_column(ForeignKey("sites.id", ondelete="CASCADE"), nullable=False, index=True)
    hidden: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    custom_fields: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)

    site: Mapped[Site] = relationship("Site", back_populates="wireless_ssids")
    vlan: Mapped[VLAN | None] = relationship("VLAN")
    broadcasting_aps: Mapped[list[Device]] = relationship("Device", secondary=wireless_ssid_aps)


class VPN(Base):
    __tablename__ = "vpns"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    protocol: Mapped[str] = mapped_column(String(32), default="WireGuard", nullable=False)
    tunnel_subnet: Mapped[str | None] = mapped_column(String(64), nullable=True)
    endpoint: Mapped[str | None] = mapped_column(String(255), nullable=True)
    listen_port: Mapped[int | None] = mapped_column(Integer, nullable=True)
    gateway_device_id: Mapped[int | None] = mapped_column(ForeignKey("devices.id", ondelete="SET NULL"), nullable=True)
    peers: Mapped[list[dict]] = mapped_column(JSON, default=list, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    custom_fields: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)

    gateway_device: Mapped[Device | None] = relationship("Device")


class TopologyLayout(Base):
    __tablename__ = "topology_layouts"
    __table_args__ = (UniqueConstraint("view_mode", "scope_key", "node_id", name="uq_topology_layouts_key"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    view_mode: Mapped[str] = mapped_column(String(32), nullable=False)
    scope_key: Mapped[str] = mapped_column(String(128), nullable=False)
    node_id: Mapped[str] = mapped_column(String(128), nullable=False)
    x: Mapped[float] = mapped_column(Float, nullable=False)
    y: Mapped[float] = mapped_column(Float, nullable=False)
    width: Mapped[float | None] = mapped_column(Float, nullable=True)
    height: Mapped[float | None] = mapped_column(Float, nullable=True)


class TopologyAnnotation(Base):
    __tablename__ = "topology_annotations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    view_mode: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    scope_key: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    kind: Mapped[str] = mapped_column(String(16), default="zone", nullable=False)
    label: Mapped[str] = mapped_column(String(120), nullable=False)
    text: Mapped[str | None] = mapped_column(Text, nullable=True)
    color: Mapped[str] = mapped_column(String(32), default="#6366f1", nullable=False)
    x: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    y: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    width: Mapped[float] = mapped_column(Float, default=280.0, nullable=False)
    height: Mapped[float] = mapped_column(Float, default=180.0, nullable=False)


class TopologyView(Base):
    __tablename__ = "topology_views"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    view_mode: Mapped[str] = mapped_column(String(32), default="physical", nullable=False)
    layout_direction: Mapped[str] = mapped_column(String(16), default="DOWN", nullable=False)
    filters: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    positions: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    annotations: Mapped[list[dict]] = mapped_column(JSON, default=list, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    action: Mapped[str] = mapped_column(String(32), nullable=False)
    entity_type: Mapped[str] = mapped_column(String(64), nullable=False)
    entity_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    summary: Mapped[str] = mapped_column(String(500), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    email: Mapped[str | None] = mapped_column(String(255), unique=True, nullable=True, index=True)
    full_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(32), default="user", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    session_version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    workspace_key: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class DeviceComponent(Base):
    __tablename__ = "device_components"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    device_id: Mapped[int] = mapped_column(ForeignKey("devices.id", ondelete="CASCADE"), nullable=False, index=True)
    category: Mapped[str] = mapped_column(String(64), nullable=False)
    model_spec: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    summary: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    custom_fields: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    device: Mapped[Device] = relationship("Device", back_populates="components")


class Transaction(Base):
    __tablename__ = "transactions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    item_name: Mapped[str] = mapped_column(String(255), nullable=False)
    category: Mapped[str] = mapped_column(String(64), default="Server / PC", nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    cost: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    sold_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    purchase_date: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    sold_date: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    vendor: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="Owned", nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    linked_device_id: Mapped[int | None] = mapped_column(
        ForeignKey("devices.id", ondelete="SET NULL"), nullable=True, index=True
    )
    linked_component_id: Mapped[int | None] = mapped_column(
        ForeignKey("device_components.id", ondelete="SET NULL"), nullable=True, index=True
    )
    custom_fields: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    subitems: Mapped[list[TransactionSubitem]] = relationship(
        "TransactionSubitem",
        back_populates="transaction",
        cascade="all, delete-orphan",
        order_by="TransactionSubitem.sort_order",
    )
    linked_device: Mapped[Device | None] = relationship("Device", foreign_keys=[linked_device_id])
    linked_component: Mapped[DeviceComponent | None] = relationship("DeviceComponent", foreign_keys=[linked_component_id])


class TransactionSubitem(Base):
    __tablename__ = "transaction_subitems"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    transaction_id: Mapped[int] = mapped_column(
        ForeignKey("transactions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    category: Mapped[str] = mapped_column(String(64), default="CPU", nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    sold_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    sold_date: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    buyer_notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="Owned", nullable=False)
    linked_device_id: Mapped[int | None] = mapped_column(
        ForeignKey("devices.id", ondelete="SET NULL"), nullable=True, index=True
    )
    linked_component_id: Mapped[int | None] = mapped_column(
        ForeignKey("device_components.id", ondelete="SET NULL"), nullable=True, index=True
    )
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    transaction: Mapped[Transaction] = relationship("Transaction", back_populates="subitems")
    linked_device: Mapped[Device | None] = relationship("Device", foreign_keys=[linked_device_id])
    linked_component: Mapped[DeviceComponent | None] = relationship("DeviceComponent", foreign_keys=[linked_component_id])


class StorageDrive(Base):
    __tablename__ = "storage_drives"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    model: Mapped[str] = mapped_column(String(160), default="", nullable=False)
    drive_type: Mapped[str] = mapped_column(String(64), default="NVMe SSD", nullable=False)
    interface: Mapped[str] = mapped_column(String(64), default="NVMe PCIe", nullable=False)
    capacity_gb: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    capacity_label: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    serial_number: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    device_id: Mapped[int | None] = mapped_column(
        ForeignKey("devices.id", ondelete="SET NULL"), nullable=True, index=True
    )
    linked_transaction_id: Mapped[int | None] = mapped_column(
        ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True, index=True
    )
    linked_subitem_id: Mapped[int | None] = mapped_column(
        ForeignKey("transaction_subitems.id", ondelete="SET NULL"), nullable=True, index=True
    )
    status: Mapped[str] = mapped_column(String(32), default="In Use", nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    custom_fields: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    device: Mapped[Device | None] = relationship("Device", back_populates="drives")
    linked_transaction: Mapped[Transaction | None] = relationship("Transaction", foreign_keys=[linked_transaction_id])
    linked_subitem: Mapped[TransactionSubitem | None] = relationship("TransactionSubitem", foreign_keys=[linked_subitem_id])
    smart_snapshots: Mapped[list[SmartSnapshot]] = relationship(
        "SmartSnapshot",
        back_populates="drive",
        cascade="all, delete-orphan",
        order_by="SmartSnapshot.recorded_at.desc()",
    )


class SmartSnapshot(Base):
    __tablename__ = "smart_snapshots"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    drive_id: Mapped[int] = mapped_column(
        ForeignKey("storage_drives.id", ondelete="CASCADE"), nullable=False, index=True
    )
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    health_status: Mapped[str] = mapped_column(String(32), default="UNKNOWN", nullable=False)
    temperature_c: Mapped[float | None] = mapped_column(Float, nullable=True)
    power_on_hours: Mapped[int | None] = mapped_column(Integer, nullable=True)
    power_cycle_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    wear_level_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    reallocated_sectors: Mapped[int | None] = mapped_column(Integer, nullable=True)
    pending_sectors: Mapped[int | None] = mapped_column(Integer, nullable=True)
    data_units_written_tb: Mapped[float | None] = mapped_column(Float, nullable=True)
    raw_format: Mapped[str] = mapped_column(String(32), default="unknown", nullable=False)
    raw_payload: Mapped[str] = mapped_column(Text, default="", nullable=False)
    parsed_attributes: Mapped[list[dict]] = mapped_column(JSON, default=list, nullable=False)

    drive: Mapped[StorageDrive] = relationship("StorageDrive", back_populates="smart_snapshots")


class WishlistItem(Base):
    __tablename__ = "wishlist_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    role: Mapped[str] = mapped_column(String(64), default="Storage", nullable=False)
    brand: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    model: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    estimated_cost: Mapped[float | None] = mapped_column(Float, nullable=True)
    priority: Mapped[str] = mapped_column(String(16), default="Medium", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="Researching", nullable=False)
    url: Mapped[str] = mapped_column(String(500), default="", nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    custom_fields: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class CustomFieldDef(Base):
    __tablename__ = "custom_field_defs"
    __table_args__ = (UniqueConstraint("entity_type", "field_name", name="uq_custom_field_defs_entity_name"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    entity_type: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    field_name: Mapped[str] = mapped_column(String(64), nullable=False)
    field_type: Mapped[str] = mapped_column(String(16), default="text", nullable=False)
    unit: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class AppSetting(Base):
    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str] = mapped_column(String(255), default="", nullable=False)

