"""initial schema

Revision ID: 0001_initial
Revises:
Create Date: 2026-12-22 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0001_initial"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "sites",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False, unique=True),
        sa.Column("location", sa.String(255), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "racks",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("site_id", sa.Integer(), sa.ForeignKey("sites.id", ondelete="CASCADE"), nullable=False),
        sa.Column("total_u_height", sa.Integer(), nullable=False, server_default="42"),
        sa.Column("description", sa.Text(), nullable=True),
        sa.UniqueConstraint("site_id", "name", name="uq_racks_site_name"),
    )
    op.create_index("ix_racks_site_id", "racks", ["site_id"])

    op.create_table(
        "vlans",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("vlan_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("site_id", sa.Integer(), sa.ForeignKey("sites.id", ondelete="CASCADE"), nullable=False),
        sa.Column("color", sa.String(32), nullable=False, server_default="#3b82f6"),
        sa.UniqueConstraint("site_id", "vlan_id", name="uq_vlans_site_vlan_id"),
    )
    op.create_index("ix_vlans_site_id", "vlans", ["site_id"])

    op.create_table(
        "subnets",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("cidr", sa.String(64), nullable=False),
        sa.Column("site_id", sa.Integer(), sa.ForeignKey("sites.id", ondelete="CASCADE"), nullable=False),
        sa.Column("vlan_id", sa.Integer(), sa.ForeignKey("vlans.id", ondelete="SET NULL"), nullable=True),
        sa.Column("gateway_ip", sa.String(64), nullable=True),
        sa.Column("dhcp_start", sa.String(64), nullable=True),
        sa.Column("dhcp_end", sa.String(64), nullable=True),
        sa.Column("status", sa.String(32), nullable=False, server_default="active"),
        sa.Column("description", sa.Text(), nullable=True),
    )
    op.create_index("ix_subnets_site_id", "subnets", ["site_id"])
    op.create_index("ix_subnets_vlan_id", "subnets", ["vlan_id"])

    op.create_table(
        "devices",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("role", sa.String(32), nullable=False, server_default="server"),
        sa.Column("manufacturer", sa.String(120), nullable=True),
        sa.Column("model", sa.String(120), nullable=True),
        sa.Column("serial_number", sa.String(120), nullable=True),
        sa.Column("site_id", sa.Integer(), sa.ForeignKey("sites.id", ondelete="CASCADE"), nullable=False),
        sa.Column("rack_id", sa.Integer(), sa.ForeignKey("racks.id", ondelete="SET NULL"), nullable=True),
        sa.Column("rack_u_position", sa.Integer(), nullable=True),
        sa.Column("rack_u_height", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("primary_ip_id", sa.Integer(), nullable=True),
        sa.Column("management_url", sa.String(500), nullable=True),
        sa.Column("parent_device_id", sa.Integer(), sa.ForeignKey("devices.id", ondelete="SET NULL"), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
    )
    op.create_index("ix_devices_name", "devices", ["name"])
    op.create_index("ix_devices_role", "devices", ["role"])
    op.create_index("ix_devices_site_id", "devices", ["site_id"])
    op.create_index("ix_devices_rack_id", "devices", ["rack_id"])
    op.create_index("ix_devices_parent_device_id", "devices", ["parent_device_id"])

    op.create_table(
        "ip_addresses",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("ip_address", sa.String(64), nullable=False),
        sa.Column("ip_int", sa.BigInteger(), nullable=False),
        sa.Column("subnet_id", sa.Integer(), sa.ForeignKey("subnets.id", ondelete="CASCADE"), nullable=False),
        sa.Column("status", sa.String(32), nullable=False, server_default="static"),
        sa.Column("hostname", sa.String(255), nullable=True),
        sa.Column("mac_address", sa.String(64), nullable=True),
        sa.Column("device_id", sa.Integer(), sa.ForeignKey("devices.id", ondelete="SET NULL"), nullable=True),
        sa.Column("interface_name", sa.String(120), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.UniqueConstraint("subnet_id", "ip_address", name="uq_ip_addresses_subnet_ip"),
    )
    op.create_index("ix_ip_addresses_ip_address", "ip_addresses", ["ip_address"])
    op.create_index("ix_ip_addresses_ip_int", "ip_addresses", ["ip_int"])
    op.create_index("ix_ip_addresses_subnet_id", "ip_addresses", ["subnet_id"])
    op.create_index("ix_ip_addresses_hostname", "ip_addresses", ["hostname"])
    op.create_index("ix_ip_addresses_mac_address", "ip_addresses", ["mac_address"])
    op.create_index("ix_ip_addresses_device_id", "ip_addresses", ["device_id"])

    with op.batch_alter_table("devices") as batch_op:
        batch_op.create_foreign_key(
            "fk_devices_primary_ip_id",
            "ip_addresses",
            ["primary_ip_id"],
            ["id"],
            ondelete="SET NULL",
        )

    op.create_table(
        "links",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("source_device_id", sa.Integer(), sa.ForeignKey("devices.id", ondelete="CASCADE"), nullable=False),
        sa.Column("source_interface", sa.String(120), nullable=False, server_default=""),
        sa.Column("target_device_id", sa.Integer(), sa.ForeignKey("devices.id", ondelete="CASCADE"), nullable=False),
        sa.Column("target_interface", sa.String(120), nullable=False, server_default=""),
        sa.Column("link_type", sa.String(32), nullable=False, server_default="ethernet"),
        sa.Column("speed", sa.String(32), nullable=True),
        sa.Column("untagged_vlan_id", sa.Integer(), sa.ForeignKey("vlans.id", ondelete="SET NULL"), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
    )
    op.create_index("ix_links_source_device_id", "links", ["source_device_id"])
    op.create_index("ix_links_target_device_id", "links", ["target_device_id"])

    op.create_table(
        "link_tagged_vlans",
        sa.Column("link_id", sa.Integer(), sa.ForeignKey("links.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("vlan_id", sa.Integer(), sa.ForeignKey("vlans.id", ondelete="CASCADE"), primary_key=True),
    )

    op.create_table(
        "wireless_ssids",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("ssid", sa.String(120), nullable=False),
        sa.Column("security", sa.String(32), nullable=False, server_default="WPA2/WPA3"),
        sa.Column("bands", sa.JSON(), nullable=False),
        sa.Column("vlan_id", sa.Integer(), sa.ForeignKey("vlans.id", ondelete="SET NULL"), nullable=True),
        sa.Column("site_id", sa.Integer(), sa.ForeignKey("sites.id", ondelete="CASCADE"), nullable=False),
        sa.Column("hidden", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("notes", sa.Text(), nullable=True),
    )
    op.create_index("ix_wireless_ssids_site_id", "wireless_ssids", ["site_id"])

    op.create_table(
        "wireless_ssid_aps",
        sa.Column("ssid_id", sa.Integer(), sa.ForeignKey("wireless_ssids.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("device_id", sa.Integer(), sa.ForeignKey("devices.id", ondelete="CASCADE"), primary_key=True),
    )

    op.create_table(
        "vpns",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("protocol", sa.String(32), nullable=False, server_default="WireGuard"),
        sa.Column("tunnel_subnet", sa.String(64), nullable=True),
        sa.Column("endpoint", sa.String(255), nullable=True),
        sa.Column("listen_port", sa.Integer(), nullable=True),
        sa.Column("gateway_device_id", sa.Integer(), sa.ForeignKey("devices.id", ondelete="SET NULL"), nullable=True),
        sa.Column("peers", sa.JSON(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
    )

    op.create_table(
        "topology_layouts",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("view_mode", sa.String(32), nullable=False),
        sa.Column("scope_key", sa.String(128), nullable=False),
        sa.Column("node_id", sa.String(128), nullable=False),
        sa.Column("x", sa.Float(), nullable=False),
        sa.Column("y", sa.Float(), nullable=False),
        sa.UniqueConstraint("view_mode", "scope_key", "node_id", name="uq_topology_layouts_key"),
    )

    op.create_table(
        "audit_logs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("action", sa.String(32), nullable=False),
        sa.Column("entity_type", sa.String(64), nullable=False),
        sa.Column("entity_id", sa.Integer(), nullable=True),
        sa.Column("summary", sa.String(500), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_audit_logs_created_at", "audit_logs", ["created_at"])


def downgrade() -> None:
    op.drop_table("audit_logs")
    op.drop_table("topology_layouts")
    op.drop_table("vpns")
    op.drop_table("wireless_ssid_aps")
    op.drop_table("wireless_ssids")
    op.drop_table("link_tagged_vlans")
    op.drop_table("links")
    with op.batch_alter_table("devices") as batch_op:
        batch_op.drop_constraint("fk_devices_primary_ip_id", type_="foreignkey")
    op.drop_table("ip_addresses")
    op.drop_table("devices")
    op.drop_table("subnets")
    op.drop_table("vlans")
    op.drop_table("racks")
    op.drop_table("sites")
