"""receipts and business receipt settings

Revision ID: a91c5e7d2b40
Revises: 2a71cc9e4b10
Create Date: 2026-12-31
"""

import sqlalchemy as sa

from alembic import op

revision = "a91c5e7d2b40"
down_revision = "2a71cc9e4b10"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = inspector.get_table_names()
    if "businesses" in tables:
        columns = {column["name"] for column in inspector.get_columns("businesses")}
        additions = {
            "address": "ALTER TABLE businesses ADD COLUMN address VARCHAR(255)",
            "phone": "ALTER TABLE businesses ADD COLUMN phone VARCHAR(32)",
            "email": "ALTER TABLE businesses ADD COLUMN email VARCHAR(180)",
            "tin_vat": "ALTER TABLE businesses ADD COLUMN tin_vat VARCHAR(80)",
            "logo_url": "ALTER TABLE businesses ADD COLUMN logo_url TEXT",
            "receipt_paper_size": "ALTER TABLE businesses ADD COLUMN receipt_paper_size VARCHAR(10) NOT NULL DEFAULT '80mm'",
            "receipt_footer": "ALTER TABLE businesses ADD COLUMN receipt_footer VARCHAR(255) NOT NULL DEFAULT 'Thank you for shopping with us!'",
            "show_business_address": "ALTER TABLE businesses ADD COLUMN show_business_address BOOLEAN NOT NULL DEFAULT TRUE",
            "show_business_phone": "ALTER TABLE businesses ADD COLUMN show_business_phone BOOLEAN NOT NULL DEFAULT TRUE",
            "show_business_email": "ALTER TABLE businesses ADD COLUMN show_business_email BOOLEAN NOT NULL DEFAULT TRUE",
            "show_business_tin_vat": "ALTER TABLE businesses ADD COLUMN show_business_tin_vat BOOLEAN NOT NULL DEFAULT TRUE",
        }
        for name, statement in additions.items():
            if name not in columns:
                op.execute(statement)
    if "receipts" not in tables:
        op.create_table(
            "receipts",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("business_id", sa.String(length=36), nullable=False),
            sa.Column("sale_id", sa.String(length=36), nullable=False),
            sa.Column("receipt_number", sa.String(length=40), nullable=False),
            sa.Column("generated_by", sa.String(length=36), nullable=True),
            sa.Column("print_count", sa.Integer(), nullable=False),
            sa.Column("reprint_count", sa.Integer(), nullable=False),
            sa.Column("last_printed_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("snapshot", sa.JSON(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["business_id"], ["businesses.id"], ondelete="CASCADE"),
            sa.ForeignKeyConstraint(["generated_by"], ["users.id"], ondelete="SET NULL"),
            sa.ForeignKeyConstraint(["sale_id"], ["sales.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("business_id", "receipt_number", name="uq_receipt_business_number"),
            sa.UniqueConstraint("sale_id", name="uq_receipt_sale"),
        )
        op.create_index("ix_receipts_business_id", "receipts", ["business_id"])
        op.create_index("ix_receipts_sale_id", "receipts", ["sale_id"])
        op.create_index("ix_receipts_business_created", "receipts", ["business_id", "created_at"])


def downgrade() -> None:
    bind = op.get_bind()
    if "receipts" in sa.inspect(bind).get_table_names():
        op.drop_table("receipts")
    # Business receipt-profile columns are left in place on downgrade (additive, nullable/defaulted).
