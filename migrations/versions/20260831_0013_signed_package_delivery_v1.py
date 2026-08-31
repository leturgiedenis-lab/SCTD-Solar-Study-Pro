"""Add signed package delivery records.

Revision ID: 20260831_0013
Revises: 20260831_0012
"""
from alembic import op
import sqlalchemy as sa

revision = "20260831_0013"
down_revision = "20260831_0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("signature_requests_v1")}
    if "contract_document_package_id" not in columns:
        # SQLite cannot add a foreign-key constraint with ALTER TABLE; the ORM relation
        # is still enforced by package/request binding validation in the service layer.
        op.add_column("signature_requests_v1", sa.Column("contract_document_package_id", sa.String(36), nullable=True))
    op.create_table(
        "signed_package_deliveries_v1",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("signature_request_id", sa.String(36), sa.ForeignKey("signature_requests_v1.id"), nullable=False),
        sa.Column("package_id", sa.String(36), sa.ForeignKey("contract_document_packages_v1.id"), nullable=False),
        sa.Column("client_id", sa.String(36), sa.ForeignKey("clients.id"), nullable=False),
        sa.Column("project_id", sa.String(36), sa.ForeignKey("projets.id"), nullable=False),
        sa.Column("recipient_type", sa.String(16), nullable=False),
        sa.Column("recipient_email", sa.String(320), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True)),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("provider_message_id", sa.String(160)),
        sa.Column("error_code", sa.String(80)),
        sa.Column("error_message", sa.Text()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("signature_request_id", "recipient_type", name="uq_signed_delivery_request_recipient"),
    )


def downgrade() -> None:
    op.drop_table("signed_package_deliveries_v1")
    op.drop_column("signature_requests_v1", "contract_document_package_id")