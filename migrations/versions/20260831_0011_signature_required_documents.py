"""Require frozen contractual documents in signature V1.

Revision ID: 20260831_0011
Revises: 20260831_0010
"""
from alembic import op
import sqlalchemy as sa

revision = "20260831_0011"
down_revision = "20260831_0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("signature_documents_v1", sa.Column("required", sa.Boolean(), nullable=False, server_default=sa.true()))
    op.add_column("signature_documents_v1", sa.Column("is_signable", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("signature_documents_v1", sa.Column("accepted_at", sa.DateTime(timezone=True)))
    op.add_column("signature_proofs_v1", sa.Column("accepted_document_hashes_json", sa.Text(), nullable=False, server_default="[]"))


def downgrade() -> None:
    op.drop_column("signature_proofs_v1", "accepted_document_hashes_json")
    op.drop_column("signature_documents_v1", "accepted_at")
    op.drop_column("signature_documents_v1", "is_signable")
    op.drop_column("signature_documents_v1", "required")