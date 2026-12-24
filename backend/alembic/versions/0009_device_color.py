"""add color column to devices for custom topology card coloring

Revision ID: 0009_device_color
Revises: 0008_link_handles
Create Date: 2026-12-24 14:25:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0009_device_color"
down_revision: Union[str, None] = "0008_link_handles"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("devices", sa.Column("color", sa.String(32), nullable=True))


def downgrade() -> None:
    op.drop_column("devices", "color")
