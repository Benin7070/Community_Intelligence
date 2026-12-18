from sqlalchemy import Column, Integer, String, DateTime, Enum, Boolean, Text, Float
import enum
from database import Base
from datetime import datetime

class RoleEnum(str, enum.Enum):
    normal = "normal"
    admin = "admin"

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, unique=True, index=True, nullable=False)
    role = Column(Enum(RoleEnum), default=RoleEnum.normal, nullable=False)
    
    # Password authentication
    hashed_password = Column(String, nullable=True)

    # OTP fields
    otp = Column(String, nullable=True)
    otp_expiry = Column(DateTime, nullable=True)
    otp_attempts = Column(Integer, default=0, nullable=False, server_default="0")
    otp_locked_until = Column(DateTime, nullable=True)
    
    is_suspended = Column(Boolean, default=False, nullable=False)
    bypass_maintenance = Column(Boolean, default=False, nullable=False)
    
    created_at = Column(DateTime, default=datetime.utcnow)

class SiteSettings(Base):
    __tablename__ = "site_settings"
    
    id = Column(Integer, primary_key=True, index=True)
    maintenance_mode = Column(Boolean, default=False, nullable=False)
    maintenance_message = Column(String, default="The site is temporarily closed for maintenance. Please check back later.")
    email_alerts_enabled = Column(Boolean, default=True, nullable=False)
    pipeline_mode = Column(String, default="real", nullable=False)
    competitor_provider = Column(String, default="openai", nullable=False)
    competitor_model = Column(String, default="gpt-4o-mini", nullable=False)


class ProviderModelCache(Base):
    __tablename__ = "provider_model_cache"

    provider = Column(String, primary_key=True, index=True)
    key_configured = Column(Boolean, default=False, nullable=False)
    key_hash = Column(String, nullable=True)
    key_hint = Column(String, nullable=True)
    is_valid = Column(Boolean, default=False, nullable=False)
    status = Column(String, default="idle", nullable=False)
    error_message = Column(Text, nullable=True)
    latency_ms = Column(Integer, default=0, nullable=False)
    models_json = Column(Text, default="[]", nullable=False)
    validated_at = Column(DateTime, nullable=True)


class ModelPricingRate(Base):
    __tablename__ = "model_pricing_rates"

    model_key = Column(String, primary_key=True, index=True)
    provider = Column(String, default="openai", nullable=False)
    display_name = Column(String, nullable=True)
    input_per_1m = Column(Float, nullable=False)
    cached_input_per_1m = Column(Float, nullable=True)
    output_per_1m = Column(Float, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
