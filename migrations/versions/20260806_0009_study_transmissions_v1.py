"""study transmissions v1

Revision ID: 20260806_0009
Revises: 20260731_0008
Create Date: 2026-08-06 15:45:00
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "20260806_0009"
down_revision: str | Sequence[str] | None = "20260731_0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _table_exists(inspector: sa.Inspector, table_name: str) -> bool:
    return table_name in inspector.get_table_names()


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if _table_exists(inspector, "study_transmissions_v1"):
        return

    op.create_table(
        "study_transmissions_v1",
        sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
        sa.Column("send_id", sa.String(length=80), nullable=False, unique=True),
        sa.Column("project_id", sa.String(length=36), sa.ForeignKey("projets.id"), nullable=True),
        sa.Column("client_id", sa.String(length=36), sa.ForeignKey("clients.id"), nullable=True),
        sa.Column("quote_reference", sa.String(length=160), nullable=False),
        sa.Column("quote_version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("pdf_filename", sa.String(length=300), nullable=False),
        sa.Column("pdf_sha256", sa.String(length=64), nullable=False),
        sa.Column("original_email_recipient", sa.String(length=320), nullable=True),
        sa.Column("actual_email_recipient", sa.String(length=320), nullable=True),
        sa.Column("email_subject", sa.String(length=300), nullable=True),
        sa.Column("email_status", sa.String(length=32), nullable=False, server_default="pending"),
        sa.Column("brevo_email_message_id", sa.String(length=160), nullable=True),
        sa.Column("original_sms_recipient", sa.String(length=40), nullable=True),
        sa.Column("actual_sms_recipient", sa.String(length=40), nullable=True),
        sa.Column("sms_status", sa.String(length=32), nullable=False, server_default="not_requested"),
        sa.Column("brevo_sms_message_id", sa.String(length=160), nullable=True),
        sa.Column("communication_mode", sa.String(length=20), nullable=False, server_default="test"),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("sent_by", sa.String(length=120), nullable=False, server_default="system"),
        sa.Column("error_code", sa.String(length=80), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("idempotency_key", sa.String(length=220), nullable=False),
        sa.Column("metadata_json", sa.Text(), nullable=True),
        sa.UniqueConstraint("idempotency_key", name="uq_study_transmission_idempotency"),
    )


def downgrade() -> None:
    # Keep transmission history for audit traceability.
    pass
