"""Add immutable contract document package storage records.

Revision ID: 20260831_0012
Revises: 20260831_0011
"""
from alembic import op
import sqlalchemy as sa

revision = "20260831_0012"
down_revision = "20260831_0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "contract_document_packages_v1",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("project_id", sa.String(36), sa.ForeignKey("projets.id"), nullable=False),
        sa.Column("client_id", sa.String(36), sa.ForeignKey("clients.id"), nullable=False),
        sa.Column("package_version", sa.Integer(), nullable=False),
        sa.Column("pdf_generation_id", sa.String(80), nullable=False),
        sa.Column("source_context_hash", sa.String(64)),
        sa.Column("renderer_version", sa.String(80)),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("project_id", "package_version", name="uq_contract_package_project_version"),
    )
    op.create_table(
        "contract_documents_v1",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("package_id", sa.String(36), sa.ForeignKey("contract_document_packages_v1.id"), nullable=False),
        sa.Column("document_type", sa.String(32), nullable=False),
        sa.Column("project_id", sa.String(36), sa.ForeignKey("projets.id"), nullable=False),
        sa.Column("client_id", sa.String(36), sa.ForeignKey("clients.id"), nullable=False),
        sa.Column("pdf_generation_id", sa.String(80), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("byte_length", sa.Integer(), nullable=False),
        sa.Column("storage_ref", sa.String(700), nullable=False, unique=True),
        sa.Column("generated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("metadata_json", sa.Text(), nullable=False),
    )
    op.create_index("ix_contract_documents_v1_package_id", "contract_documents_v1", ["package_id"])
    op.create_index("ix_contract_document_packages_v1_project_id", "contract_document_packages_v1", ["project_id"])


def downgrade() -> None:
    op.drop_index("ix_contract_document_packages_v1_project_id", table_name="contract_document_packages_v1")
    op.drop_index("ix_contract_documents_v1_package_id", table_name="contract_documents_v1")
    op.drop_table("contract_documents_v1")
    op.drop_table("contract_document_packages_v1")