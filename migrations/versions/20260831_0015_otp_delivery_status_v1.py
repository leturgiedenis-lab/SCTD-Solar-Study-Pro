"""Track signature OTP delivery states.

Revision ID: 20260831_0015
Revises: 20260831_0014
"""
from alembic import op
import sqlalchemy as sa

revision = "20260831_0015"
down_revision = "20260831_0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("signature_requests_v1")}
    if "otp_status" not in columns:
        op.add_column("signature_requests_v1", sa.Column("otp_status", sa.String(16), nullable=False, server_default="NOT_REQUESTED"))
    if "otp_provider_message_id" not in columns:
        op.add_column("signature_requests_v1", sa.Column("otp_provider_message_id", sa.String(160)))
    if "otp_error_code" not in columns:
        op.add_column("signature_requests_v1", sa.Column("otp_error_code", sa.String(80)))


def downgrade() -> None:
    op.drop_column("signature_requests_v1", "otp_error_code")
    op.drop_column("signature_requests_v1", "otp_provider_message_id")
    op.drop_column("signature_requests_v1", "otp_status")