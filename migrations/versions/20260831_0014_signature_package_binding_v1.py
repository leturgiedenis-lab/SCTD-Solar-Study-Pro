"""Bind signature requests to immutable contract packages.

Revision ID: 20260831_0014
Revises: 20260831_0013
"""
from alembic import op
import sqlalchemy as sa

revision = "20260831_0014"
down_revision = "20260831_0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("signature_requests_v1")}
    if "contract_document_package_version" not in columns:
        op.add_column("signature_requests_v1", sa.Column("contract_document_package_version", sa.Integer()))
    if "pdf_generation_id" not in columns:
        op.add_column("signature_requests_v1", sa.Column("pdf_generation_id", sa.String(80)))


def downgrade() -> None:
    op.drop_column("signature_requests_v1", "pdf_generation_id")
    op.drop_column("signature_requests_v1", "contract_document_package_version")