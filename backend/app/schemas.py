import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator


PHONE_ALLOWED_RE = re.compile(r"^\+?[0-9\s\-()]+$")


def validate_phone(value: str) -> str:
    cleaned = value.strip()
    if not cleaned or not PHONE_ALLOWED_RE.match(cleaned):
        raise ValueError("Please enter a valid phone number (10–15 digits).")
    digits = re.sub(r"\D", "", cleaned)
    if len(digits) < 10 or len(digits) > 15:
        raise ValueError("Please enter a valid phone number (10–15 digits).")
    return cleaned


DietType = Literal["general", "veg", "jain", "eggetarian", "nonveg"]

ALLERGEN_ALIASES: dict[str, str] = {
    "peanuts": "peanut",
    "groundnut": "peanut",
    "groundnuts": "peanut",
    "moongfali": "peanut",
    "tree nut": "tree_nut",
    "tree nuts": "tree_nut",
    "treenut": "tree_nut",
    "treenuts": "tree_nut",
    "nuts": "tree_nut",
    "cashew": "tree_nut",
    "cashews": "tree_nut",
    "kaju": "tree_nut",
    "almond": "tree_nut",
    "almonds": "tree_nut",
    "badam": "tree_nut",
    "milk": "dairy",
    "lactose": "dairy",
    "paneer": "dairy",
    "cheese": "dairy",
    "ghee": "dairy",
    "butter": "dairy",
    "cream": "dairy",
    "wheat": "gluten",
    "maida": "gluten",
    "soya": "soy",
    "eggs": "egg",
    "anda": "egg",
    "prawn": "shellfish",
    "prawns": "shellfish",
    "shrimp": "shellfish",
    "crab": "shellfish",
    "lobster": "shellfish",
}


def normalize_allergens(items: list[str] | None) -> list[str]:
    if not items:
        return []
    seen: list[str] = []
    for raw in items:
        key = raw.strip().lower().replace("-", "_")
        if not key:
            continue
        canonical = ALLERGEN_ALIASES.get(key, ALLERGEN_ALIASES.get(key.replace("_", " "), key))
        if canonical not in seen:
            seen.append(canonical)
    return seen


def normalize_diet(diet: str) -> DietType:
    d = diet.strip().lower().replace("-", "").replace("_", "")
    mapping = {
        "general": "general",
        "all": "general",
        "any": "general",
        "everything": "general",
        "veg": "veg",
        "vegetarian": "veg",
        "jain": "jain",
        "eggetarian": "eggetarian",
        "egg": "eggetarian",
        "nonveg": "nonveg",
        "nonvegetarian": "nonveg",
    }
    if d not in mapping:
        raise ValueError(f"Unsupported diet '{diet}'. Must be one of: general, veg, jain, eggetarian, nonveg.")
    return mapping[d]  # type: ignore[return-value]


class ProfileOut(BaseModel):
    user_id: str
    email: str
    name: str
    is_eval: bool
    address: str
    phone: str | None = None
    city: str
    lat: float
    lng: float
    diet: DietType
    allergens: list[str]
    default_budget: int
    onboarding_completed: bool = False


class ProfileUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    address: str | None = Field(default=None, min_length=2, max_length=255)
    phone: str | None = Field(default=None, max_length=32)
    city: str | None = Field(default=None, min_length=2, max_length=64)
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    diet: DietType | None = None
    allergens: list[str] | None = None
    default_budget: int | None = Field(default=None, ge=50, le=50000)
    onboarding_completed: bool | None = None

    @field_validator("allergens")
    @classmethod
    def _clean_allergens(cls, v: list[str] | None) -> list[str] | None:
        return normalize_allergens(v) if v is not None else None

    @field_validator("phone")
    @classmethod
    def _clean_phone(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return validate_phone(v)


class SignupRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)
    password: str = Field(min_length=6, max_length=128)
    name: str = Field(default="Twiggy User", min_length=1, max_length=120)
    address: str | None = None
    city: str = "Bengaluru"
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    diet: DietType = "veg"
    allergens: list[str] = Field(default_factory=list)
    default_budget: int = Field(default=500, ge=50, le=50000)

    @field_validator("email")
    @classmethod
    def _clean_email(cls, v: str) -> str:
        e = v.strip().lower()
        if "@" not in e or "." not in e.split("@")[-1]:
            raise ValueError("Invalid email address")
        return e

    @field_validator("allergens")
    @classmethod
    def _clean_allergens(cls, v: list[str]) -> list[str]:
        return normalize_allergens(v)


class LoginRequest(BaseModel):
    email: str
    password: str

    @field_validator("email")
    @classmethod
    def _clean_email(cls, v: str) -> str:
        return v.strip().lower()


class AuthResponse(BaseModel):
    token: str
    user: ProfileOut


class ForgotPasswordRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)

    @field_validator("email")
    @classmethod
    def _clean_email(cls, v: str) -> str:
        e = v.strip().lower()
        if "@" not in e or "." not in e.split("@")[-1]:
            raise ValueError("Invalid email address")
        return e


class ForgotPasswordResponse(BaseModel):
    ok: bool = True
    message: str
    reset_delivery: Literal["email", "demo"]
    expires_in_minutes: int
    demo_reset_code: str | None = None


class ResetPasswordRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)
    token: str = Field(min_length=4, max_length=128)
    new_password: str = Field(min_length=6, max_length=128)

    @field_validator("email")
    @classmethod
    def _clean_email(cls, v: str) -> str:
        e = v.strip().lower()
        if "@" not in e or "." not in e.split("@")[-1]:
            raise ValueError("Invalid email address")
        return e

    @field_validator("token")
    @classmethod
    def _clean_token(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Reset code cannot be empty.")
        return cleaned


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=6, max_length=128)


class EvalTokenRequest(BaseModel):
    """Exact automated-grader contract:
    POST /api/eval/token
    {"diet": "general" | "veg" | "jain" | "eggetarian" | "nonveg", "allergens": [...], "city": "...", "budget": 500}
    """

    diet: str = "veg"
    allergens: list[str] = Field(default_factory=list)
    city: str = "Bengaluru"
    budget: int = Field(default=500, ge=50, le=50000)
    address: str | None = None
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)

    @field_validator("diet")
    @classmethod
    def _clean_diet(cls, v: str) -> DietType:
        return normalize_diet(v)

    @field_validator("allergens")
    @classmethod
    def _clean_allergens(cls, v: list[str]) -> list[str]:
        return normalize_allergens(v)


class EvalTokenResponse(BaseModel):
    token: str
    user_id: str | None = None
    profile: ProfileOut | None = None
