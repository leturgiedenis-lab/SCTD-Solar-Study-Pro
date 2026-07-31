"""wattuneed journal columns

Revision ID: 20260731_0005
Revises: 20260731_0004
Create Date: 2026-07-31 12:05:00
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "20260731_0005"
down_revision: str | Sequence[str] | None = "20260731_0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _column_exists(inspector: sa.Inspector, table_name: str, column_name: str) -> bool:
    columns = inspector.get_columns(table_name)
    return any(col.get("name") == column_name for col in columns)


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    table_name = "wattuneed_match_decision_logs"
    if table_name not in inspector.get_table_names():
        return

    if not _column_exists(inspector, table_name, "actor_user"):
        op.add_column(table_name, sa.Column("actor_user", sa.String(length=120), nullable=True))
        op.execute("UPDATE wattuneed_match_decision_logs SET actor_user='local-user' WHERE actor_user IS NULL")

    if not _column_exists(inspector, table_name, "old_client_id"):
        op.add_column(table_name, sa.Column("old_client_id", sa.String(length=36), nullable=True))

    if not _column_exists(inspector, table_name, "new_client_id"):
        op.add_column(table_name, sa.Column("new_client_id", sa.String(length=36), nullable=True))

    if not _column_exists(inspector, table_name, "reason_text"):
        op.add_column(table_name, sa.Column("reason_text", sa.String(length=500), nullable=True))


def downgrade() -> None:
    # Intentionally no-op to preserve audit trail.
    pass
