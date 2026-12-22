"""add access_url to ip_addresses

Revision ID: 0003_add_ip_access_url
Revises: 0002_add_users
Create Date: 2026-12-22 00:02:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0003_add_ip_access_url"
down_revision: Union[str, None] = "0002_add_users"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("ip_addresses") as batch_op:
        batch_op.add_column(sa.Column("access_url", sa.String(500), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("ip_addresses") as batch_op:
        batch_op.drop_column("access_url")
