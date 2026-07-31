"""project orchestrator v1 core tables

Revision ID: 20260731_0006
Revises: 20260731_0005
Create Date: 2026-07-31 20:30:00
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


revision: str = "20260731_0006"
down_revision: str | Sequence[str] | None = "20260731_0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _table_exists(inspector: sa.Inspector, table_name: str) -> bool:
    return table_name in inspector.get_table_names()


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if not _table_exists(inspector, "project_states_v1"):
        op.create_table(
            "project_states_v1",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("project_id", sa.String(length=36), nullable=False),
            sa.Column("project_reference", sa.String(length=32), nullable=False),
            sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("snapshot_json", sa.Text(), nullable=False, server_default="{}"),
            sa.Column("last_event_type", sa.String(length=80), nullable=False, server_default="project.created"),
            sa.Column("last_actor", sa.String(length=120), nullable=False, server_default="system"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["project_id"], ["projets.id"]),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("project_id", name="uq_project_state_project"),
        )

    if not _table_exists(inspector, "project_events_v1"):
        op.create_table(
            "project_events_v1",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("project_id", sa.String(length=36), nullable=False),
            sa.Column("event_type", sa.String(length=80), nullable=False),
            sa.Column("source_module", sa.String(length=60), nullable=False),
            sa.Column("actor", sa.String(length=120), nullable=False, server_default="system"),
            sa.Column("payload_json", sa.Text(), nullable=True),
            sa.Column("state_version", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["project_id"], ["projets.id"]),
            sa.PrimaryKeyConstraint("id"),
        )

    if not _table_exists(inspector, "project_rule_executions_v1"):
        op.create_table(
            "project_rule_executions_v1",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("project_id", sa.String(length=36), nullable=False),
            sa.Column("rule_key", sa.String(length=80), nullable=False),
            sa.Column("trigger_event", sa.String(length=80), nullable=False),
            sa.Column("actor", sa.String(length=120), nullable=False, server_default="system"),
            sa.Column("status", sa.String(length=20), nullable=False, server_default="EXECUTED"),
            sa.Column("details_json", sa.Text(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["project_id"], ["projets.id"]),
            sa.PrimaryKeyConstraint("id"),
        )

    if not _table_exists(inspector, "project_tasks_v1"):
        op.create_table(
            "project_tasks_v1",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("project_id", sa.String(length=36), nullable=False),
            sa.Column("module", sa.String(length=60), nullable=False),
            sa.Column("title", sa.String(length=240), nullable=False),
            sa.Column("assignee_role", sa.String(length=60), nullable=False),
            sa.Column("assignee_user", sa.String(length=120), nullable=True),
            sa.Column("status", sa.String(length=20), nullable=False, server_default="OPEN"),
            sa.Column("actor", sa.String(length=120), nullable=False, server_default="system"),
            sa.Column("metadata_json", sa.Text(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["project_id"], ["projets.id"]),
            sa.PrimaryKeyConstraint("id"),
        )

    if not _table_exists(inspector, "project_notifications_v1"):
        op.create_table(
            "project_notifications_v1",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("project_id", sa.String(length=36), nullable=False),
            sa.Column("audience_role", sa.String(length=60), nullable=False),
            sa.Column("audience_user", sa.String(length=120), nullable=True),
            sa.Column("status", sa.String(length=20), nullable=False, server_default="UNREAD"),
            sa.Column("event_type", sa.String(length=80), nullable=False, server_default="notification.generated"),
            sa.Column("message", sa.String(length=500), nullable=False),
            sa.Column("actor", sa.String(length=120), nullable=False, server_default="system"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["project_id"], ["projets.id"]),
            sa.PrimaryKeyConstraint("id"),
        )


def downgrade() -> None:
    # Keep full timeline/audit continuity: no destructive downgrade.
    pass
