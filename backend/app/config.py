from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT_DIR = Path(__file__).resolve().parents[2]
DEFAULT_DATA_DIR = ROOT_DIR / "data" / "raw" / "twiggy_genie_v1"
DEFAULT_SQLITE_PATH = ROOT_DIR / "twiggy_dev.db"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ROOT_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = f"sqlite:///{DEFAULT_SQLITE_PATH.as_posix()}"
    secret_key: str = "dev-secret-change-in-production"
    token_ttl_hours: int = 24
    confirmation_ttl_seconds: int = 300
    seed_demo_users: bool = True
    password_reset_ttl_minutes: int = 15
    password_reset_demo_mode: bool = True
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = "no-reply@twiggy.example"
    high_value_threshold_inr: int = 2000
    far_distance_threshold_km: float = 10.0

    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-120b"

    simulator_enabled: bool = True
    simulator_tick_seconds: int = 10

    backend_public_url: str = "http://localhost:8000"
    frontend_origin: str = "http://localhost:3000"
    mcp_server_url: str = "http://localhost:8000/mcp"

    dataset_dir: Path = DEFAULT_DATA_DIR


settings = Settings()

CITY_CENTROIDS: dict[str, tuple[float, float]] = {
    "Bengaluru": (12.96801, 77.58710),
    "Chennai": (13.06893, 80.27467),
    "Delhi": (28.62248, 77.21457),
    "Hyderabad": (17.38923, 78.48036),
    "Mumbai": (19.05897, 72.87822),
    "Pune": (18.51159, 73.87447),
}

CITY_DEFAULT_ADDRESSES: dict[str, str] = {
    "Bengaluru": "MG Road, Bengaluru",
    "Chennai": "T. Nagar, Chennai",
    "Delhi": "Connaught Place, New Delhi",
    "Hyderabad": "Banjara Hills, Hyderabad",
    "Mumbai": "Bandra West, Mumbai",
    "Pune": "Koregaon Park, Pune",
}

CANONICAL_DIETS = {"general", "veg", "jain", "eggetarian", "nonveg"}
CANONICAL_ALLERGENS = {
    "dairy",
    "gluten",
    "soy",
    "peanut",
    "tree_nut",
    "egg",
    "shellfish",
}
