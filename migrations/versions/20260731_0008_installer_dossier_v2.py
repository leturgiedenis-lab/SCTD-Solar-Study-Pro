"""installer dossier v2

Revision ID: 20260731_0008
Revises: 20260731_0007
Create Date: 2026-07-31 18:05:00
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "20260731_0008"
down_revision: str | Sequence[str] | None = "20260731_0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _table_exists(inspector: sa.Inspector, table_name: str) -> bool:
    return table_name in inspector.get_table_names()


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if not _table_exists(inspector, "crm_installer_dossiers_v2"):
        op.create_table(
            "crm_installer_dossiers_v2",
            sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
            sa.Column("client_id", sa.String(length=36), sa.ForeignKey("clients.id"), nullable=False),
            sa.Column("project_reference", sa.String(length=120), nullable=True),
            sa.Column("generation_trigger", sa.String(length=80), nullable=False, server_default="manual"),
            sa.Column("status", sa.String(length=40), nullable=False, server_default="ACTIVE"),
            sa.Column("version_number", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("offline_ready", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("payload_json", sa.Text(), nullable=True),
            sa.Column("last_export_pdf_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("last_export_zip_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("generated_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint("client_id", name="uq_installer_dossier_client_v2"),
        )

    if not _table_exists(inspector, "crm_installer_dossier_history_v2"):
        op.create_table(
            "crm_installer_dossier_history_v2",
            sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
            sa.Column("dossier_id", sa.String(length=36), sa.ForeignKey("crm_installer_dossiers_v2.id"), nullable=False),
            sa.Column("client_id", sa.String(length=36), sa.ForeignKey("clients.id"), nullable=False),
            sa.Column("event_type", sa.String(length=80), nullable=False),
            sa.Column("event_origin", sa.String(length=80), nullable=False, server_default="system"),
            sa.Column("actor_user", sa.String(length=120), nullable=False, server_default="system"),
            sa.Column("old_payload_json", sa.Text(), nullable=True),
            sa.Column("new_payload_json", sa.Text(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("archived", sa.Boolean(), nullable=False, server_default=sa.false()),
        )

    if not _table_exists(inspector, "crm_installer_offline_sync_v2"):
        op.create_table(
            "crm_installer_offline_sync_v2",
            sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
            sa.Column("dossier_id", sa.String(length=36), sa.ForeignKey("crm_installer_dossiers_v2.id"), nullable=False),
            sa.Column("client_id", sa.String(length=36), sa.ForeignKey("clients.id"), nullable=False),
            sa.Column("sync_action", sa.String(length=80), nullable=False),
            sa.Column("payload_json", sa.Text(), nullable=True),
            sa.Column("status", sa.String(length=40), nullable=False, server_default="QUEUED"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("processed_at", sa.DateTime(timezone=True), nullable=True),
        )


def downgrade() -> None:
    # Keep dossier history for audit integrity.
    pass
