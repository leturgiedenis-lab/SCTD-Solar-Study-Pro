"""wattuneed order detail v2

Revision ID: 20260731_0007
Revises: 20260731_0006
Create Date: 2026-07-31 16:20:00
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "20260731_0007"
down_revision: str | Sequence[str] | None = "20260731_0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _column_exists(inspector: sa.Inspector, table_name: str, column_name: str) -> bool:
    columns = inspector.get_columns(table_name)
    return any(col.get("name") == column_name for col in columns)


def _table_exists(inspector: sa.Inspector, table_name: str) -> bool:
    return table_name in inspector.get_table_names()


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    items_table = "supplier_order_items"
    if _table_exists(inspector, items_table):
        additions: list[tuple[str, sa.Column]] = [
            ("sku", sa.Column("sku", sa.String(length=160), nullable=True)),
            ("model", sa.Column("model", sa.String(length=180), nullable=True)),
            ("quantity_shipped", sa.Column("quantity_shipped", sa.Float(), nullable=True)),
            ("quantity_delivered", sa.Column("quantity_delivered", sa.Float(), nullable=True)),
            ("quantity_remaining", sa.Column("quantity_remaining", sa.Float(), nullable=True)),
            ("discount_amount", sa.Column("discount_amount", sa.Float(), nullable=True)),
            ("vat_rate", sa.Column("vat_rate", sa.Float(), nullable=True)),
            ("total_incl_tax", sa.Column("total_incl_tax", sa.Float(), nullable=True)),
            ("product_status", sa.Column("product_status", sa.String(length=120), nullable=True)),
            ("parcel_number", sa.Column("parcel_number", sa.String(length=160), nullable=True)),
            ("tracking_number", sa.Column("tracking_number", sa.String(length=200), nullable=True)),
            ("shipped_at", sa.Column("shipped_at", sa.DateTime(timezone=True), nullable=True)),
            ("serial_number", sa.Column("serial_number", sa.String(length=200), nullable=True)),
            ("image_url", sa.Column("image_url", sa.String(length=500), nullable=True)),
            ("raw_line_payload_json", sa.Column("raw_line_payload_json", sa.Text(), nullable=True)),
            ("date_creation", sa.Column("date_creation", sa.DateTime(timezone=True), nullable=True)),
            ("date_modification", sa.Column("date_modification", sa.DateTime(timezone=True), nullable=True)),
        ]
        for col_name, col in additions:
            if not _column_exists(inspector, items_table, col_name):
                op.add_column(items_table, col)

        if _column_exists(inspector, items_table, "date_creation"):
            op.execute("UPDATE supplier_order_items SET date_creation=CURRENT_TIMESTAMP WHERE date_creation IS NULL")
        if _column_exists(inspector, items_table, "date_modification"):
            op.execute("UPDATE supplier_order_items SET date_modification=CURRENT_TIMESTAMP WHERE date_modification IS NULL")

    history_table = "supplier_order_detail_history"
    if not _table_exists(inspector, history_table):
        op.create_table(
            history_table,
            sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
            sa.Column("supplier_order_id", sa.String(length=36), sa.ForeignKey("supplier_orders.id"), nullable=False),
            sa.Column("supplier_order_reference", sa.String(length=160), nullable=False),
            sa.Column("action_origin", sa.String(length=80), nullable=False, server_default="system"),
            sa.Column("actor_user", sa.String(length=120), nullable=False, server_default="system"),
            sa.Column("retrieved_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("refreshed_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("old_items_json", sa.Text(), nullable=True),
            sa.Column("new_items_json", sa.Text(), nullable=True),
            sa.Column("quantity_changes_json", sa.Text(), nullable=True),
            sa.Column("status_changes_json", sa.Text(), nullable=True),
            sa.Column("added_items_json", sa.Text(), nullable=True),
            sa.Column("removed_items_json", sa.Text(), nullable=True),
        )


def downgrade() -> None:
    # Keep audit and imported detail history by design.
    pass
