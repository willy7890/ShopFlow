from pydantic import BaseModel, ConfigDict, Field


class BusinessCreate(BaseModel):
    name: str = Field(min_length=2, max_length=180)
    business_type: str = Field(default="retail", max_length=60)
    operating_mode: str = Field(default="smart_inventory", pattern="^(smart_inventory|quick_sales)$")
    country_code: str = Field(default="TZ", min_length=2, max_length=2, pattern="^[A-Z]{2}$")
    currency: str = Field(default="TZS", min_length=3, max_length=3, pattern="^[A-Z]{3}$")


class BusinessOut(BaseModel):
    id: str
    name: str
    business_type: str
    country_code: str
    currency: str
    operating_mode: str
    address: str | None = None
    phone: str | None = None
    email: str | None = None
    tin_vat: str | None = None
    logo_url: str | None = None
    receipt_paper_size: str = "80mm"
    receipt_footer: str = "Thank you for shopping with us!"
    show_business_address: bool = True
    show_business_phone: bool = True
    show_business_email: bool = True
    show_business_tin_vat: bool = True
    model_config = ConfigDict(from_attributes=True)


class ReceiptSettingsOut(BaseModel):
    business_name: str
    address: str | None = None
    phone: str | None = None
    email: str | None = None
    tin_vat: str | None = None
    logo_url: str | None = None
    paper_size: str = "80mm"
    footer_message: str = "Thank you for shopping with us!"
    show_address: bool = True
    show_phone: bool = True
    show_email: bool = True
    show_tin_vat: bool = True


class ReceiptSettingsUpdate(BaseModel):
    business_name: str | None = Field(default=None, min_length=2, max_length=180)
    address: str | None = Field(default=None, max_length=255)
    phone: str | None = Field(default=None, max_length=32)
    email: str | None = Field(default=None, max_length=180)
    tin_vat: str | None = Field(default=None, max_length=80)
    logo_url: str | None = Field(default=None, max_length=2_000_000)
    paper_size: str | None = Field(default=None, pattern="^(80mm|A4)$")
    footer_message: str | None = Field(default=None, max_length=255)
    show_address: bool | None = None
    show_phone: bool | None = None
    show_email: bool | None = None
    show_tin_vat: bool | None = None


class StoreCreate(BaseModel):
    name: str = Field(min_length=2, max_length=180)
    code: str = Field(min_length=2, max_length=32, pattern="^[A-Za-z0-9_-]+$")
    address: str | None = Field(default=None, max_length=255)


class StoreOut(BaseModel):
    id: str
    business_id: str
    name: str
    code: str
    address: str | None
    model_config = ConfigDict(from_attributes=True)


class BusinessAccessOut(BaseModel):
    business_id: str
    business_name: str
    currency: str
    role: str
    store_ids: list[str]
    permissions: list[str]
    stores: list[StoreOut]
