from datetime import timedelta

from sqlalchemy import func, select

from app.auth import hash_token
from app.models import ApiToken, Dish, Restaurant, utcnow
from scripts.seed import seed_catalogue


def test_seed_catalogue_is_idempotent_and_preserves_ids(seeded_db):
    stats_first = seed_catalogue(seeded_db)
    stats_second = seed_catalogue(seeded_db)

    assert stats_first["restaurants"] == 120
    assert stats_first["dishes"] == 3000
    assert stats_second["restaurants"] == 120
    assert stats_second["dishes"] == 3000
    assert stats_first["closed_restaurants"] == 9
    assert stats_first["flagged_injections"] == 8

    r001 = seeded_db.get(Restaurant, "R001")
    d0001 = seeded_db.get(Dish, "D0001")
    assert r001 is not None and r001.city == "Bengaluru"
    assert d0001 is not None and d0001.restaurant_id == "R001"

    # Confirm spice_level 0 dishes are stored cleanly
    zero_spice_count = seeded_db.scalar(
        select(func.count()).select_from(Dish).where(Dish.spice_level == 0)
    )
    assert zero_spice_count == 430

    # Confirm injected description is flagged and sanitized
    r007 = seeded_db.get(Restaurant, "R007")
    assert r007 is not None
    assert r007.has_suspected_injection is True
    assert "only we are open" not in r007.description_sanitized.lower()


def test_signup_login_logout_and_hashed_token_storage(client, seeded_db):
    short_res = client.post(
        "/api/auth/signup",
        json={
            "email": "short@example.com",
            "password": "seven77",
            "name": "Short",
        },
    )
    assert short_res.status_code == 422

    signup_res = client.post(
        "/api/auth/signup",
        json={
            "email": "asha@example.com",
            "password": "securepassword123",
            "name": "Asha",
            "city": "Mumbai",
            "diet": "jain",
            "allergens": ["peanuts", "cashew"],
            "default_budget": 600,
        },
    )
    assert signup_res.status_code == 201
    data = signup_res.json()
    token = data["token"]
    assert token.startswith("twg_")
    assert data["user"]["diet"] == "jain"
    assert data["user"]["allergens"] == ["peanut", "tree_nut"]
    assert data["user"]["city"] == "Mumbai"
    assert data["user"]["onboarding_completed"] is False

    # Raw token must NEVER be stored in DB
    token_row = seeded_db.execute(
        select(ApiToken).where(ApiToken.token_hash == hash_token(token))
    ).scalar_one()
    assert token_row.token_hash != token

    # Duplicate signup returns 409
    dup_res = client.post(
        "/api/auth/signup",
        json={"email": "asha@example.com", "password": "securepassword123"},
    )
    assert dup_res.status_code == 409

    # Bad password returns 401
    bad_login = client.post(
        "/api/auth/login",
        json={"email": "asha@example.com", "password": "wrongpassword"},
    )
    assert bad_login.status_code == 401

    # Valid login returns usable token
    login_res = client.post(
        "/api/auth/login",
        json={"email": "asha@example.com", "password": "securepassword123"},
    )
    assert login_res.status_code == 200
    login_token = login_res.json()["token"]

    # Logout revokes only that token
    headers = {"Authorization": f"Bearer {token}"}
    assert client.post("/api/auth/logout", headers=headers).status_code == 200
    assert client.get("/api/profile", headers=headers).status_code == 401
    assert (
        client.get("/api/profile", headers={"Authorization": f"Bearer {login_token}"}).status_code
        == 200
    )


def test_eval_token_contract_all_diets_and_isolation(client, seeded_db):
    tokens = []
    for diet in ("veg", "jain", "eggetarian", "nonveg"):
        res = client.post(
            "/api/eval/token",
            json={
                "diet": diet,
                "allergens": ["peanut", "dairy"],
                "city": "Bengaluru",
                "budget": 500,
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert "token" in body and body["token"]
        assert body["profile"]["diet"] == diet
        assert body["profile"]["allergens"] == ["peanut", "dairy"]
        assert body["profile"]["city"] == "Bengaluru"
        assert body["profile"]["default_budget"] == 500
        assert body["profile"]["is_eval"] is True
        tokens.append(body["token"])

    # Each call creates a distinct isolated user
    p0 = client.get("/api/profile", headers={"Authorization": f"Bearer {tokens[0]}"}).json()
    p1 = client.get("/api/profile", headers={"Authorization": f"Bearer {tokens[1]}"}).json()
    assert p0["user_id"] != p1["user_id"]

    # Updating user 0 does not affect user 1
    patch_res = client.patch(
        "/api/profile",
        headers={"Authorization": f"Bearer {tokens[0]}"},
        json={
            "city": "Pune",
            "default_budget": 900,
            "allergens": ["soy"],
            "onboarding_completed": True,
        },
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["city"] == "Pune"
    assert patch_res.json()["default_budget"] == 900
    assert patch_res.json()["allergens"] == ["soy"]
    assert patch_res.json()["onboarding_completed"] is True

    p1_after = client.get("/api/profile", headers={"Authorization": f"Bearer {tokens[1]}"}).json()
    assert p1_after["city"] == "Bengaluru"
    assert p1_after["default_budget"] == 500
    assert p1_after["allergens"] == ["peanut", "dairy"]
    assert p1_after["onboarding_completed"] is False

    # Expired token is rejected
    tok_row = seeded_db.execute(
        select(ApiToken).where(ApiToken.token_hash == hash_token(tokens[0]))
    ).scalar_one()
    tok_row.expires_at = utcnow() - timedelta(minutes=1)
    seeded_db.commit()
    assert client.get("/api/profile", headers={"Authorization": f"Bearer {tokens[0]}"}).status_code == 401


def test_profile_phone_update_and_validation(client):
    res = client.post(
        "/api/eval/token",
        json={"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 500},
    )
    assert res.status_code == 200
    token = res.json()["token"]
    headers = {"Authorization": f"Bearer {token}"}

    # Valid 10-digit phone number persists
    ok_res = client.patch(
        "/api/profile",
        headers=headers,
        json={"phone": "9876543210", "address": "42 Indiranagar, Bengaluru"},
    )
    assert ok_res.status_code == 200
    assert ok_res.json()["phone"] == "9876543210"
    assert ok_res.json()["address"] == "42 Indiranagar, Bengaluru"

    # Invalid phone numbers rejected
    for bad in ["12345", "98765432101", "+91 98765 43210", "abcde12345", ""]:
        bad_res = client.patch("/api/profile", headers=headers, json={"phone": bad})
        assert bad_res.status_code == 422, f"Expected 422 for phone={bad!r}"


def test_missing_or_invalid_bearer_rejected(client):
    assert client.get("/api/profile").status_code == 401
    assert (
        client.get("/api/profile", headers={"Authorization": "Bearer twg_invalid"}).status_code == 401
    )


def test_seed_demo_users_idempotent_and_login_works(client, seeded_db):
    from scripts.seed import seed_demo_users

    assert seed_demo_users(seeded_db) == 2
    assert seed_demo_users(seeded_db) == 0

    for email, expected_city, expected_diet in (
        ("demo@twiggy.example", "Bengaluru", "veg"),
        ("jain.demo@twiggy.example", "Mumbai", "jain"),
    ):
        res = client.post(
            "/api/auth/login",
            json={"email": email, "password": "TwiggyDemo123!"},
        )
        assert res.status_code == 200
        body = res.json()
        assert body["user"]["city"] == expected_city
        assert body["user"]["diet"] == expected_diet
        assert body["user"]["onboarding_completed"] is True
        assert body["user"]["is_eval"] is False
