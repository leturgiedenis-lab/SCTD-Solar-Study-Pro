"""Add final signed contract package.

Revision ID: 20260831_0016
Revises: 20260831_0015
"""
from alembic import op
import sqlalchemy as sa

revision = "20260831_0016"
down_revision = "20260831_0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "signed_contract_packages_v1",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("signature_request_id", sa.String(36), sa.ForeignKey("signature_requests_v1.id"), nullable=False),
        sa.Column("contract_document_package_id", sa.String(36), sa.ForeignKey("contract_document_packages_v1.id"), nullable=False),
        sa.Column("project_id", sa.String(36), sa.ForeignKey("projets.id"), nullable=False),
        sa.Column("client_id", sa.String(36), sa.ForeignKey("clients.id"), nullable=False),
        sa.Column("package_version", sa.Integer(), nullable=False),
        sa.Column("storage_ref", sa.String(700), nullable=False, unique=True),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("byte_length", sa.Integer(), nullable=False),
        sa.Column("package_hash", sa.String(64), nullable=False),
        sa.Column("proof_json", sa.Text(), nullable=False),
        sa.Column("proof_json_sha256", sa.String(64), nullable=False),
        sa.Column("documents_manifest_json", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("signature_request_id", name="uq_signed_contract_package_request"),
    )
    op.create_index("ix_signed_contract_packages_v1_signature_request_id", "signed_contract_packages_v1", ["signature_request_id"])
    op.create_index("ix_signed_contract_packages_v1_contract_document_package_id", "signed_contract_packages_v1", ["contract_document_package_id"])


def downgrade() -> None:
    op.drop_index("ix_signed_contract_packages_v1_contract_document_package_id", table_name="signed_contract_packages_v1")
    op.drop_index("ix_signed_contract_packages_v1_signature_request_id", table_name="signed_contract_packages_v1")
    op.drop_table("signed_contract_packages_v1")