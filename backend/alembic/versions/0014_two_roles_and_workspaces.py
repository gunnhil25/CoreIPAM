"""two-role user/admin model with session_version and per-user workspace_key

Revision ID: 0014_two_roles_and_workspaces
Revises: 0013_hardware_tracker_merge
Create Date: 2027-01-01 18:45:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0014_two_roles_and_workspaces"
down_revision: Union[str, None] = "0013_hardware_tracker_merge"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("session_version", sa.Integer(), nullable=False, server_default="1"))
    op.add_column("users", sa.Column("workspace_key", sa.String(64), nullable=False, server_default=""))

    conn = op.get_bind()
    conn.execute(sa.text("UPDATE users SET role = 'user' WHERE role != 'admin'"))

    rows = conn.execute(
        sa.text(
            "SELECT id FROM users "
            "ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, id ASC"
        )
    ).fetchall()
    for idx, row in enumerate(rows):
        uid = int(row[0])
        ws_key = "primary" if idx == 0 else f"user_{uid}"
        conn.execute(
            sa.text("UPDATE users SET workspace_key = :ws_key WHERE id = :uid"),
            {"ws_key": ws_key, "uid": uid},
        )


def downgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_column("workspace_key")
        batch_op.drop_column("session_version")
