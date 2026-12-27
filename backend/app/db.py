from collections.abc import Generator

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import settings


def _normalize_database_url(url: str) -> str:
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql+psycopg://", 1)
    if url.startswith("postgresql://") and "+" not in url.split("://", 1)[0]:
        return url.replace("postgresql://", "postgresql+psycopg://", 1)
    return url


DATABASE_URL = _normalize_database_url(settings.database_url)
IS_SQLITE = DATABASE_URL.startswith("sqlite")

engine_kwargs: dict = {"pool_pre_ping": True}
if IS_SQLITE:
    engine_kwargs["connect_args"] = {"check_same_thread": False}
else:
    # Keep warm TLS connections pooled for remote PostgreSQL (Neon/Supabase)
    engine_kwargs.update(
        pool_size=10,
        max_overflow=20,
        pool_recycle=180,
        pool_timeout=15,
    )

engine = create_engine(DATABASE_URL, **engine_kwargs)

if IS_SQLITE:
    @event.listens_for(engine, "connect")
    def _enable_sqlite_fks(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _ensure_column(table_name: str, column_name: str, ddl: str) -> None:
    cols = {c["name"] for c in inspect(engine).get_columns(table_name)}
    if column_name not in cols:
        with engine.begin() as conn:
            conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {ddl}"))


def init_db() -> None:
    from app import models  # noqa: F401
    Base.metadata.create_all(bind=engine)
    default_val = "0" if IS_SQLITE else "FALSE"
    _ensure_column(
        "user_profiles",
        "onboarding_completed",
        f"onboarding_completed BOOLEAN NOT NULL DEFAULT {default_val}",
    )
    _ensure_column("orders", "payment_method", "payment_method VARCHAR(32)")
    _ensure_column("orders", "refund_amount", "refund_amount INTEGER")
    _ensure_column("orders", "refund_channel", "refund_channel VARCHAR(120)")
    _ensure_column("orders", "refund_status", "refund_status VARCHAR(32)")
    _ensure_column("feedbacks", "order_id", "order_id VARCHAR(64)")
    _ensure_column("user_profiles", "phone", "phone VARCHAR(32)")
