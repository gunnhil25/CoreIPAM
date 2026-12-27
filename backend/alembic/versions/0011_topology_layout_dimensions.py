"""add optional width and height columns to topology_layouts for resizable nodes

Revision ID: 0011_topology_layout_dimensions
Revises: 0010_link_type_styles
Create Date: 2026-12-27 18:55:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0011_topology_layout_dimensions"
down_revision: Union[str, None] = "0010_link_type_styles"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("topology_layouts", sa.Column("width", sa.Float(), nullable=True))
    op.add_column("topology_layouts", sa.Column("height", sa.Float(), nullable=True))


def downgrade() -> None:
    op.drop_column("topology_layouts", "height")
    op.drop_column("topology_layouts", "width")
