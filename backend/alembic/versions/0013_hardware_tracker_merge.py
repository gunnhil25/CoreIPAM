"""merge hardware-tracker schema into coreipam

Revision ID: 0013_hardware_tracker_merge
Revises: 0012_device_mac_address
Create Date: 2026-12-31 08:20:00.000000
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0013_hardware_tracker_merge"
down_revision: Union[str, None] = "0012_device_mac_address"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

DEFAULT_OPTIONS: list[tuple[str, str, str]] = [
    # Hardware Types (from HT node_type)
    ("hardware_type", "Server", "#007AFF"),
    ("hardware_type", "NAS", "#5856D6"),
    ("hardware_type", "Mini PC", "#34C759"),
    ("hardware_type", "Workstation", "#AF52DE"),
    ("hardware_type", "Router / Firewall", "#FF9500"),
    ("hardware_type", "Switch", "#5AC8FA"),
    ("hardware_type", "Access Point", "#30B0C7"),
    ("hardware_type", "Raspberry Pi / SBC", "#FF2D55"),
    ("hardware_type", "UPS", "#8E8E93"),
    # Device Statuses (from HT node_status)
    ("device_status", "Active", "#34C759"),
    ("device_status", "Standby", "#FF9500"),
    ("device_status", "Maintenance", "#007AFF"),
    ("device_status", "Offline", "#8E8E93"),
    ("device_status", "Decommissioned", "#FF3B30"),
    # Component Categories
    ("component_category", "CPU", "#007AFF"),
    ("component_category", "RAM", "#34C759"),
    ("component_category", "Storage (OS)", "#5856D6"),
    ("component_category", "Storage (Data)", "#AF52DE"),
    ("component_category", "NIC", "#5AC8FA"),
    ("component_category", "GPU", "#FF9500"),
    ("component_category", "MOBO", "#FF2D55"),
    ("component_category", "PSU", "#8E8E93"),
    ("component_category", "Fans", "#30B0C7"),
    ("component_category", "Cooler", "#00C7BE"),
    ("component_category", "Case", "#636366"),
    ("component_category", "HBA / RAID", "#FF6B00"),
    ("component_category", "PCIe Card", "#007AFF"),
    # Purchase Categories
    ("purchase_category", "Server / PC", "#007AFF"),
    ("purchase_category", "CPU", "#5856D6"),
    ("purchase_category", "Memory", "#34C759"),
    ("purchase_category", "Storage", "#AF52DE"),
    ("purchase_category", "Networking", "#5AC8FA"),
    ("purchase_category", "GPU", "#FF9500"),
    ("purchase_category", "Peripherals", "#FF2D55"),
    ("purchase_category", "Rack & Power", "#8E8E93"),
    ("purchase_category", "Cables & Adapters", "#30B0C7"),
    # Purchase Statuses
    ("purchase_status", "Owned", "#34C759"),
    ("purchase_status", "Sold", "#007AFF"),
    ("purchase_status", "Returned", "#FF9500"),
    ("purchase_status", "Dead / E-Waste", "#FF3B30"),
    # Drive Types
    ("drive_type", "NVMe SSD", "#007AFF"),
    ("drive_type", "SATA SSD", "#34C759"),
    ("drive_type", '3.5" HDD', "#5856D6"),
    ("drive_type", '2.5" HDD', "#AF52DE"),
    ("drive_type", "Portable SSD", "#FF9500"),
    ("drive_type", "USB Flash Drive", "#5AC8FA"),
    ("drive_type", "SD / microSD", "#FF2D55"),
    # Drive Interfaces
    ("drive_interface", "NVMe PCIe", "#007AFF"),
    ("drive_interface", "SATA III", "#34C759"),
    ("drive_interface", "SAS", "#5856D6"),
    ("drive_interface", "USB-C / USB 3.2", "#FF9500"),
    ("drive_interface", "USB-A", "#8E8E93"),
    ("drive_interface", "Thunderbolt", "#5AC8FA"),
    # Drive Statuses
    ("drive_status", "In Use", "#34C759"),
    ("drive_status", "Spare", "#007AFF"),
    ("drive_status", "Cold Storage", "#5856D6"),
    ("drive_status", "Failing", "#FF9500"),
    ("drive_status", "Retired", "#8E8E93"),
    # Wishlist Roles
    ("wishlist_role", "Core Switch", "#007AFF"),
    ("wishlist_role", "Router", "#FF9500"),
    ("wishlist_role", "AP", "#5AC8FA"),
    ("wishlist_role", "Storage", "#5856D6"),
    ("wishlist_role", "Rack", "#8E8E93"),
    ("wishlist_role", "3D Printer", "#AF52DE"),
    ("wishlist_role", "GPU", "#FF2D55"),
    ("wishlist_role", "Monitor", "#34C759"),
    ("wishlist_role", "Keyboard", "#30B0C7"),
    ("wishlist_role", "Mini PC", "#00C7BE"),
    ("wishlist_role", "UPS", "#636366"),
    ("wishlist_role", "Sensor / IoT", "#FF6B00"),
    # Wishlist Statuses
    ("wishlist_status", "Researching", "#007AFF"),
    ("wishlist_status", "Ready to Buy", "#34C759"),
    ("wishlist_status", "Watching Price", "#FF9500"),
    ("wishlist_status", "Ordered", "#5856D6"),
    ("wishlist_status", "Purchased", "#8E8E93"),
]

DEFAULT_SETTINGS: dict[str, str] = {
    "currency_symbol": "$",
    "currency_code": "AUD",
    "compact_tables": "false",
}


def upgrade() -> None:
    # Extend devices table with hardware-tracker attributes
    op.add_column("devices", sa.Column("status", sa.String(32), nullable=False, server_default="Active"))
    op.add_column("devices", sa.Column("hardware_type", sa.String(64), nullable=True))
    op.add_column("devices", sa.Column("os", sa.String(120), nullable=True))
    op.add_column("devices", sa.Column("location", sa.String(255), nullable=True))
    op.add_column("devices", sa.Column("hardware_tracked", sa.Boolean(), nullable=False, server_default=sa.text("0")))
    op.add_column("devices", sa.Column("hardware_sort_order", sa.Integer(), nullable=False, server_default=sa.text("0")))

    # Extend option_items with sort_order
    op.add_column("option_items", sa.Column("sort_order", sa.Integer(), nullable=False, server_default=sa.text("0")))

    # device_components
    op.create_table(
        "device_components",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("device_id", sa.Integer(), sa.ForeignKey("devices.id", ondelete="CASCADE"), nullable=False),
        sa.Column("category", sa.String(64), nullable=False),
        sa.Column("model_spec", sa.String(255), nullable=False, server_default=""),
        sa.Column("summary", sa.String(255), nullable=False, server_default=""),
        sa.Column("quantity", sa.Integer(), nullable=False, server_default=sa.text("1")),
        sa.Column("custom_fields", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_device_components_device_id", "device_components", ["device_id"])

    # transactions
    op.create_table(
        "transactions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("item_name", sa.String(255), nullable=False),
        sa.Column("category", sa.String(64), nullable=False, server_default="Server / PC"),
        sa.Column("quantity", sa.Integer(), nullable=False, server_default=sa.text("1")),
        sa.Column("cost", sa.Float(), nullable=False, server_default=sa.text("0")),
        sa.Column("sold_price", sa.Float(), nullable=True),
        sa.Column("purchase_date", sa.String(32), nullable=False, server_default=""),
        sa.Column("sold_date", sa.String(32), nullable=False, server_default=""),
        sa.Column("vendor", sa.String(120), nullable=False, server_default=""),
        sa.Column("status", sa.String(32), nullable=False, server_default="Owned"),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("linked_device_id", sa.Integer(), sa.ForeignKey("devices.id", ondelete="SET NULL"), nullable=True),
        sa.Column(
            "linked_component_id",
            sa.Integer(),
            sa.ForeignKey("device_components.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("custom_fields", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_transactions_linked_device_id", "transactions", ["linked_device_id"])
    op.create_index("ix_transactions_linked_component_id", "transactions", ["linked_component_id"])

    # transaction_subitems
    op.create_table(
        "transaction_subitems",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "transaction_id",
            sa.Integer(),
            sa.ForeignKey("transactions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("category", sa.String(64), nullable=False, server_default="CPU"),
        sa.Column("quantity", sa.Integer(), nullable=False, server_default=sa.text("1")),
        sa.Column("sold_price", sa.Float(), nullable=True),
        sa.Column("sold_date", sa.String(32), nullable=False, server_default=""),
        sa.Column("buyer_notes", sa.Text(), nullable=False, server_default=""),
        sa.Column("status", sa.String(32), nullable=False, server_default="Owned"),
        sa.Column("linked_device_id", sa.Integer(), sa.ForeignKey("devices.id", ondelete="SET NULL"), nullable=True),
        sa.Column(
            "linked_component_id",
            sa.Integer(),
            sa.ForeignKey("device_components.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_transaction_subitems_transaction_id", "transaction_subitems", ["transaction_id"])
    op.create_index("ix_transaction_subitems_linked_device_id", "transaction_subitems", ["linked_device_id"])
    op.create_index("ix_transaction_subitems_linked_component_id", "transaction_subitems", ["linked_component_id"])

    # storage_drives
    op.create_table(
        "storage_drives",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("model", sa.String(160), nullable=False, server_default=""),
        sa.Column("drive_type", sa.String(64), nullable=False, server_default="NVMe SSD"),
        sa.Column("interface", sa.String(64), nullable=False, server_default="NVMe PCIe"),
        sa.Column("capacity_gb", sa.Float(), nullable=False, server_default=sa.text("0")),
        sa.Column("capacity_label", sa.String(64), nullable=False, server_default=""),
        sa.Column("serial_number", sa.String(120), nullable=False, server_default=""),
        sa.Column("device_id", sa.Integer(), sa.ForeignKey("devices.id", ondelete="SET NULL"), nullable=True),
        sa.Column(
            "linked_transaction_id",
            sa.Integer(),
            sa.ForeignKey("transactions.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "linked_subitem_id",
            sa.Integer(),
            sa.ForeignKey("transaction_subitems.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("status", sa.String(32), nullable=False, server_default="In Use"),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("custom_fields", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_storage_drives_device_id", "storage_drives", ["device_id"])
    op.create_index("ix_storage_drives_linked_transaction_id", "storage_drives", ["linked_transaction_id"])
    op.create_index("ix_storage_drives_linked_subitem_id", "storage_drives", ["linked_subitem_id"])

    # smart_snapshots
    op.create_table(
        "smart_snapshots",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("drive_id", sa.Integer(), sa.ForeignKey("storage_drives.id", ondelete="CASCADE"), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("health_status", sa.String(32), nullable=False, server_default="UNKNOWN"),
        sa.Column("temperature_c", sa.Float(), nullable=True),
        sa.Column("power_on_hours", sa.Integer(), nullable=True),
        sa.Column("power_cycle_count", sa.Integer(), nullable=True),
        sa.Column("wear_level_pct", sa.Float(), nullable=True),
        sa.Column("reallocated_sectors", sa.Integer(), nullable=True),
        sa.Column("pending_sectors", sa.Integer(), nullable=True),
        sa.Column("data_units_written_tb", sa.Float(), nullable=True),
        sa.Column("raw_format", sa.String(32), nullable=False, server_default="unknown"),
        sa.Column("raw_payload", sa.Text(), nullable=False, server_default=""),
        sa.Column("parsed_attributes", sa.JSON(), nullable=False, server_default="[]"),
    )
    op.create_index("ix_smart_snapshots_drive_id", "smart_snapshots", ["drive_id"])
    op.create_index("ix_smart_snapshots_recorded_at", "smart_snapshots", ["recorded_at"])

    # wishlist_items
    op.create_table(
        "wishlist_items",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("role", sa.String(64), nullable=False, server_default="Storage"),
        sa.Column("brand", sa.String(120), nullable=False, server_default=""),
        sa.Column("model", sa.String(120), nullable=False, server_default=""),
        sa.Column("estimated_cost", sa.Float(), nullable=True),
        sa.Column("priority", sa.String(16), nullable=False, server_default="Medium"),
        sa.Column("status", sa.String(32), nullable=False, server_default="Researching"),
        sa.Column("url", sa.String(500), nullable=False, server_default=""),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("custom_fields", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    # custom_field_defs
    op.create_table(
        "custom_field_defs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("entity_type", sa.String(32), nullable=False),
        sa.Column("field_name", sa.String(64), nullable=False),
        sa.Column("field_type", sa.String(16), nullable=False, server_default="text"),
        sa.Column("unit", sa.String(32), nullable=False, server_default=""),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("entity_type", "field_name", name="uq_custom_field_defs_entity_name"),
    )
    op.create_index("ix_custom_field_defs_entity_type", "custom_field_defs", ["entity_type"])

    # app_settings
    op.create_table(
        "app_settings",
        sa.Column("key", sa.String(64), primary_key=True),
        sa.Column("value", sa.String(255), nullable=False, server_default=""),
    )

    # Seed default option_items and app_settings
    conn = op.get_bind()
    cat_order: dict[str, int] = {}
    for category, name, color in DEFAULT_OPTIONS:
        idx = cat_order.get(category, 0)
        cat_order[category] = idx + 1
        conn.execute(
            sa.text(
                "INSERT OR IGNORE INTO option_items (category, name, color, sort_order) "
                "VALUES (:cat, :name, :color, :sort_order)"
            ),
            {"cat": category, "name": name, "color": color, "sort_order": idx},
        )

    for key, value in DEFAULT_SETTINGS.items():
        conn.execute(
            sa.text("INSERT OR IGNORE INTO app_settings (key, value) VALUES (:k, :v)"),
            {"k": key, "v": value},
        )


def downgrade() -> None:
    op.drop_table("app_settings")
    op.drop_index("ix_custom_field_defs_entity_type", table_name="custom_field_defs")
    op.drop_table("custom_field_defs")
    op.drop_table("wishlist_items")
    op.drop_index("ix_smart_snapshots_recorded_at", table_name="smart_snapshots")
    op.drop_index("ix_smart_snapshots_drive_id", table_name="smart_snapshots")
    op.drop_table("smart_snapshots")
    op.drop_index("ix_storage_drives_linked_subitem_id", table_name="storage_drives")
    op.drop_index("ix_storage_drives_linked_transaction_id", table_name="storage_drives")
    op.drop_index("ix_storage_drives_device_id", table_name="storage_drives")
    op.drop_table("storage_drives")
    op.drop_index("ix_transaction_subitems_linked_component_id", table_name="transaction_subitems")
    op.drop_index("ix_transaction_subitems_linked_device_id", table_name="transaction_subitems")
    op.drop_index("ix_transaction_subitems_transaction_id", table_name="transaction_subitems")
    op.drop_table("transaction_subitems")
    op.drop_index("ix_transactions_linked_component_id", table_name="transactions")
    op.drop_index("ix_transactions_linked_device_id", table_name="transactions")
    op.drop_table("transactions")
    op.drop_index("ix_device_components_device_id", table_name="device_components")
    op.drop_table("device_components")
    op.drop_column("option_items", "sort_order")
    op.drop_column("devices", "hardware_sort_order")
    op.drop_column("devices", "hardware_tracked")
    op.drop_column("devices", "location")
    op.drop_column("devices", "os")
    op.drop_column("devices", "hardware_type")
    op.drop_column("devices", "status")
