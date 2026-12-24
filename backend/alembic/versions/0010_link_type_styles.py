"""add color and line_style columns to option_items for configurable link visuals

Revision ID: 0010_link_type_styles
Revises: 0009_device_color
Create Date: 2026-12-24 14:45:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0010_link_type_styles"
down_revision: Union[str, None] = "0009_device_color"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

DEFAULT_LINK_STYLES: dict[str, tuple[str, str]] = {
    "ethernet": ("#eab308", "solid"),
    "fiber": ("#06b6d4", "solid"),
    "dac": ("#ef4444", "solid"),
    "wireless": ("#3b82f6", "dotted"),
    "vpn": ("#f59e0b", "dashed"),
    "virtual": ("#10b981", "dashed"),
    "lag": ("#8b5cf6", "solid"),
    "other": ("#94a3b8", "solid"),
}


def upgrade() -> None:
    op.add_column("option_items", sa.Column("color", sa.String(32), nullable=True))
    op.add_column("option_items", sa.Column("line_style", sa.String(16), nullable=True))

    conn = op.get_bind()
    for name, (color, line_style) in DEFAULT_LINK_STYLES.items():
        conn.execute(
            sa.text(
                "UPDATE option_items SET color = :color, line_style = :line_style "
                "WHERE category = 'link_type' AND LOWER(name) = :name"
            ),
            {"color": color, "line_style": line_style, "name": name},
        )


def downgrade() -> None:
    op.drop_column("option_items", "line_style")
    op.drop_column("option_items", "color")
