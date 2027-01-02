"""persist sale item discounts

Revision ID: 5c78d3e91ab4
Revises: a91c5e7d2b40
Create Date: 2026-12-31
"""

import sqlalchemy as sa

from alembic import op

revision = "5c78d3e91ab4"
down_revision = "a91c5e7d2b40"
branch_labels = None
depends_on = None


def upgrade() -> None:
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("sale_items")}
    if "discount" not in columns:
        op.add_column(
            "sale_items",
            sa.Column("discount", sa.Numeric(18, 2), nullable=False, server_default="0"),
        )


def downgrade() -> None:
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("sale_items")}
    if "discount" in columns:
        op.drop_column("sale_items", "discount")
