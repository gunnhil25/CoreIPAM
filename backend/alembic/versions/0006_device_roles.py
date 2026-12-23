"""add device_roles table for customizable device role options

Revision ID: 0006_device_roles
Revises: 0005_custom_fields
Create Date: 2026-12-23 02:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0006_device_roles"
down_revision: Union[str, None] = "0005_custom_fields"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

DEFAULT_ROLES = [
    "router",
    "switch",
    "firewall",
    "ap",
    "server",
    "vm",
    "lxc",
    "container",
    "nas",
    "iot",
    "workstation",
    "ups",
    "pdu",
    "camera",
    "other",
]


def upgrade() -> None:
    op.create_table(
        "device_roles",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(64), nullable=False, unique=True),
    )
    op.create_index("ix_device_roles_name", "device_roles", ["name"], unique=True)

    conn = op.get_bind()
    for role_name in DEFAULT_ROLES:
        conn.execute(sa.text("INSERT INTO device_roles (name) VALUES (:name)"), {"name": role_name})


def downgrade() -> None:
    op.drop_index("ix_device_roles_name", table_name="device_roles")
    op.drop_table("device_roles")
