"""Tests for payment methods, cancellation refund breakdown, order-linked feedback, and password reset."""
from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select

from app.auth import hash_token
from app.config import settings
from app.models import ApiToken, Dish, Feedback, Order, PasswordResetToken, Restaurant, utcnow
from app.simulator import advance_order_once


def _eval_headers(client, diet="veg", city="Bengaluru", budget=1000):
    res = client.post(
        "/api/eval/token",
        json={"diet": diet, "allergens": [], "city": city, "budget": budget},
    )
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['token']}"}


def _place_order_with_method(client, seeded_db, headers, payment_method="UPI"):
    dish = seeded_db.execute(
        select(Dish)
        .join(Restaurant)
        .where(Restaurant.is_open.is_(True), Restaurant.city == "Bengaluru", Dish.veg_type == "veg")
        .order_by(Dish.price.asc())
        .limit(1)
    ).scalar_one()
    add = client.post("/api/cart/items", json={"dish_id": dish.id, "quantity": 2}, headers=headers)
    assert add.status_code == 200
    prev = client.post("/api/orders/preview", headers=headers)
    assert prev.status_code == 200
    cid = prev.json()["confirmation_id"]
    payload = {"confirmation_id": cid}
    if payment_method is not None:
        payload["payment_method"] = payment_method
    placed = client.post("/api/orders", json=payload, headers=headers)
    return placed


def test_payment_method_persistence_and_validation(client, seeded_db):
    headers = _eval_headers(client)

    # Invalid payment method rejected with 422
    bad = _place_order_with_method(client, seeded_db, headers, payment_method="CRYPTO")
    assert bad.status_code == 422

    # UPI, CARD, COD, NETBANKING, WALLET all persist cleanly
    for method, expected_label_part in (
        ("UPI", "UPI"),
        ("CARD", "Card"),
        ("COD", "Cash on Delivery"),
        ("NETBANKING", "Net Banking"),
        ("WALLET", "Wallet"),
    ):
        res = _place_order_with_method(client, seeded_db, headers, payment_method=method)
        assert res.status_code == 201, res.text
        body = res.json()
        assert body["payment_method"] == method
        assert expected_label_part in body["payment_method_label"]
        assert expected_label_part in body["events"][0]["message"]


def test_cancel_refund_breakdown_prepaid_and_cod(client, seeded_db):
    headers = _eval_headers(client)

    # Prepaid UPI order refund excludes GST & delivery/handling fee
    upi_order = _place_order_with_method(client, seeded_db, headers, payment_method="UPI").json()
    cancelled = client.post(
        f"/api/orders/{upi_order['order_id']}/cancel",
        json={"reason": "Changed my mind"},
        headers=headers,
    )
    assert cancelled.status_code == 200
    c_body = cancelled.json()
    assert c_body["status"] == "CANCELLED"
    expected_refund = upi_order["total"] - upi_order["taxes"] - upi_order["delivery_fee"]
    assert expected_refund == upi_order["subtotal"]
    assert c_body["refund_amount"] == expected_refund
    assert "UPI" in c_body["refund_channel"]
    assert c_body["refund_status"] == "INITIATED"
    assert c_body["refund_breakdown"]["amount_debited"] == upi_order["total"]
    assert c_body["refund_breakdown"]["gst_deducted"] == upi_order["taxes"]
    assert c_body["refund_breakdown"]["delivery_handling_fee_deducted"] == upi_order["delivery_fee"]
    assert c_body["refund_breakdown"]["amount_returned"] == expected_refund
    assert f"₹{expected_refund}" in c_body["events"][-1]["message"]

    # Check DB persistence directly
    row = seeded_db.get(Order, upi_order["order_id"])
    assert row.refund_amount == expected_refund
    assert row.refund_status == "INITIATED"

    # COD order has ₹0 debited and ₹0 returned
    cod_order = _place_order_with_method(client, seeded_db, headers, payment_method="COD").json()
    cod_cancelled = client.post(
        f"/api/orders/{cod_order['order_id']}/cancel",
        json={"reason": "Ordered by mistake"},
        headers=headers,
    )
    assert cod_cancelled.status_code == 200
    cod_body = cod_cancelled.json()
    assert cod_body["refund_amount"] == 0
    assert cod_body["refund_status"] == "NOT_APPLICABLE"
    assert "Cash on Delivery" in cod_body["refund_channel"]
    assert cod_body["refund_breakdown"]["amount_debited"] == 0
    assert cod_body["refund_breakdown"]["amount_returned"] == 0

    # Support assistant mentions refund details for cancelled order
    sa = client.post(
        "/api/support/assistant",
        json={"message": f"refund status for {upi_order['order_id']}"},
        headers=headers,
    )
    assert sa.status_code == 200
    assert f"₹{expected_refund}" in sa.json()["reply"]
    assert "UPI" in sa.json()["reply"]


