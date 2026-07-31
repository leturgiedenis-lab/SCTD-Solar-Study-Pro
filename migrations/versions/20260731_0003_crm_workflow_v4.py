"""crm workflow v4 tables

Revision ID: 20260731_0003
Revises: 20260730_0002
Create Date: 2026-07-31 08:10:00
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "20260731_0003"
down_revision: str | Sequence[str] | None = "20260730_0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _table_exists(inspector: sa.Inspector, table_name: str) -> bool:
    return table_name in inspector.get_table_names()


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if not _table_exists(inspector, "crm_workflow_events_v4"):
        op.create_table(
            "crm_workflow_events_v4",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("client_id", sa.String(length=36), nullable=False),
            sa.Column("stage_label", sa.String(length=80), nullable=False),
            sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("metadata_json", sa.Text(), nullable=True),
            sa.Column("auto_generated", sa.Boolean(), nullable=False),
            sa.Column("source", sa.String(length=120), nullable=True),
            sa.Column("user_name", sa.String(length=160), nullable=False),
            sa.ForeignKeyConstraint(["client_id"], ["clients.id"]),
            sa.PrimaryKeyConstraint("id"),
        )

    if not _table_exists(inspector, "crm_client_invoices_v4"):
        op.create_table(
            "crm_client_invoices_v4",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("client_id", sa.String(length=36), nullable=False),
            sa.Column("invoice_type", sa.String(length=40), nullable=False),
            sa.Column("reference", sa.String(length=120), nullable=False),
            sa.Column("issue_date", sa.DateTime(timezone=True), nullable=False),
            sa.Column("due_date", sa.DateTime(timezone=True), nullable=True),
            sa.Column("amount_ht", sa.Float(), nullable=False),
            sa.Column("vat_json", sa.Text(), nullable=True),
            sa.Column("amount_ttc", sa.Float(), nullable=False),
            sa.Column("status", sa.String(length=40), nullable=False),
            sa.Column("notes", sa.Text(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["client_id"], ["clients.id"]),
            sa.PrimaryKeyConstraint("id"),
        )

    if not _table_exists(inspector, "crm_payment_links_v4"):
        op.create_table(
            "crm_payment_links_v4",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("client_id", sa.String(length=36), nullable=False),
            sa.Column("payment_id", sa.String(length=36), nullable=True),
            sa.Column("channel", sa.String(length=40), nullable=False),
            sa.Column("link_url", sa.String(length=600), nullable=True),
            sa.Column("qr_code_payload", sa.Text(), nullable=True),
            sa.Column("amount", sa.Float(), nullable=False),
            sa.Column("status", sa.String(length=40), nullable=False),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["client_id"], ["clients.id"]),
            sa.ForeignKeyConstraint(["payment_id"], ["crm_client_payments.id"]),
            sa.PrimaryKeyConstraint("id"),
        )

    if not _table_exists(inspector, "crm_reminders_v4"):
        op.create_table(
            "crm_reminders_v4",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("client_id", sa.String(length=36), nullable=False),
            sa.Column("reminder_type", sa.String(length=40), nullable=False),
            sa.Column("status", sa.String(length=40), nullable=False),
            sa.Column("due_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("payload_json", sa.Text(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["client_id"], ["clients.id"]),
            sa.PrimaryKeyConstraint("id"),
        )

    if not _table_exists(inspector, "crm_security_logs_v4"):
        op.create_table(
            "crm_security_logs_v4",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("action", sa.String(length=80), nullable=False),
            sa.Column("actor", sa.String(length=160), nullable=False),
            sa.Column("permissions", sa.Text(), nullable=True),
            sa.Column("target_type", sa.String(length=80), nullable=True),
            sa.Column("target_id", sa.String(length=80), nullable=True),
            sa.Column("details_json", sa.Text(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.PrimaryKeyConstraint("id"),
        )

    if not _table_exists(inspector, "crm_backup_snapshots_v4"):
        op.create_table(
            "crm_backup_snapshots_v4",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("created_by", sa.String(length=160), nullable=False),
            sa.Column("file_path", sa.String(length=700), nullable=False),
            sa.Column("file_size_bytes", sa.Integer(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.PrimaryKeyConstraint("id"),
        )


def downgrade() -> None:
    # Intentional no-op to protect production data.
    pass
