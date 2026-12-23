"""add source_handle and target_handle columns to links

Revision ID: 0008_link_handles
Revises: 0007_custom_options
Create Date: 2026-12-24 09:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0008_link_handles"
down_revision: Union[str, None] = "0007_custom_options"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("links", sa.Column("source_handle", sa.String(16), nullable=True))
    op.add_column("links", sa.Column("target_handle", sa.String(16), nullable=True))


def downgrade() -> None:
    op.drop_column("links", "target_handle")
    op.drop_column("links", "source_handle")
