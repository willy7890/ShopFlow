"""Persist administrator-approved password recovery and audit history.

Revision ID: 8f62a7c19d4e
Revises: 5c78d3e91ab4
"""

import sqlalchemy as sa
from alembic import op


revision = "8f62a7c19d4e"
down_revision = "5c78d3e91ab4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())
    if "password_recovery_requests" not in tables:
        op.create_table(
            "password_recovery_requests",
            sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
            sa.Column("reference_hash", sa.String(length=64), nullable=False, unique=True),
            sa.Column("user_id", sa.String(length=36), nullable=True),
            sa.Column("account_id", sa.String(length=36), nullable=False),
            sa.Column("identity_type", sa.String(length=10), nullable=False),
            sa.Column("reason", sa.Text(), nullable=False),
            sa.Column("status", sa.String(length=20), nullable=False, server_default="pending"),
            sa.Column("delivery_status", sa.String(length=20), nullable=False, server_default="not_sent"),
            sa.Column("verification_method", sa.String(length=32), nullable=True),
            sa.Column("verification_notes", sa.Text(), nullable=True),
            sa.Column("approved_by_user_id", sa.String(length=36), nullable=True),
            sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("rejected_by_user_id", sa.String(length=36), nullable=True),
            sa.Column("rejected_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("rejection_reason", sa.Text(), nullable=True),
            sa.Column("reset_expires_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="SET NULL"),
            sa.ForeignKeyConstraint(["approved_by_user_id"], ["users.id"], ondelete="SET NULL"),
            sa.ForeignKeyConstraint(["rejected_by_user_id"], ["users.id"], ondelete="SET NULL"),
        )
    if "password_recovery_audit_events" not in tables:
        op.create_table(
            "password_recovery_audit_events",
            sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
            sa.Column("recovery_request_id", sa.String(length=36), nullable=False),
            sa.Column("actor_user_id", sa.String(length=36), nullable=True),
            sa.Column("action", sa.String(length=40), nullable=False),
            sa.Column("details_json", sa.Text(), nullable=False, server_default="{}"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["recovery_request_id"], ["password_recovery_requests.id"], ondelete="CASCADE"),
            sa.ForeignKeyConstraint(["actor_user_id"], ["users.id"], ondelete="SET NULL"),
        )
    if "password_recovery_attempts" not in tables:
        op.create_table(
            "password_recovery_attempts",
            sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
            sa.Column("operation", sa.String(length=20), nullable=False),
            sa.Column("requester_hash", sa.String(length=64), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        )

    expected_indexes = {
        "password_recovery_requests": [
            ("ix_password_recovery_user_submitted", ["user_id", "submitted_at"]),
            ("ix_password_recovery_status_submitted", ["status", "submitted_at"]),
            ("ix_password_recovery_requests_user_id", ["user_id"]),
        ],
        "password_recovery_audit_events": [
            ("ix_password_recovery_audit_request_created", ["recovery_request_id", "created_at"]),
            ("ix_password_recovery_audit_events_recovery_request_id", ["recovery_request_id"]),
        ],
        "password_recovery_attempts": [
            ("ix_password_recovery_attempt_rate", ["operation", "requester_hash", "created_at"]),
        ],
    }
    for table_name, indexes in expected_indexes.items():
        existing_indexes = {
            item["name"] for item in sa.inspect(bind).get_indexes(table_name)
        }
        for index_name, columns in indexes:
            if index_name not in existing_indexes:
                op.create_index(index_name, table_name, columns)
                existing_indexes.add(index_name)

    token_columns = {
        column["name"] for column in sa.inspect(bind).get_columns("password_reset_tokens")
    }
    if "recovery_request_id" not in token_columns:
        with op.batch_alter_table("password_reset_tokens") as batch:
            batch.add_column(sa.Column("recovery_request_id", sa.String(length=36), nullable=True))
            batch.create_foreign_key(
                "fk_password_reset_recovery_request",
                "password_recovery_requests",
                ["recovery_request_id"],
                ["id"],
                ondelete="SET NULL",
            )
            batch.create_index(
                "ix_password_reset_tokens_recovery_request_id",
                ["recovery_request_id"],
            )


def downgrade() -> None:
    raise RuntimeError("ShopFlow database migrations are forward-only to protect customer records.")
