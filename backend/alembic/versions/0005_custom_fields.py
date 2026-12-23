"""add custom_fields JSON column to core entities

Revision ID: 0005_custom_fields
Revises: 0004_ipv6_and_canvas
Create Date: 2026-12-23 01:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0005_custom_fields"
down_revision: Union[str, None] = "0004_ipv6_and_canvas"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = (
    "sites",
    "racks",
    "vlans",
    "subnets",
    "devices",
    "ip_addresses",
    "links",
    "wireless_ssids",
    "vpns",
)


def upgrade() -> None:
    for tbl in TABLES:
        with op.batch_alter_table(tbl) as batch_op:
            batch_op.add_column(sa.Column("custom_fields", sa.JSON(), nullable=False, server_default="{}"))


def downgrade() -> None:
    for tbl in reversed(TABLES):
        with op.batch_alter_table(tbl) as batch_op:
            batch_op.drop_column("custom_fields")
