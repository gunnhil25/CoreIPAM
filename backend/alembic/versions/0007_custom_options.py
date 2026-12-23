"""add option_items table for customizable dropdown options

Revision ID: 0007_custom_options
Revises: 0006_device_roles
Create Date: 2026-12-23 03:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0007_custom_options"
down_revision: Union[str, None] = "0006_device_roles"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

DEFAULT_OPTIONS: dict[str, list[str]] = {
    "link_type": ["ethernet", "fiber", "dac", "wireless", "vpn", "virtual", "lag", "other"],
    "wireless_security": ["WPA3", "WPA2/WPA3", "WPA2-Enterprise", "WPA3-Enterprise", "Open", "Captive Portal"],
    "vpn_protocol": ["WireGuard", "Tailscale", "OpenVPN", "IPsec", "ZeroTier", "Cloudflare Tunnel"],
}


def upgrade() -> None:
    op.create_table(
        "option_items",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("category", sa.String(64), nullable=False),
        sa.Column("name", sa.String(64), nullable=False),
        sa.UniqueConstraint("category", "name", name="uq_option_items_category_name"),
    )
    op.create_index("ix_option_items_category", "option_items", ["category"])

    conn = op.get_bind()
    for category, names in DEFAULT_OPTIONS.items():
        for name in names:
            conn.execute(
                sa.text("INSERT INTO option_items (category, name) VALUES (:cat, :name)"),
                {"cat": category, "name": name},
            )


def downgrade() -> None:
    op.drop_index("ix_option_items_category", table_name="option_items")
    op.drop_table("option_items")
