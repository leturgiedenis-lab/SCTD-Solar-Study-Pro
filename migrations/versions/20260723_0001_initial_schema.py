"""initial schema

Revision ID: 20260723_0001
Revises:
Create Date: 2026-07-23 00:00:00
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "20260723_0001"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _table_exists(inspector: sa.Inspector, table_name: str) -> bool:
    return table_name in inspector.get_table_names()


def _column_exists(inspector: sa.Inspector, table_name: str, column_name: str) -> bool:
    return any(column["name"] == column_name for column in inspector.get_columns(table_name))


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if not _table_exists(inspector, "clients"):
        op.create_table(
            "clients",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("reference", sa.String(length=32), nullable=False),
            sa.Column("type_client", sa.String(length=32), nullable=False),
            sa.Column("nom", sa.String(length=160), nullable=False),
            sa.Column("prenom", sa.String(length=160), nullable=True),
            sa.Column("raison_sociale", sa.String(length=200), nullable=True),
            sa.Column("email_principal", sa.String(length=320), nullable=True),
            sa.Column("telephone_principal", sa.String(length=40), nullable=True),
            sa.Column("statut", sa.String(length=32), nullable=False),
            sa.Column("date_creation", sa.DateTime(timezone=True), nullable=False),
            sa.Column("date_modification", sa.DateTime(timezone=True), nullable=False),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("reference"),
        )

    if not _table_exists(inspector, "etudes"):
        op.create_table(
            "etudes",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("reference", sa.String(length=32), nullable=False),
            sa.Column("client_id", sa.String(length=36), nullable=False),
            sa.Column("statut", sa.String(length=32), nullable=False),
            sa.Column("date_creation", sa.DateTime(timezone=True), nullable=False),
            sa.Column("date_modification", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["client_id"], ["clients.id"]),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("reference"),
        )

    if not _table_exists(inspector, "projets"):
        op.create_table(
            "projets",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("reference", sa.String(length=32), nullable=False),
            sa.Column("titre", sa.String(length=200), nullable=False),
            sa.Column("client_id", sa.String(length=36), nullable=False),
            sa.Column("etude_id", sa.String(length=36), nullable=False),
            sa.Column("statut", sa.String(length=32), nullable=False),
            sa.Column("date_creation", sa.DateTime(timezone=True), nullable=False),
            sa.Column("date_modification", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["client_id"], ["clients.id"]),
            sa.ForeignKeyConstraint(["etude_id"], ["etudes.id"]),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("reference"),
            sa.UniqueConstraint("etude_id", name="uq_projet_etude"),
        )

    if not _table_exists(inspector, "adresses_site"):
        op.create_table(
            "adresses_site",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("projet_id", sa.String(length=36), nullable=False),
            sa.Column("ligne_principale", sa.String(length=200), nullable=True),
            sa.Column("complement", sa.String(length=200), nullable=True),
            sa.Column("code_postal", sa.String(length=20), nullable=True),
            sa.Column("commune", sa.String(length=160), nullable=True),
            sa.Column("pays", sa.String(length=80), nullable=False),
            sa.Column("statut_completude", sa.String(length=32), nullable=False),
            sa.Column("date_creation", sa.DateTime(timezone=True), nullable=False),
            sa.Column("date_modification", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["projet_id"], ["projets.id"]),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("projet_id"),
        )

    if not _table_exists(inspector, "points_gps"):
        op.create_table(
            "points_gps",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("projet_id", sa.String(length=36), nullable=False),
            sa.Column("latitude", sa.Float(), nullable=True),
            sa.Column("longitude", sa.Float(), nullable=True),
            sa.Column("systeme_coordonnees", sa.String(length=40), nullable=True),
            sa.Column("statut", sa.String(length=32), nullable=False),
            sa.Column("date_validation", sa.DateTime(timezone=True), nullable=True),
            sa.Column("date_creation", sa.DateTime(timezone=True), nullable=False),
            sa.Column("date_modification", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["projet_id"], ["projets.id"]),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("projet_id"),
        )
    elif not _column_exists(inspector, "points_gps", "date_validation"):
        op.add_column(
            "points_gps",
            sa.Column("date_validation", sa.DateTime(timezone=True), nullable=True),
        )


def downgrade() -> None:
    # Intentional no-op: keep existing data safe when rolling back revision metadata.
    pass
