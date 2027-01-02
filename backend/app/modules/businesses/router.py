from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import (
    get_business_membership,
    get_current_user,
    is_trusted_super_admin,
    PLATFORM_PERMISSIONS,
    require_roles,
)
from app.modules.auth.models import User
from app.modules.businesses.models import Business, Membership, Store
from app.modules.businesses.schemas import (
    BusinessAccessOut,
    BusinessCreate,
    BusinessOut,
    ReceiptSettingsOut,
    ReceiptSettingsUpdate,
    StoreCreate,
    StoreOut,
)

router = APIRouter()


@router.get("/access", response_model=list[BusinessAccessOut])
def list_business_access(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if is_trusted_super_admin(current_user):
        businesses = db.query(Business).order_by(Business.name).all()
        access = []
        for business in businesses:
            stores = (
                db.query(Store)
                .filter(Store.business_id == business.id, Store.is_active.is_(True))
                .order_by(Store.name)
                .all()
            )
            access.append(
                BusinessAccessOut(
                    business_id=business.id,
                    business_name=business.name,
                    currency=business.currency,
                    role="owner",
                    store_ids=[store.id for store in stores],
                    permissions=PLATFORM_PERMISSIONS.copy(),
                    stores=stores,
                )
            )
        return access

    memberships = (
        db.query(Membership, Business)
        .join(Business, Business.id == Membership.business_id)
        .filter(
            Membership.user_id == current_user.id,
            Membership.is_active.is_(True),
            Business.is_active.is_(True),
        )
        .order_by(Business.name)
        .all()
    )
    access = []
    for membership, business in memberships:
        stores_query = db.query(Store).filter(Store.business_id == business.id, Store.is_active.is_(True))
        if membership.role != "owner":
            stores_query = stores_query.filter(Store.id.in_(membership.store_access or []))
        stores = stores_query.order_by(Store.name).all()
        store_ids = [store.id for store in stores]
        access.append(
            BusinessAccessOut(
                business_id=business.id,
                business_name=business.name,
                currency=business.currency,
                role=membership.role,
                store_ids=store_ids,
                permissions=list(membership.permissions or []),
                stores=stores,
            )
        )
    return access


@router.get("", response_model=list[BusinessOut])
def list_businesses(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if is_trusted_super_admin(current_user):
        return db.query(Business).order_by(Business.created_at.desc()).all()
    return (
        db.query(Business)
        .join(Membership, Membership.business_id == Business.id)
        .filter(Membership.user_id == current_user.id, Membership.is_active.is_(True), Business.is_active.is_(True))
        .all()
    )


@router.post("", response_model=BusinessOut, status_code=201)
def create_business(
    payload: BusinessCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    business = Business(
        name=payload.name.strip(),
        business_type=payload.business_type,
        country_code=payload.country_code,
        currency=payload.currency,
        operating_mode=payload.operating_mode,
    )
    db.add(business)
    db.flush()
    store = Store(business_id=business.id, name="Main Store", code="MAIN")
    db.add(store)
    db.flush()
    db.add(Membership(business_id=business.id, user_id=current_user.id, role="owner", store_access=[store.id]))
    db.commit()
    db.refresh(business)
    return business


def _receipt_settings(business: Business) -> ReceiptSettingsOut:
    return ReceiptSettingsOut(
        business_name=business.name,
        address=business.address,
        phone=business.phone,
        email=business.email,
        tin_vat=business.tin_vat,
        logo_url=business.logo_url,
        paper_size=business.receipt_paper_size or "80mm",
        footer_message=business.receipt_footer or "Thank you for shopping with us!",
        show_address=business.show_business_address if business.show_business_address is not None else True,
        show_phone=business.show_business_phone if business.show_business_phone is not None else True,
        show_email=business.show_business_email if business.show_business_email is not None else True,
        show_tin_vat=business.show_business_tin_vat if business.show_business_tin_vat is not None else True,
    )


@router.get("/receipt-settings", response_model=ReceiptSettingsOut)
def get_receipt_settings(
    membership: Membership = Depends(get_business_membership),
    db: Session = Depends(get_db),
):
    business = db.get(Business, membership.business_id)
    if not business:
        raise HTTPException(status_code=404, detail="Business not found.")
    return _receipt_settings(business)


@router.put("/receipt-settings", response_model=ReceiptSettingsOut)
def update_receipt_settings(
    payload: ReceiptSettingsUpdate,
    membership: Membership = Depends(require_roles("owner", "business_manager", "manager", "store_manager")),
    db: Session = Depends(get_db),
):
    business = db.get(Business, membership.business_id)
    if not business:
        raise HTTPException(status_code=404, detail="Business not found.")
    provided = payload.model_fields_set
    if "business_name" in provided and payload.business_name and payload.business_name.strip():
        business.name = payload.business_name.strip()
    if "address" in provided:
        business.address = payload.address.strip() if payload.address else None
    if "phone" in provided:
        business.phone = payload.phone.strip() if payload.phone else None
    if "email" in provided:
        business.email = payload.email.strip() if payload.email else None
    if "tin_vat" in provided:
        business.tin_vat = payload.tin_vat.strip() if payload.tin_vat else None
    if "logo_url" in provided:
        business.logo_url = payload.logo_url or None
    if "paper_size" in provided and payload.paper_size:
        business.receipt_paper_size = payload.paper_size
    if "footer_message" in provided:
        business.receipt_footer = payload.footer_message.strip() if payload.footer_message else "Thank you for shopping with us!"
    if "show_address" in provided and payload.show_address is not None:
        business.show_business_address = payload.show_address
    if "show_phone" in provided and payload.show_phone is not None:
        business.show_business_phone = payload.show_phone
    if "show_email" in provided and payload.show_email is not None:
        business.show_business_email = payload.show_email
    if "show_tin_vat" in provided and payload.show_tin_vat is not None:
        business.show_business_tin_vat = payload.show_tin_vat
    db.commit()
    db.refresh(business)
    return _receipt_settings(business)


@router.get("/{business_id}/stores", response_model=list[StoreOut])
def list_stores(
    business_id: str,
    membership: Membership = Depends(get_business_membership),
    db: Session = Depends(get_db),
):
    if membership.business_id != business_id:
        raise HTTPException(status_code=403, detail="Business context does not match")
    query = db.query(Store).filter(Store.business_id == business_id, Store.is_active.is_(True))
    if membership.role != "owner":
        query = query.filter(Store.id.in_(membership.store_access or []))
    return query.all()


@router.post("/{business_id}/stores", response_model=StoreOut, status_code=201)
def create_store(
    business_id: str,
    payload: StoreCreate,
    membership: Membership = Depends(require_roles("owner", "business_manager")),
    db: Session = Depends(get_db),
):
    if membership.business_id != business_id:
        raise HTTPException(status_code=403, detail="Business context does not match")
    if db.query(Store).filter(Store.business_id == business_id, Store.code == payload.code.upper()).first():
        raise HTTPException(status_code=409, detail="Store code already exists in this business")
    store = Store(
        business_id=business_id,
        name=payload.name.strip(),
        code=payload.code.upper(),
        address=payload.address,
    )
    db.add(store)
    db.commit()
    db.refresh(store)
    return store
