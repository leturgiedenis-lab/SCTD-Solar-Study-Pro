"""Add persistent electronic signature V1 records.

Revision ID: 20260831_0010
Revises: 20260806_0009
"""
from alembic import op
import sqlalchemy as sa

revision = "20260831_0010"
down_revision = "20260806_0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table("signature_requests_v1", sa.Column("id", sa.String(36), primary_key=True), sa.Column("project_id", sa.String(36), sa.ForeignKey("projets.id"), nullable=False), sa.Column("client_id", sa.String(36), sa.ForeignKey("clients.id"), nullable=False), sa.Column("token_hash", sa.String(64), nullable=False, unique=True), sa.Column("status", sa.String(32), nullable=False), sa.Column("created_at", sa.DateTime(timezone=True), nullable=False), sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False), sa.Column("opened_at", sa.DateTime(timezone=True)), sa.Column("completed_at", sa.DateTime(timezone=True)), sa.Column("revoked_at", sa.DateTime(timezone=True)), sa.Column("otp_hash", sa.String(64)), sa.Column("otp_expires_at", sa.DateTime(timezone=True)), sa.Column("otp_attempts", sa.Integer(), nullable=False, server_default="0"), sa.Column("otp_used_at", sa.DateTime(timezone=True)), sa.Column("otp_channel", sa.String(16)), sa.Column("consent_version", sa.String(80)))
    op.create_table("signature_documents_v1", sa.Column("id", sa.String(36), primary_key=True), sa.Column("signature_request_id", sa.String(36), sa.ForeignKey("signature_requests_v1.id"), nullable=False), sa.Column("quote_id", sa.String(120), nullable=False), sa.Column("quote_type", sa.String(16), nullable=False), sa.Column("quote_version", sa.Integer(), nullable=False), sa.Column("pdf_hash", sa.String(64), nullable=False), sa.Column("pdf_bytes", sa.LargeBinary(), nullable=False), sa.Column("generated_at", sa.DateTime(timezone=True), nullable=False), sa.Column("amount_ttc", sa.Float(), nullable=False), sa.Column("status", sa.String(16), nullable=False), sa.Column("signed_at", sa.DateTime(timezone=True)), sa.Column("signature_proof_id", sa.String(36)), sa.Column("signed_pdf_hash", sa.String(64)), sa.Column("signed_pdf_bytes", sa.LargeBinary()), sa.UniqueConstraint("signature_request_id", "quote_type", name="uq_signature_document_quote_type"))
    op.create_table("signature_proofs_v1", sa.Column("id", sa.String(36), primary_key=True), sa.Column("signature_request_id", sa.String(36), sa.ForeignKey("signature_requests_v1.id"), nullable=False), sa.Column("project_id", sa.String(36), sa.ForeignKey("projets.id"), nullable=False), sa.Column("client_id", sa.String(36), sa.ForeignKey("clients.id"), nullable=False), sa.Column("quote_id", sa.String(120), nullable=False), sa.Column("quote_type", sa.String(16), nullable=False), sa.Column("quote_version", sa.Integer(), nullable=False), sa.Column("document_hash", sa.String(64), nullable=False), sa.Column("amount_ttc", sa.Float(), nullable=False), sa.Column("signatory_name", sa.String(320), nullable=False), sa.Column("signatory_email", sa.String(320)), sa.Column("signatory_phone_masked", sa.String(40)), sa.Column("signature_method", sa.String(32), nullable=False), sa.Column("otp_channel", sa.String(16), nullable=False), sa.Column("consent_version", sa.String(80), nullable=False), sa.Column("consent_text_hash", sa.String(64), nullable=False), sa.Column("signed_at", sa.DateTime(timezone=True), nullable=False), sa.Column("ip_address", sa.String(64)), sa.Column("user_agent", sa.String(600)), sa.Column("proof_hash", sa.String(64), nullable=False))


def downgrade() -> None:
    op.drop_table("signature_proofs_v1")
    op.drop_table("signature_documents_v1")
    op.drop_table("signature_requests_v1")