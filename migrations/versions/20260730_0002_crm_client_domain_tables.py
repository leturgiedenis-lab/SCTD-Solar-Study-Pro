"""crm client domain tables

Revision ID: 20260730_0002
Revises: 20260723_0001
Create Date: 2026-07-30 00:02:00
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "20260730_0002"
down_revision: str | Sequence[str] | None = "20260723_0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _table_exists(inspector: sa.Inspector, table_name: str) -> bool:
    return table_name in inspector.get_table_names()


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if not _table_exists(inspector, "crm_client_profiles"):
        op.create_table(
            "crm_client_profiles",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("client_id", sa.String(length=36), nullable=False),
            sa.Column("workflow_status", sa.String(length=80), nullable=False),
            sa.Column("installer_name", sa.String(length=160), nullable=True),
            sa.Column("installation_date", sa.DateTime(timezone=True), nullable=True),
            sa.Column("installation_power_kwc", sa.Float(), nullable=True),
            sa.Column("battery_label", sa.String(length=120), nullable=True),
            sa.Column("quote_total_ht", sa.Float(), nullable=True),
            sa.Column("quote_total_vat", sa.Float(), nullable=True),
            sa.Column("quote_total_ttc", sa.Float(), nullable=True),
            sa.Column("wattuneed_reference", sa.String(length=160), nullable=True),
            sa.Column("wattuneed_amount_ttc", sa.Float(), nullable=True),
            sa.Column("supplier_order_status", sa.String(length=80), nullable=True),
            sa.Column("remaining_to_pay", sa.Float(), nullable=True),
            sa.Column("payment_status", sa.String(length=40), nullable=False),
            sa.Column("service_status", sa.String(length=40), nullable=False),
            sa.Column("billing_address_line", sa.String(length=220), nullable=True),
            sa.Column("billing_postal_code", sa.String(length=20), nullable=True),
            sa.Column("billing_city", sa.String(length=160), nullable=True),
            sa.Column("housing_type", sa.String(length=120), nullable=True),
            sa.Column("annual_consumption_kwh", sa.Integer(), nullable=True),
            sa.Column("meter_type", sa.String(length=40), nullable=True),
            sa.Column("notes", sa.Text(), nullable=True),
            sa.Column("lead_origin", sa.String(length=160), nullable=True),
            sa.Column("sales_owner", sa.String(length=160), nullable=True),
            sa.Column("raw_client_import_text", sa.Text(), nullable=True),
            sa.Column("validated_fields_json", sa.Text(), nullable=True),
            sa.Column("last_updated_by", sa.String(length=120), nullable=True),
            sa.Column("date_creation", sa.DateTime(timezone=True), nullable=False),
            sa.Column("date_modification", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["client_id"], ["clients.id"]),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("client_id", name="uq_crm_client_profile_client"),
        )

    if not _table_exists(inspector, "crm_client_planning"):
        op.create_table(
            "crm_client_planning",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("client_id", sa.String(length=36), nullable=False),
            sa.Column("planned_date", sa.DateTime(timezone=True), nullable=True),
            sa.Column("planned_time", sa.String(length=20), nullable=True),
            sa.Column("estimated_duration_hours", sa.Float(), nullable=True),
            sa.Column("installer_name", sa.String(length=160), nullable=True),
            sa.Column("team_name", sa.String(length=160), nullable=True),
            sa.Column("vehicle_name", sa.String(length=120), nullable=True),
            sa.Column("intervention_status", sa.String(length=40), nullable=False),
            sa.Column("comment", sa.Text(), nullable=True),
            sa.Column("client_confirmation", sa.Boolean(), nullable=False),
            sa.Column("date_creation", sa.DateTime(timezone=True), nullable=False),
            sa.Column("date_modification", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["client_id"], ["clients.id"]),
            sa.PrimaryKeyConstraint("id"),
        )

    if not _table_exists(inspector, "crm_client_payments"):
        op.create_table(
            "crm_client_payments",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("client_id", sa.String(length=36), nullable=False),
            sa.Column("payment_type", sa.String(length=80), nullable=True),
            sa.Column("expected_date", sa.DateTime(timezone=True), nullable=True),
            sa.Column("received_date", sa.DateTime(timezone=True), nullable=True),
            sa.Column("amount", sa.Float(), nullable=False),
            sa.Column("payment_method", sa.String(length=80), nullable=True),
            sa.Column("reference", sa.String(length=160), nullable=True),
            sa.Column("status", sa.String(length=40), nullable=False),
            sa.Column("proof_document_path", sa.String(length=600), nullable=True),
            sa.Column("note", sa.Text(), nullable=True),
            sa.Column("date_creation", sa.DateTime(timezone=True), nullable=False),
            sa.Column("date_modification", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["client_id"], ["clients.id"]),
            sa.PrimaryKeyConstraint("id"),
        )

    if not _table_exists(inspector, "crm_client_sav_tickets"):
        op.create_table(
            "crm_client_sav_tickets",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("client_id", sa.String(length=36), nullable=False),
            sa.Column("ticket_number", sa.String(length=80), nullable=False),
            sa.Column("opened_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("priority", sa.String(length=40), nullable=False),
            sa.Column("description", sa.Text(), nullable=True),
            sa.Column("photos_json", sa.Text(), nullable=True),
            sa.Column("concerned_material", sa.Text(), nullable=True),
            sa.Column("diagnostic", sa.Text(), nullable=True),
            sa.Column("planned_intervention_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("technician", sa.String(length=160), nullable=True),
            sa.Column("status", sa.String(length=40), nullable=False),
            sa.Column("resolution", sa.Text(), nullable=True),
            sa.Column("date_modification", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["client_id"], ["clients.id"]),
            sa.PrimaryKeyConstraint("id"),
        )

    if not _table_exists(inspector, "crm_client_documents"):
        op.create_table(
            "crm_client_documents",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("client_id", sa.String(length=36), nullable=False),
            sa.Column("document_type", sa.String(length=80), nullable=False),
            sa.Column("label", sa.String(length=200), nullable=True),
            sa.Column("path_or_storage_id", sa.String(length=700), nullable=True),
            sa.Column("source", sa.String(length=80), nullable=True),
            sa.Column("linked_reference", sa.String(length=160), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["client_id"], ["clients.id"]),
            sa.PrimaryKeyConstraint("id"),
        )

    if not _table_exists(inspector, "crm_client_history_events"):
        op.create_table(
            "crm_client_history_events",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("client_id", sa.String(length=36), nullable=False),
            sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("user_name", sa.String(length=160), nullable=False),
            sa.Column("action", sa.String(length=120), nullable=False),
            sa.Column("old_value", sa.Text(), nullable=True),
            sa.Column("new_value", sa.Text(), nullable=True),
            sa.Column("source", sa.String(length=120), nullable=True),
            sa.ForeignKeyConstraint(["client_id"], ["clients.id"]),
            sa.PrimaryKeyConstraint("id"),
        )


def downgrade() -> None:
    # Intentional no-op: keep existing data safe when rolling back revision metadata.
    pass