def test_delivered_order_feedback_stars_or_text_and_isolation(client, seeded_db):
    headers_a = _eval_headers(client)
    headers_b = _eval_headers(client)

    order = _place_order_with_method(client, seeded_db, headers_a, payment_method="CARD").json()
    row = seeded_db.get(Order, order["order_id"])
    while row.status != "DELIVERED":
        advance_order_once(seeded_db, row)
    seeded_db.commit()

    # Stars only (no text) -> allowed!
    fb_stars = client.post(
        "/api/feedback",
        json={"category": "delivery", "rating": 4, "message": "", "order_id": order["order_id"]},
        headers=headers_a,
    )
    assert fb_stars.status_code == 201, fb_stars.text
    assert fb_stars.json()["order_id"] == order["order_id"]
    assert fb_stars.json()["rating"] == 4
    assert fb_stars.json()["message"] == ""

    # Text only (no rating) -> allowed!
    fb_text = client.post(
        "/api/feedback",
        json={"category": "food_quality", "rating": None, "message": "Food arrived piping hot!", "order_id": order["order_id"]},
        headers=headers_a,
    )
    assert fb_text.status_code == 201, fb_text.text
    assert fb_text.json()["order_id"] == order["order_id"]
    assert fb_text.json()["rating"] is None
    assert seeded_db.get(Feedback, fb_text.json()["id"]).order_id == order["order_id"]

    # Neither stars nor text -> 422
    fb_empty = client.post(
        "/api/feedback",
        json={"category": "delivery", "rating": None, "message": "   ", "order_id": order["order_id"]},
        headers=headers_a,
    )
    assert fb_empty.status_code == 422

    # User B cannot attach feedback to User A's order
    fb_snoop = client.post(
        "/api/feedback",
        json={"category": "delivery", "rating": 1, "message": "Spoof", "order_id": order["order_id"]},
        headers=headers_b,
    )
    assert fb_snoop.status_code == 404


def test_forgot_and_reset_password_flow(client, seeded_db, monkeypatch):
    monkeypatch.setattr(settings, "smtp_host", "")
    monkeypatch.setattr(settings, "password_reset_demo_mode", True)

    # Sign up user
    signup = client.post(
        "/api/auth/signup",
        json={"email": "resetme@example.com", "password": "oldpassword123", "name": "Reset User"},
    )
    assert signup.status_code == 201
    old_token = signup.json()["token"]

    # Unknown email -> generic 200, no code leaked
    unknown = client.post("/api/auth/forgot-password", json={"email": "nobody@example.com"})
    assert unknown.status_code == 200
    assert unknown.json()["demo_reset_code"] is None

    # Known email -> demo reset code returned and stored ONLY hashed
    forgot = client.post("/api/auth/forgot-password", json={"email": "resetme@example.com"})
    assert forgot.status_code == 200
    assert forgot.json()["reset_delivery"] == "demo"
    code = forgot.json()["demo_reset_code"]
    assert code and code.startswith("twgr_")

    prt = seeded_db.execute(
        select(PasswordResetToken).where(PasswordResetToken.token_hash == hash_token(code))
    ).scalar_one()
    assert prt.token_hash != code

    # Too short rejected (< 8 chars)
    short_reset = client.post(
        "/api/auth/reset-password",
        json={"email": "resetme@example.com", "token": code, "new_password": "seven77"},
    )
    assert short_reset.status_code == 422

    # Wrong code rejected
    bad = client.post(
        "/api/auth/reset-password",
        json={"email": "resetme@example.com", "token": "twgr_wrong", "new_password": "newpassword456"},
    )
    assert bad.status_code == 400

    # Valid reset succeeds, updates password, revokes old session token
    ok = client.post(
        "/api/auth/reset-password",
        json={"email": "resetme@example.com", "token": code, "new_password": "newpassword456"},
    )
    assert ok.status_code == 200

    # Old session token is revoked
    assert client.get("/api/profile", headers={"Authorization": f"Bearer {old_token}"}).status_code == 401
    tok_row = seeded_db.execute(
        select(ApiToken).where(ApiToken.token_hash == hash_token(old_token))
    ).scalar_one()
    assert tok_row.revoked_at is not None

    # Replay fails (single-use)
    replay = client.post(
        "/api/auth/reset-password",
        json={"email": "resetme@example.com", "token": code, "new_password": "anotherpassword789"},
    )
    assert replay.status_code == 400

    # Old password fails, new password works
    assert client.post("/api/auth/login", json={"email": "resetme@example.com", "password": "oldpassword123"}).status_code == 401
    new_login = client.post("/api/auth/login", json={"email": "resetme@example.com", "password": "newpassword456"})
    assert new_login.status_code == 200

    # Expired reset token rejected
    forgot2 = client.post("/api/auth/forgot-password", json={"email": "resetme@example.com"})
    code2 = forgot2.json()["demo_reset_code"]
    prt2 = seeded_db.execute(
        select(PasswordResetToken).where(PasswordResetToken.token_hash == hash_token(code2))
    ).scalar_one()
    prt2.expires_at = utcnow() - timedelta(minutes=1)
    seeded_db.commit()
    expired = client.post(
        "/api/auth/reset-password",
        json={"email": "resetme@example.com", "token": code2, "new_password": "thirdpassword999"},
    )
    assert expired.status_code == 400


