from uuid import uuid4

from fastapi.testclient import TestClient

from app.main import app
from auth_test_support import register_verified_account

client = TestClient(app)


def test_receipt_flow_persists_discounts_and_reprints_without_stock_changes():
    test_id = uuid4().hex
    payload, _ = register_verified_account(
        client, full_name="Receipt Clerk", email=f"receipt-{test_id}@example.com",
        password="StrongPass123!", business_name=f"Receipt Shop {test_id}",
    )
    token = payload["access_token"]
    businesses = client.get("/api/v1/businesses", headers={"Authorization": f"Bearer {token}"})
    business = businesses.json()[0]
    business_id = business["id"]
    headers = {"Authorization": f"Bearer {token}", "X-Business-ID": business_id}

    # Receipt settings: defaults, then update
    settings = client.get("/api/v1/businesses/receipt-settings", headers=headers)
    assert settings.status_code == 200, settings.text
    assert settings.json()["paper_size"] == "80mm"
    assert settings.json()["footer_message"] == "Thank you for shopping with us!"
    updated = client.put("/api/v1/businesses/receipt-settings", json={
        "business_name": "Receipt Shop Ltd", "address": "Uhuru Street, Dar es Salaam",
        "phone": "0713000000", "email": "shop@example.com", "tin_vat": "123-456-789",
        "paper_size": "A4", "footer_message": "Karibu tena!", "show_phone": True,
    }, headers=headers)
    assert updated.status_code == 200, updated.text
    assert updated.json()["business_name"] == "Receipt Shop Ltd"
    assert updated.json()["paper_size"] == "A4"

    # Catalog + stock like test_sales_flow
    category_id = client.post("/api/v1/catalog/categories", json={"name": "Beverages"}, headers=headers).json()["id"]
    unit_id = client.post("/api/v1/catalog/units", json={"name": "Pieces", "code": "PCS"}, headers=headers).json()["id"]
    product_id = client.post("/api/v1/catalog/products", json={"name": "Coca Cola", "category_id": category_id}, headers=headers).json()["id"]
    variant_id = client.post(f"/api/v1/catalog/products/{product_id}/variants", json={
        "name": "330ml Bottle", "unit_id": unit_id, "sku": f"CC-{uuid4().hex[:6].upper()}",
        "barcode": f"{uuid4().int % 1000000000000:013d}", "purchase_price": "1200",
        "selling_price": "2000", "low_stock_threshold": "2", "track_stock": True,
    }, headers=headers).json()["id"]
    store_id = client.get(f"/api/v1/businesses/{business_id}/stores", headers=headers).json()[0]["id"]
    supplier_id = client.post("/api/v1/inventory/suppliers", json={"name": "Supplier One", "phone": "255700000000"}, headers={**headers, "X-Store-ID": store_id}).json()["id"]
    purchase_id = client.post("/api/v1/inventory/purchases", json={
        "store_id": store_id, "supplier_id": supplier_id, "reference_number": "PO-1",
        "items": [{"variant_id": variant_id, "quantity": "10", "unit_cost": "1200", "conversion_factor": "1"}],
    }, headers={**headers, "X-Store-ID": store_id}).json()["id"]
    client.post(f"/api/v1/inventory/purchases/{purchase_id}/receive", headers={**headers, "X-Store-ID": store_id})

    def stock_qty():
        rows = client.get("/api/v1/inventory/stock", params={"store_id": store_id}, headers={**headers, "X-Store-ID": store_id}).json()
        return next(r for r in rows if r["variant_id"] == variant_id)["quantity"]

    sale = client.post("/api/v1/sales", json={
        "store_id": store_id, "customer_name": "Walk-in Customer",
        "items": [{"variant_id": variant_id, "quantity": "2", "discount": "500"}],
        "payments": [{"method": "cash", "amount": "4500"}],
    }, headers={**headers, "X-Store-ID": store_id})
    assert sale.status_code == 201, sale.text
    sale = sale.json()
    assert sale["subtotal"] == "4000.00"
    assert sale["discount"] == "500.00"
    assert sale["total_amount"] == "3500.00"
    assert sale["paid_amount"] == "4500.00"
    assert sale["balance_due"] == "0.00"
    assert sale["items"][0]["discount"] == "500.00"
    assert stock_qty() in ("8.000", "8.0", "8")

    # The receipt is created in the same transaction as the sale, before the cashier opens the preview.
    history = client.get("/api/v1/sales/receipts", headers=headers)
    assert history.status_code == 200
    assert len(history.json()) == 1
    assert history.json()[0]["receipt_id"]

    receipt = client.get(f"/api/v1/sales/{sale['id']}/receipt", headers=headers)
    assert receipt.status_code == 200, receipt.text
    body = receipt.json()
    assert body["receipt_number"] == sale["sale_number"]
    assert body["total_amount"] == "3500.00"
    assert body["discount"] == "500.00"
    assert body["change_amount"] == "1000.00"
    assert body["cashier_name"] == "Receipt Clerk"
    assert body["business"]["name"] == "Receipt Shop Ltd"
    assert body["business"]["tin_vat"] == "123-456-789"
    assert body["business"]["footer_message"] == "Karibu tena!"
    assert body["payment_methods"] == ["cash"]
    receipt_id = body["receipt_id"]
    assert receipt_id

    customer = client.post(
        "/api/v1/customers",
        json={"name": "Asha Mushi", "phone": "0714000000"},
        headers=headers,
    )
    assert customer.status_code == 201, customer.text
    registered_sale = client.post("/api/v1/sales", json={
        "store_id": store_id,
        "customer_id": customer.json()["id"],
        "items": [{"variant_id": variant_id, "quantity": "1"}],
        "payments": [{"method": "bank", "amount": "2000"}],
    }, headers={**headers, "X-Store-ID": store_id})
    assert registered_sale.status_code == 201, registered_sale.text
    registered_sale = registered_sale.json()
    customer_receipt = client.get(
        f"/api/v1/sales/{registered_sale['id']}/receipt",
        headers=headers,
    )
    assert customer_receipt.status_code == 200
    assert customer_receipt.json()["customer_name"] == "Asha Mushi"
    assert customer_receipt.json()["payment_methods"] == ["bank"]
    assert stock_qty() in ("7.000", "7.0", "7")

    # Second GET returns same receipt record (no duplicate numbers)
    again = client.get(f"/api/v1/sales/{sale['sale_number']}/receipt", headers=headers)
    assert again.status_code == 200 and again.json()["receipt_id"] == receipt_id

    # History list + filters
    history = client.get("/api/v1/sales/receipts", headers=headers)
    assert history.status_code == 200, history.text
    assert any(r["receipt_number"] == sale["sale_number"] for r in history.json())
    found = client.get("/api/v1/sales/receipts", params={"search": sale["sale_number"]}, headers=headers)
    assert len(found.json()) == 1
    by_customer = client.get("/api/v1/sales/receipts", params={"customer": "walk-in"}, headers=headers)
    assert len(by_customer.json()) == 1
    by_method = client.get("/api/v1/sales/receipts", params={"payment_method": "cash"}, headers=headers)
    assert len(by_method.json()) == 1
    by_bank = client.get("/api/v1/sales/receipts", params={"payment_method": "bank"}, headers=headers)
    assert len(by_bank.json()) == 1 and by_bank.json()[0]["customer_name"] == "Asha Mushi"

    # Reprint: increments counters, stock unchanged, no new sale
    before_sales = client.get("/api/v1/sales", headers=headers).json()
    reprinted = client.post(f"/api/v1/sales/{sale['id']}/receipt/reprint", headers=headers)
    assert reprinted.status_code == 200, reprinted.text
    assert reprinted.json()["reprint_count"] == 1
    assert stock_qty() in ("7.000", "7.0", "7")
    after_sales = client.get("/api/v1/sales", headers=headers).json()
    assert len(after_sales) == len(before_sales)

    printed = client.post(f"/api/v1/sales/{sale['id']}/receipt/print", headers=headers)
    assert printed.json()["print_count"] == 2

    missing = client.get("/api/v1/sales/does-not-exist/receipt", headers=headers)
    assert missing.status_code == 404
