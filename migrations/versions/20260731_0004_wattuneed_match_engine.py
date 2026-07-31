"""wattuneed match engine tables

Revision ID: 20260731_0004
Revises: 20260731_0003
Create Date: 2026-07-31 11:00:00
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "20260731_0004"
down_revision: str | Sequence[str] | None = "20260731_0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _table_exists(inspector: sa.Inspector, table_name: str) -> bool:
    return table_name in inspector.get_table_names()


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if not _table_exists(inspector, "wattuneed_match_learning_rules"):
        op.create_table(
            "wattuneed_match_learning_rules",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("field_key", sa.String(length=60), nullable=False),
            sa.Column("order_value_norm", sa.String(length=240), nullable=False),
            sa.Column("client_value_norm", sa.String(length=240), nullable=False),
            sa.Column("success_count", sa.Integer(), nullable=False),
            sa.Column("failure_count", sa.Integer(), nullable=False),
            sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("field_key", "order_value_norm", "client_value_norm", name="uq_wtn_match_learning_triplet"),
        )

    if not _table_exists(inspector, "wattuneed_match_decision_logs"):
        op.create_table(
            "wattuneed_match_decision_logs",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("run_id", sa.String(length=36), nullable=True),
            sa.Column("supplier_order_reference", sa.String(length=140), nullable=False),
            sa.Column("action", sa.String(length=40), nullable=False),
            sa.Column("client_id", sa.String(length=36), nullable=True),
            sa.Column("score", sa.Integer(), nullable=False),
            sa.Column("match_state", sa.String(length=40), nullable=False),
            sa.Column("reasons_json", sa.Text(), nullable=True),
            sa.Column("differences_json", sa.Text(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["run_id"], ["wattuneed_sync_runs.id"]),
            sa.ForeignKeyConstraint(["client_id"], ["clients.id"]),
            sa.PrimaryKeyConstraint("id"),
        )

    if not _table_exists(inspector, "wattuneed_material_gaps"):
        op.create_table(
            "wattuneed_material_gaps",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("supplier_order_reference", sa.String(length=140), nullable=False),
            sa.Column("client_id", sa.String(length=36), nullable=True),
            sa.Column("planned_json", sa.Text(), nullable=True),
            sa.Column("ordered_json", sa.Text(), nullable=True),
            sa.Column("received_json", sa.Text(), nullable=True),
            sa.Column("installed_json", sa.Text(), nullable=True),
            sa.Column("gaps_json", sa.Text(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["client_id"], ["clients.id"]),
            sa.PrimaryKeyConstraint("id"),
        )


def downgrade() -> None:
    # No automatic downgrade to protect data quality logs.
    pass