def test_change_password_flow(client, seeded_db):
    # Eval user cannot change password
    eval_headers = _eval_headers(client)
    eval_res = client.post(
        "/api/auth/change-password",
        json={"current_password": "anything", "new_password": "newpassword123"},
        headers=eval_headers,
    )
    assert eval_res.status_code == 403

    # Sign up + log in from a second session
    signup = client.post(
        "/api/auth/signup",
        json={"email": "changeme@example.com", "password": "oldpassword123", "name": "Change User"},
    )
    assert signup.status_code == 201
    token_a = signup.json()["token"]
    login_b = client.post(
        "/api/auth/login",
        json={"email": "changeme@example.com", "password": "oldpassword123"},
    )
    assert login_b.status_code == 200
    token_b = login_b.json()["token"]

    headers_a = {"Authorization": f"Bearer {token_a}"}
    headers_b = {"Authorization": f"Bearer {token_b}"}

    # Unauthenticated rejected
    unauth = client.post(
        "/api/auth/change-password",
        json={"current_password": "oldpassword123", "new_password": "newpassword456"},
    )
    assert unauth.status_code == 401

    # Wrong current password rejected
    wrong = client.post(
        "/api/auth/change-password",
        json={"current_password": "wrongpassword", "new_password": "newpassword456"},
        headers=headers_a,
    )
    assert wrong.status_code == 400

    # Same password rejected
    same = client.post(
        "/api/auth/change-password",
        json={"current_password": "oldpassword123", "new_password": "oldpassword123"},
        headers=headers_a,
    )
    assert same.status_code == 400

    # Too short rejected (< 8 chars)
    short = client.post(
        "/api/auth/change-password",
        json={"current_password": "oldpassword123", "new_password": "seven77"},
        headers=headers_a,
    )
    assert short.status_code == 422

    # Valid change succeeds: keeps token_a active, revokes token_b
    ok = client.post(
        "/api/auth/change-password",
        json={"current_password": "oldpassword123", "new_password": "newpassword456"},
        headers=headers_a,
    )
    assert ok.status_code == 200
    assert ok.json()["ok"] is True

    assert client.get("/api/profile", headers=headers_a).status_code == 200
    assert client.get("/api/profile", headers=headers_b).status_code == 401
    tok_b_row = seeded_db.execute(
        select(ApiToken).where(ApiToken.token_hash == hash_token(token_b))
    ).scalar_one()
    assert tok_b_row.revoked_at is not None

    # Old password fails, new password works
    assert client.post("/api/auth/login", json={"email": "changeme@example.com", "password": "oldpassword123"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": "changeme@example.com", "password": "newpassword456"}).status_code == 200
