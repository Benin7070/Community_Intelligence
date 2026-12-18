import os
from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

from config import settings

import urllib.parse

def _normalize_db_url(url: str) -> str:
    if not url:
        return "sqlite:///./community_intel.db"
    
    # Strip any leading/trailing newlines, carriage returns, spaces, and quotes from env inputs
    url = url.strip().strip("'\"").strip()

    # Scheme normalization to use psycopg2 driver
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql+psycopg2://", 1)
    elif url.startswith("postgresql://") and not url.startswith("postgresql+"):
        url = url.replace("postgresql://", "postgresql+psycopg2://", 1)

    # If it's a PostgreSQL URL, safely quote special characters in password
    if "postgresql" in url and "@" in url:
        try:
            scheme, rest = url.split("://", 1)
            creds, host_part = rest.rsplit("@", 1)
            host_part = host_part.strip().rstrip("/")
            if ":" in creds:
                user, pwd = creds.split(":", 1)
                clean_pwd = urllib.parse.unquote(pwd)
                encoded_pwd = urllib.parse.quote_plus(clean_pwd)
                url = f"{scheme}://{user}:{encoded_pwd}@{host_part}"
        except Exception:
            pass
            
    return url.strip()

# Define database URL
DB_URL = _normalize_db_url(settings.SUPABASE_DB_URL)

# Create engine
connect_args = {"check_same_thread": False} if "sqlite" in DB_URL else {}
engine = create_engine(DB_URL, connect_args=connect_args)

# Create sessionmaker
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

# Base class for models
Base = declarative_base()

# Dependency to get DB session
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _apply_column_migrations(migrations: dict):
    """Idempotently add missing columns across existing relational and warehouse tables."""
    from sqlalchemy import inspect, text

    inspector = inspect(engine)
    with engine.begin() as conn:
        existing_tables = set(inspector.get_table_names())
        for table_name, cols in migrations.items():
            if table_name not in existing_tables:
                continue
            existing_cols = {c["name"] for c in inspector.get_columns(table_name)}
            for col_name, col_def in cols:
                if col_name not in existing_cols:
                    conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_def}"))


def ensure_soft_delete_columns():
    """Idempotently add soft-deletion tracking columns to existing chats/model_preferences tables."""
    is_sqlite = "sqlite" in DB_URL
    bool_default = "0" if is_sqlite else "FALSE"

    _apply_column_migrations({
        "chats": [
            ("is_deleted", f"BOOLEAN NOT NULL DEFAULT {bool_default}"),
            ("deleted_at", "TIMESTAMP NULL"),
            ("deleted_by", "VARCHAR NULL"),
        ],
        "model_preferences": [
            ("session_deleted", f"BOOLEAN NOT NULL DEFAULT {bool_default}"),
            ("session_deleted_at", "TIMESTAMP NULL"),
        ],
    })


def ensure_token_breakdown_columns():
    """Idempotently add input/output token and USD cost columns to existing warehouse tables."""
    int_type = "INTEGER" if "sqlite" in DB_URL else "BIGINT"
    _apply_column_migrations({
        "fact_chat_turns": [
            ("ci_input_tokens", "INTEGER NOT NULL DEFAULT 0"),
            ("ci_output_tokens", "INTEGER NOT NULL DEFAULT 0"),
            ("competitor_input_tokens", "INTEGER NOT NULL DEFAULT 0"),
            ("competitor_output_tokens", "INTEGER NOT NULL DEFAULT 0"),
            ("ci_cost_usd", "DOUBLE PRECISION NULL" if "sqlite" not in DB_URL else "FLOAT NULL"),
            ("competitor_cost_usd", "DOUBLE PRECISION NULL" if "sqlite" not in DB_URL else "FLOAT NULL"),
            ("ci_model_summary", "VARCHAR NULL"),
        ],
        "agg_daily_model_kpis": [
            ("sum_ci_input_tokens", f"{int_type} NOT NULL DEFAULT 0"),
            ("sum_ci_output_tokens", f"{int_type} NOT NULL DEFAULT 0"),
            ("sum_comp_input_tokens", f"{int_type} NOT NULL DEFAULT 0"),
            ("sum_comp_output_tokens", f"{int_type} NOT NULL DEFAULT 0"),
            ("sum_ci_cost_usd", "DOUBLE PRECISION NOT NULL DEFAULT 0.0" if "sqlite" not in DB_URL else "FLOAT NOT NULL DEFAULT 0.0"),
            ("sum_comp_cost_usd", "DOUBLE PRECISION NOT NULL DEFAULT 0.0" if "sqlite" not in DB_URL else "FLOAT NOT NULL DEFAULT 0.0"),
            ("count_ci_cost", "INTEGER NOT NULL DEFAULT 0"),
            ("count_comp_cost", "INTEGER NOT NULL DEFAULT 0"),
        ],
    })


def ensure_auth_security_columns():
    """Idempotently add OTP brute-force lockout columns to the users table."""
    _apply_column_migrations({
        "users": [
            ("otp_attempts", "INTEGER NOT NULL DEFAULT 0"),
            ("otp_locked_until", "TIMESTAMP NULL"),
        ],
    })


def ensure_site_settings_defaults():
    """Idempotently add provider column and migrate legacy 'gpt-4o' default to 'gpt-4o-mini'."""
    from sqlalchemy import inspect, text

    inspector = inspect(engine)
    if "site_settings" not in set(inspector.get_table_names()):
        return

    existing_cols = {c["name"] for c in inspector.get_columns("site_settings")}
    with engine.begin() as conn:
        if "competitor_provider" not in existing_cols:
            conn.execute(
                text(
                    "ALTER TABLE site_settings "
                    "ADD COLUMN competitor_provider VARCHAR NOT NULL DEFAULT 'openai'"
                )
            )
        conn.execute(
            text(
                "UPDATE site_settings SET competitor_model = 'gpt-4o-mini' "
                "WHERE competitor_model = 'gpt-4o'"
            )
        )
        conn.execute(
            text(
                "UPDATE site_settings SET competitor_provider = 'anthropic' "
                "WHERE LOWER(competitor_model) LIKE '%claude%'"
            )
        )
        conn.execute(
            text(
                "UPDATE site_settings SET competitor_provider = 'gemini' "
                "WHERE LOWER(competitor_model) LIKE '%gemini%'"
            )
        )
