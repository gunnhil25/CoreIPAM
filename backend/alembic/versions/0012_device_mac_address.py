"""add mac_address column to devices

Revision ID: 0012_device_mac_address
Revises: 0011_topology_layout_dimensions
Create Date: 2026-12-27 19:02:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0012_device_mac_address"
down_revision: Union[str, None] = "0011_topology_layout_dimensions"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("devices", sa.Column("mac_address", sa.String(64), nullable=True))
    op.create_index("ix_devices_mac_address", "devices", ["mac_address"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_devices_mac_address", table_name="devices")
    op.drop_column("devices", "mac_address")
