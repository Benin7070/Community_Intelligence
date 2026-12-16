from datetime import datetime, date
from sqlalchemy import (
    Column,
    Integer,
    BigInteger,
    String,
    Text,
    Boolean,
    DateTime,
    Date,
    Float,
    Index,
    UniqueConstraint,
)
from database import Base

BIGINT_ID = BigInteger().with_variant(Integer, "sqlite")


class DimUser(Base):
    __tablename__ = "dim_users"

    user_sk = Column(BIGINT_ID, primary_key=True, autoincrement=True)
    email = Column(String, unique=True, index=True, nullable=False)
    role = Column(String, default="normal", nullable=False)
    is_suspended = Column(Boolean, default=False, nullable=False)
    is_account_deleted = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class DimModel(Base):
    __tablename__ = "dim_models"

    model_sk = Column(Integer, primary_key=True, autoincrement=True)
    model_key = Column(String, unique=True, index=True, nullable=False)
    model_family = Column(String, index=True, nullable=False)  # gpt-4o | claude-3.5-sonnet | gemini-1.5-pro | other
    provider = Column(String, nullable=False)
    display_name = Column(String, nullable=False)


class DimChat(Base):
    __tablename__ = "dim_chats"

    chat_id = Column(String, primary_key=True)
    user_email = Column(String, index=True, nullable=False)
    title = Column(String, nullable=True)
    is_deleted = Column(Boolean, default=False, nullable=False)
    deleted_at = Column(DateTime, nullable=True)
    deleted_by = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class DimDate(Base):
    __tablename__ = "dim_date"

    date_sk = Column(Integer, primary_key=True)  # YYYYMMDD
    full_date = Column(Date, unique=True, nullable=False)
    week_start = Column(Date, nullable=False)
    month_label = Column(String, nullable=False)


class FactChatTurn(Base):
    __tablename__ = "fact_chat_turns"
    __table_args__ = (
        UniqueConstraint("chat_id", "message_id", name="uq_fact_chat_message"),
        Index("idx_fact_turns_created", "created_at"),
        Index("idx_fact_turns_filters", "is_deleted_by_user", "preferred_outcome", "is_locked", "model_key"),
        Index("idx_fact_turns_user", "user_email"),
        Index("idx_fact_turns_date_model", "date_sk", "model_key"),
    )

    turn_sk = Column(BIGINT_ID, primary_key=True, autoincrement=True)
    chat_id = Column(String, index=True, nullable=False)
    message_id = Column(String, index=True, nullable=False)
    feedback_id = Column(String, index=True, nullable=True)

    date_sk = Column(Integer, index=True, nullable=False)
    user_email = Column(String, nullable=False)
    model_key = Column(String, nullable=False)
    model_family = Column(String, index=True, nullable=False)
    competitor_model_raw = Column(String, nullable=False)
    pipeline_mode = Column(String, default="real", nullable=False)

    query_preview = Column(Text, nullable=False)
    routing_domain = Column(String, default="General", nullable=False)
    routing_intent = Column(String, default="general_rag", nullable=False)

    preferred_outcome = Column(String, default="unvoted", nullable=False)  # ci_pipeline | competitor | tie | unvoted
    is_locked = Column(Boolean, default=False, nullable=False)
    is_deleted_by_user = Column(Boolean, default=False, nullable=False)
    deleted_at = Column(DateTime, nullable=True)
    deleted_by = Column(String, nullable=True)

    ci_latency_ms = Column(Integer, default=0, nullable=False)
    competitor_latency_ms = Column(Integer, default=0, nullable=False)
    latency_delta_ms = Column(Integer, default=0, nullable=False)  # ci - competitor
    ci_token_usage = Column(Integer, default=0, nullable=False)
    competitor_token_usage = Column(Integer, default=0, nullable=False)
    ci_input_tokens = Column(Integer, default=0, nullable=False)
    ci_output_tokens = Column(Integer, default=0, nullable=False)
    competitor_input_tokens = Column(Integer, default=0, nullable=False)
    competitor_output_tokens = Column(Integer, default=0, nullable=False)
    ci_cost_usd = Column(Float, nullable=True)
    competitor_cost_usd = Column(Float, nullable=True)
    ci_model_summary = Column(String, nullable=True)

    confidence_score = Column(Float, nullable=True)
    epistemic_uncertainty = Column(Float, nullable=True)
    aleatoric_uncertainty = Column(Float, nullable=True)
    abstention_triggered = Column(Boolean, default=False, nullable=False)
    claims_count = Column(Integer, default=0, nullable=False)
    sources_total = Column(Integer, default=0, nullable=False)

    r2_payload_uri = Column(String, nullable=True)
    competitor_response_fallback = Column(Text, nullable=True)
    ci_response_fallback = Column(Text, nullable=True)
    record_source = Column(String, default="session_only", nullable=False)  # evaluated | session_only
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class AggDailyModelKpi(Base):
    __tablename__ = "agg_daily_model_kpis"
    __table_args__ = (
        UniqueConstraint("date_sk", "model_key", "pipeline_mode", name="uq_agg_daily_bucket"),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    date_sk = Column(Integer, index=True, nullable=False)
    model_key = Column(String, index=True, nullable=False)
    model_family = Column(String, index=True, nullable=False)
    pipeline_mode = Column(String, default="real", nullable=False)

    total_turns = Column(Integer, default=0, nullable=False)
    voted_turns = Column(Integer, default=0, nullable=False)
    locked_turns = Column(Integer, default=0, nullable=False)
    deleted_turns = Column(Integer, default=0, nullable=False)

    ci_wins = Column(Integer, default=0, nullable=False)
    baseline_wins = Column(Integer, default=0, nullable=False)
    ties = Column(Integer, default=0, nullable=False)

    sum_ci_latency_ms = Column(BIGINT_ID, default=0, nullable=False)
    count_ci_latency = Column(Integer, default=0, nullable=False)
    sum_comp_latency_ms = Column(BIGINT_ID, default=0, nullable=False)
    count_comp_latency = Column(Integer, default=0, nullable=False)

    sum_ci_tokens = Column(BIGINT_ID, default=0, nullable=False)
    sum_comp_tokens = Column(BIGINT_ID, default=0, nullable=False)
    sum_ci_input_tokens = Column(BIGINT_ID, default=0, nullable=False)
    sum_ci_output_tokens = Column(BIGINT_ID, default=0, nullable=False)
    sum_comp_input_tokens = Column(BIGINT_ID, default=0, nullable=False)
    sum_comp_output_tokens = Column(BIGINT_ID, default=0, nullable=False)
    sum_ci_cost_usd = Column(Float, default=0.0, nullable=False)
    sum_comp_cost_usd = Column(Float, default=0.0, nullable=False)
    count_ci_cost = Column(Integer, default=0, nullable=False)
    count_comp_cost = Column(Integer, default=0, nullable=False)
    sum_confidence = Column(Float, default=0.0, nullable=False)
    count_confidence = Column(Integer, default=0, nullable=False)
    abstentions = Column(Integer, default=0, nullable=False)
