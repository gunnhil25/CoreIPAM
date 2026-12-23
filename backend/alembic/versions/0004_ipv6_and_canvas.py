"""add ipv6 support and canvas views/annotations

Revision ID: 0004_ipv6_and_canvas
Revises: 0003_add_ip_access_url
Create Date: 2026-12-23 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0004_ipv6_and_canvas"
down_revision: Union[str, None] = "0003_add_ip_access_url"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("subnets") as batch_op:
        batch_op.add_column(sa.Column("ip_version", sa.Integer(), nullable=False, server_default="4"))
        batch_op.create_index("ix_subnets_ip_version", ["ip_version"])

    with op.batch_alter_table("ip_addresses") as batch_op:
        batch_op.add_column(sa.Column("ip_version", sa.Integer(), nullable=False, server_default="4"))
        batch_op.add_column(sa.Column("ip_sort_key", sa.String(34), nullable=False, server_default=""))
        batch_op.create_index("ix_ip_addresses_ip_version", ["ip_version"])
        batch_op.create_index("ix_ip_addresses_ip_sort_key", ["ip_sort_key"])

    # Backfill ip_sort_key for any existing IPv4 records
    conn = op.get_bind()
    rows = conn.execute(sa.text("SELECT id, ip_int FROM ip_addresses")).fetchall()
    for row_id, ip_int in rows:
        sort_key = f"4:{int(ip_int or 0):032x}"
        conn.execute(
            sa.text("UPDATE ip_addresses SET ip_sort_key = :sk WHERE id = :id"),
            {"sk": sort_key, "id": row_id},
        )

    op.create_table(
        "topology_annotations",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("view_mode", sa.String(32), nullable=False),
        sa.Column("scope_key", sa.String(128), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False, server_default="zone"),
        sa.Column("label", sa.String(120), nullable=False),
        sa.Column("text", sa.Text(), nullable=True),
        sa.Column("color", sa.String(32), nullable=False, server_default="#6366f1"),
        sa.Column("x", sa.Float(), nullable=False, server_default="0"),
        sa.Column("y", sa.Float(), nullable=False, server_default="0"),
        sa.Column("width", sa.Float(), nullable=False, server_default="280"),
        sa.Column("height", sa.Float(), nullable=False, server_default="180"),
    )
    op.create_index("ix_topology_annotations_scope", "topology_annotations", ["view_mode", "scope_key"])

    op.create_table(
        "topology_views",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False, unique=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("view_mode", sa.String(32), nullable=False, server_default="physical"),
        sa.Column("layout_direction", sa.String(16), nullable=False, server_default="DOWN"),
        sa.Column("filters", sa.JSON(), nullable=False),
        sa.Column("positions", sa.JSON(), nullable=False),
        sa.Column("annotations", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("topology_views")
    op.drop_index("ix_topology_annotations_scope", table_name="topology_annotations")
    op.drop_table("topology_annotations")

    with op.batch_alter_table("ip_addresses") as batch_op:
        batch_op.drop_index("ix_ip_addresses_ip_sort_key")
        batch_op.drop_index("ix_ip_addresses_ip_version")
        batch_op.drop_column("ip_sort_key")
        batch_op.drop_column("ip_version")

    with op.batch_alter_table("subnets") as batch_op:
        batch_op.drop_index("ix_subnets_ip_version")
        batch_op.drop_column("ip_version")
