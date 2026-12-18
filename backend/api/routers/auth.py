from datetime import datetime, timedelta
import hmac
import secrets
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from database import get_db
from models.user import User, RoleEnum, SiteSettings
from services.warehouse import sync_user_dimension
from services.llm_registry import (
    check_all_providers_health,
    get_all_provider_statuses,
    normalize_provider,
    validate_provider,
)
from services.pricing import (
    list_effective_pricing_catalog,
    lookup_model_rate,
    save_custom_model_rate,
)
from security import (
    create_access_token, 
    ACCESS_TOKEN_EXPIRE_MINUTES,
    get_password_hash,
    verify_password
)
from api.deps import get_current_user, get_current_admin
from mailer import send_otp_email
from schemas.auth import (
    CheckEmailRequest,
    CheckEmailResponse,
    PasswordLoginRequest,
    RegisterOtpRequest,
    RegisterRequest,
    OTPRequest,
    OTPVerify,
    Token,
    UserResponse,
    UserCreateRequest,
    RoleUpdateRequest,
    UserSuspendRequest,
    UserBypassMaintenanceRequest,
    PasswordResetRequest,
    PasswordResetWithOtpRequest,
    SiteSettingsResponse,
    SiteSettingsUpdateRequest,
    ModelPricingUpdateRequest,
)

router = APIRouter()

MAX_OTP_ATTEMPTS = 5
OTP_LOCKOUT_MINUTES = 15
OTP_TTL_MINUTES = 10


def _serialize_user(user: User) -> dict:
    """Serialize a User ORM row into the API user payload shape."""
    role_val = user.role.value if hasattr(user.role, "value") else user.role
    return {
        "id": user.id,
        "email": user.email,
        "role": role_val,
        "has_password": bool(user.hashed_password),
        "is_suspended": 1 if user.is_suspended else 0,
        "bypass_maintenance": 1 if user.bypass_maintenance else 0,
    }


def _build_token_response(user: User) -> dict:
    """Issue a signed JWT and serialized user payload for an active user."""
    user_payload = _serialize_user(user)
    access_token = create_access_token(
        data={"sub": user.email, "role": user_payload["role"]},
        expires_delta=timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
    )
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "user": user_payload,
    }


def _ensure_not_suspended(user: Optional[User]) -> None:
    """Reject authentication or OTP actions for suspended accounts."""
    if user and user.is_suspended:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account suspended. Please contact an administrator.",
        )


def _issue_user_otp(user: User, db: Session) -> str:
    """Issue a fresh 6-digit OTP unless the account is currently brute-force locked."""
    now = datetime.utcnow()
    if user.otp_locked_until and user.otp_locked_until > now:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed verification attempts. Please try again later.",
        )

    otp = "".join([str(secrets.randbelow(10)) for _ in range(6)])
    user.otp = otp
    user.otp_expiry = now + timedelta(minutes=OTP_TTL_MINUTES)
    user.otp_attempts = 0
    user.otp_locked_until = None
    db.commit()
    return otp


def _verify_user_otp_or_raise(user: User, submitted_otp: str, db: Session) -> None:
    """Validate an OTP with constant-time compare, attempt tracking, and temporary lockout."""
    now = datetime.utcnow()
    if user.otp_locked_until and user.otp_locked_until > now:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed verification attempts. Please try again later.",
        )

    if not user.otp:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid verification code. Please request a new code.",
        )

    if user.otp_expiry and user.otp_expiry < now:
        user.otp = None
        user.otp_expiry = None
        user.otp_attempts = 0
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Verification code has expired. Please request a new code.",
        )

    candidate = (submitted_otp or "").strip()
    if not hmac.compare_digest(user.otp, candidate):
        attempts = (user.otp_attempts or 0) + 1
        user.otp_attempts = attempts
        if attempts >= MAX_OTP_ATTEMPTS:
            # Destroy active OTP immediately so it cannot be retried and enforce cooldown.
            user.otp = None
            user.otp_expiry = None
            user.otp_locked_until = now + timedelta(minutes=OTP_LOCKOUT_MINUTES)
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many failed verification attempts. Verification locked; please try again later.",
            )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid verification code.",
        )

    user.otp = None
    user.otp_expiry = None
    user.otp_attempts = 0
    user.otp_locked_until = None

# -----------------------------------------------------------------------------
# Authentication & Registration Endpoints
# -----------------------------------------------------------------------------

@router.post("/check-email", response_model=CheckEmailResponse)
def check_email(request: CheckEmailRequest, db: Session = Depends(get_db)):
    """Check if an email is already registered and if a password is set."""
    norm_email = request.email.lower().strip()
    user = db.query(User).filter(User.email == norm_email).first()
    if not user:
        return {
            "exists": False,
            "email": norm_email,
            "has_password": False,
            "role": None
        }
    return {
        "exists": True,
        "email": user.email,
        "has_password": bool(user.hashed_password),
        "role": user.role.value
    }

@router.post("/login-password", response_model=Token)
def login_password(request: PasswordLoginRequest, db: Session = Depends(get_db)):
    """Authenticate using email and password."""
    norm_email = request.email.lower().strip()
    user = db.query(User).filter(User.email == norm_email).first()

    if not user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Account not found. Please sign up first."
        )

    _ensure_not_suspended(user)

    if not user.hashed_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No password configured for this account. Please sign in with OTP verification."
        )

    if not verify_password(request.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Incorrect password. Please try again or use OTP sign-in."
        )

    return _build_token_response(user)

@router.post("/register-otp")
async def send_register_otp(request: RegisterOtpRequest, db: Session = Depends(get_db)):
    """Dispatch verification code for new user registration."""
    norm_email = request.email.lower().strip()
    user = db.query(User).filter(User.email == norm_email).first()

    _ensure_not_suspended(user)

    if user and user.hashed_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An account with this email already exists. Please log in."
        )

    if not user:
        user = User(email=norm_email, role=RoleEnum.normal)
        db.add(user)
        db.commit()
        db.refresh(user)

    otp = _issue_user_otp(user, db)
    await send_otp_email(to_email=user.email, otp=otp)

    return {"message": "Verification code sent to email"}

@router.post("/register", response_model=Token)
def register(request: RegisterRequest, db: Session = Depends(get_db)):
    """Complete registration by verifying OTP and saving the password."""
    norm_email = request.email.lower().strip()

    if len(request.password) < 6:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Password must be at least 6 characters long."
        )

    user = db.query(User).filter(User.email == norm_email).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Registration session not found. Please request a verification code."
        )

    _ensure_not_suspended(user)

    if user.hashed_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An account with this email already exists. Please log in."
        )

    _verify_user_otp_or_raise(user, request.otp, db)

    user.hashed_password = get_password_hash(request.password)
    sync_user_dimension(
        db,
        user.email,
        role=user.role.value if hasattr(user.role, "value") else user.role,
        is_suspended=bool(user.is_suspended),
        is_account_deleted=False,
    )
    db.commit()
    db.refresh(user)

    return _build_token_response(user)

@router.post("/request-otp")
async def request_otp(request: OTPRequest, db: Session = Depends(get_db)):
    """Dispatch verification code for OTP login."""
    norm_email = request.email.lower().strip()
    user = db.query(User).filter(User.email == norm_email).first()

    _ensure_not_suspended(user)

    if not user:
        # Never honor any client-supplied role during self-registration/OTP login.
        user = User(email=norm_email, role=RoleEnum.normal)
        db.add(user)
        db.commit()
        db.refresh(user)

    otp = _issue_user_otp(user, db)
    await send_otp_email(to_email=user.email, otp=otp)

    return {"message": "OTP sent to email"}

@router.post("/verify-otp", response_model=Token)
def verify_otp(request: OTPVerify, db: Session = Depends(get_db)):
    """Verify 6-digit OTP and issue JWT session token."""
    norm_email = request.email.lower().strip()
    user = db.query(User).filter(User.email == norm_email).first()

    if not user:
        raise HTTPException(status_code=400, detail="User not found")

    _ensure_not_suspended(user)
    _verify_user_otp_or_raise(user, request.otp, db)
    db.commit()

    return _build_token_response(user)

# -----------------------------------------------------------------------------
# Admin User Management & System Health Endpoints
# -----------------------------------------------------------------------------

async def run_system_health_checks(service: Optional[str] = None, db: Session = None):
    import time
    from sqlalchemy import text
    from database import engine
    from mailer import check_smtp_health
    from api.routers.websocket import manager
    import boto3
    from config import settings
    import os
    import httpx
    import asyncio
    
    timestamp = datetime.utcnow().isoformat() + "Z"
    services = []
    
    # 1. Supabase PostgreSQL Database Check
    if not service or service == "supabase_db":
        db_start = time.time()
        try:
            if db:
                ping_val = db.execute(text("SELECT 1")).scalar()
            else:
                with engine.connect() as conn:
                    ping_val = conn.execute(text("SELECT 1")).scalar()
            db_latency = round((time.time() - db_start) * 1000)
            
            host = getattr(engine.url, 'host', 'localhost')
            port = getattr(engine.url, 'port', 5432)
            driver = getattr(engine.url, 'drivername', 'postgresql')
            is_supabase = "supabase" in (host or "").lower() or "pooler" in (host or "").lower()
            
            services.append({
                "id": "supabase_db",
                "name": "Supabase PostgreSQL Database",
                "type": "database",
                "status": "active",
                "healthy": True,
                "latency_ms": db_latency,
                "message": f"PostgreSQL live query succeeded (SELECT 1 -> {ping_val})",
                "details": {
                    "host": host,
                    "port": port,
                    "engine": driver,
                    "is_supabase": is_supabase,
                    "pool_status": "Connected (Port 6543 / 5432)"
                }
            })
        except Exception as e:
            db_latency = round((time.time() - db_start) * 1000)
            services.append({
                "id": "supabase_db",
                "name": "Supabase PostgreSQL Database",
                "type": "database",
                "status": "error",
                "healthy": False,
                "latency_ms": db_latency,
                "message": f"Database query failed: {str(e)}",
                "details": {
                    "host": getattr(engine.url, 'host', 'unknown'),
                    "port": getattr(engine.url, 'port', 5432),
                    "engine": getattr(engine.url, 'drivername', 'postgresql')
                }
            })

    # 2. SMTP2GO Email Delivery Check
    if not service or service == "smtp2go":
        smtp_health = await check_smtp_health()
        services.append({
            "id": "smtp2go",
            **smtp_health
        })

    # 3. Community Intelligence WebSocket Gateway Check
    if not service or service == "websocket_core":
        services.append({
            "id": "websocket_core",
            "name": "WebSocket Telemetry Gateway",
            "type": "websocket",
            "status": "active",
            "healthy": True,
            "latency_ms": 1,
            "message": f"Telemetry manager online with {len(manager.active_connections)} active client(s)",
            "details": {
                "endpoint": "/ws/pipeline",
                "active_clients": len(manager.active_connections),
                "orchestrator_modules": "3.1 to 3.7 Core Telemetry Ready"
            }
        })

    # 4. Render Anti-Sleep Keep-Alive Engine
    if not service or service == "render_keepalive":
        from activity import tracker
        services.append({
            "id": "render_keepalive",
            "name": "Render Anti-Sleep Keep-Alive",
            "type": "heartbeat",
            "status": "active",
            "healthy": True,
            "latency_ms": 1,
            "message": f"Active requests: {tracker.active_requests} | Idle: {round(tracker.idle_seconds)}s | Heartbeats: {tracker.total_pings}",
            "details": {
                "active_requests": tracker.active_requests,
                "idle_seconds": round(tracker.idle_seconds, 1),
                "total_pings": tracker.total_pings,
                "keep_alive_threshold": "45s idle check",
                "strategy": "Ping only when 0 requests active and idle >= 45s"
            }
        })
        
    # 5. Cloudflare R2 Check
    if not service or service == "cloudflare_r2":
        r2_start = time.time()
        try:
            s3 = boto3.client(
                's3',
                endpoint_url=settings.R2_ENDPOINT_URL,
                aws_access_key_id=settings.R2_ACCESS_KEY_ID,
                aws_secret_access_key=settings.R2_SECRET_ACCESS_KEY,
                region_name='us-east-1'
            )
            s3.head_bucket(Bucket=settings.R2_BUCKET_NAME)
            r2_latency = round((time.time() - r2_start) * 1000)
            services.append({
                "id": "cloudflare_r2",
                "name": "Cloudflare R2 Storage",
                "type": "storage",
                "status": "active",
                "healthy": True,
                "latency_ms": r2_latency,
                "message": f"Successfully connected to R2 bucket '{settings.R2_BUCKET_NAME}'",
                "details": {
                    "endpoint": settings.R2_ENDPOINT_URL or "N/A",
                    "bucket": settings.R2_BUCKET_NAME,
                    "access_key": "Configured" if settings.R2_ACCESS_KEY_ID else "Missing"
                }
            })
        except Exception as e:
            r2_latency = round((time.time() - r2_start) * 1000)
            services.append({
                "id": "cloudflare_r2",
                "name": "Cloudflare R2 Storage",
                "type": "storage",
                "status": "error",
                "healthy": False,
                "latency_ms": r2_latency,
                "message": f"R2 Connection failed: {str(e)}",
                "details": {
                    "endpoint": settings.R2_ENDPOINT_URL or "N/A",
                    "bucket": settings.R2_BUCKET_NAME
                }
            })
            
    # 6. LLM API Keys Check (reuses cached/live validation via llm_registry)
    if not service or service == "llm_api":
        try:
            owns_session = db is None
            health_db = db or SessionLocal()
            try:
                llm_health = await check_all_providers_health(
                    health_db,
                    force_refresh=(service == "llm_api"),
                )
            finally:
                if owns_session:
                    health_db.close()
            services.append(llm_health)
        except Exception as e:
            services.append({
                "id": "llm_api",
                "name": "LLM API Providers",
                "type": "ai",
                "status": "error",
                "healthy": False,
                "latency_ms": 0,
                "message": f"LLM check failed: {str(e)}",
                "details": {}
            })
            
    # 7. Data Sources Check (StackOverflow, GitHub, HackerNews)
    if not service or service == "data_sources":
        sources_start = time.time()
        try:
            from pipeline.sources import check_sources_health
            source_statuses = await check_sources_health()
            
            sources_latency = round((time.time() - sources_start) * 1000)
            is_healthy = all(v == "OK" for v in source_statuses.values())
            
            services.append({
                "id": "data_sources",
                "name": "Data Sources (SO, GitHub, HN)",
                "type": "sources",
                "status": "active" if is_healthy else "degraded",
                "healthy": is_healthy,
                "latency_ms": sources_latency,
                "message": "All data sources operational." if is_healthy else "One or more data sources degraded.",
                "details": source_statuses
            })
        except Exception as e:
            sources_latency = round((time.time() - sources_start) * 1000)
            services.append({
                "id": "data_sources",
                "name": "Data Sources (SO, GitHub, HN)",
                "type": "sources",
                "status": "error",
                "healthy": False,
                "latency_ms": sources_latency,
                "message": f"Data sources check failed: {str(e)}",
                "details": {"error": str(e)}
            })

    all_healthy = all(s.get("healthy", False) for s in services)
    any_error = any(s.get("status") == "error" for s in services)
    overall_status = "active" if all_healthy else ("error" if any_error else "degraded")

    return {
        "timestamp": timestamp,
        "overall_status": overall_status,
        "auto_interval_minutes": 10,
        "services": services
    }

@router.get("/system-health")
async def get_system_health(
    service: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin)
):
    """Run diagnostics and check status of connected services."""
    return await run_system_health_checks(service, db)

@router.get("/users", response_model=List[UserResponse])
def get_users(db: Session = Depends(get_db), current_user: User = Depends(get_current_admin)):
    """Retrieve all registered users (Admin Only)."""
    users = db.query(User).order_by(User.id.asc()).all()
    return [_serialize_user(u) for u in users]

@router.post("/users", response_model=UserResponse)
def create_user(
    request: UserCreateRequest, 
    db: Session = Depends(get_db), 
    current_user: User = Depends(get_current_admin)
):
    """Provision a new user account with role and optional password (Admin Only)."""
    norm_email = request.email.lower().strip()
    existing = db.query(User).filter(User.email == norm_email).first()
    if existing:
        raise HTTPException(status_code=400, detail="A user with this email already exists")
        
    hashed = get_password_hash(request.password) if request.password else None
    user = User(email=norm_email, role=request.role, hashed_password=hashed)
    db.add(user)
    sync_user_dimension(
        db,
        norm_email,
        role=request.role.value if hasattr(request.role, "value") else request.role,
        is_suspended=False,
        is_account_deleted=False,
    )
    db.commit()
    db.refresh(user)
    return _serialize_user(user)

@router.delete("/users/{user_id}")
async def delete_user(
    user_id: int, 
    db: Session = Depends(get_db), 
    current_user: User = Depends(get_current_admin)
):
    """Delete a user account (Admin Only)."""
    if user_id == current_user.id:
        raise HTTPException(
            status_code=400, 
            detail="Cannot delete your own active administrator account"
        )
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user_email = user.email
    user_role = user.role.value if hasattr(user.role, "value") else user.role
    db.delete(user)
    sync_user_dimension(
        db,
        user_email,
        role=user_role,
        is_suspended=False,
        is_account_deleted=True,
    )
    db.commit()
    from api.routers.websocket import manager
    await manager.disconnect_user(user_email)
    return {"message": "User deleted successfully", "id": user_id}

@router.put("/users/{user_id}/role", response_model=UserResponse)
def update_user_role(
    user_id: int, 
    request: RoleUpdateRequest, 
    db: Session = Depends(get_db), 
    current_user: User = Depends(get_current_admin)
):
    """Promote or demote a user role (Admin Only)."""
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
        
    # Prevent admin from demoting themselves to avoid lockout
    if user.id == current_user.id and request.role != RoleEnum.admin:
        raise HTTPException(status_code=400, detail="Cannot change your own admin role")
        
    user.role = request.role
    sync_user_dimension(
        db,
        user.email,
        role=request.role.value if hasattr(request.role, "value") else request.role,
        is_suspended=bool(user.is_suspended),
        is_account_deleted=False,
    )
    db.commit()
    db.refresh(user)
    return _serialize_user(user)

@router.put("/users/{user_id}/password")
def reset_user_password(
    user_id: int,
    request: PasswordResetRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin)
):
    """Reset a user's password (Admin Only)."""
    if len(request.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user.hashed_password = get_password_hash(request.password)
    db.commit()
    return {"message": f"Password updated for {user.email}"}

@router.put("/users/{user_id}/suspend", response_model=UserResponse)
async def suspend_user(
    user_id: int,
    request: UserSuspendRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin)
):
    """Suspend or unsuspend a user (Admin Only)."""
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
        
    if user.id == current_user.id:
        raise HTTPException(status_code=400, detail="Cannot suspend yourself")
        
    user.is_suspended = bool(request.is_suspended)
    sync_user_dimension(
        db,
        user.email,
        role=user.role.value if hasattr(user.role, "value") else user.role,
        is_suspended=bool(user.is_suspended),
        is_account_deleted=False,
    )
    db.commit()
    db.refresh(user)
    if user.is_suspended:
        from api.routers.websocket import manager
        await manager.disconnect_user(user.email)
    return _serialize_user(user)

@router.put("/users/{user_id}/bypass", response_model=UserResponse)
def update_user_bypass(
    user_id: int,
    request: UserBypassMaintenanceRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin)
):
    """Toggle maintenance bypass for a user (Admin Only)."""
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
        
    user.bypass_maintenance = bool(request.bypass_maintenance)
    db.commit()
    db.refresh(user)
    return {
        "id": user.id,
        "email": user.email,
        "role": user.role,
        "has_password": bool(user.hashed_password),
        "is_suspended": 1 if user.is_suspended else 0,
        "bypass_maintenance": 1 if user.bypass_maintenance else 0
    }

@router.get("/me", response_model=UserResponse)
def read_users_me(current_user: User = Depends(get_current_user)):
    """Retrieve current authenticated user profile."""
    return {
        "id": current_user.id,
        "email": current_user.email,
        "role": current_user.role,
        "has_password": bool(current_user.hashed_password),
        "is_suspended": 1 if current_user.is_suspended else 0,
        "bypass_maintenance": 1 if current_user.bypass_maintenance else 0
    }

# -----------------------------------------------------------------------------
# Site Settings Endpoints
# -----------------------------------------------------------------------------

@router.get("/settings", response_model=SiteSettingsResponse)
def get_site_settings(db: Session = Depends(get_db)):
    """Get global site settings (Public)."""
    settings = db.query(SiteSettings).first()
    if not settings:
        settings = SiteSettings(id=1, maintenance_mode=False, maintenance_message="Site is under maintenance.")
        db.add(settings)
        db.commit()
        db.refresh(settings)

    active_provider = normalize_provider(
        getattr(settings, "competitor_provider", None),
        settings.competitor_model,
    )
    return {
        "maintenance_mode": 1 if settings.maintenance_mode else 0,
        "maintenance_message": settings.maintenance_message,
        "email_alerts_enabled": 1 if settings.email_alerts_enabled else 0,
        "pipeline_mode": settings.pipeline_mode,
        "competitor_provider": active_provider,
        "competitor_model": settings.competitor_model,
    }


@router.put("/settings", response_model=SiteSettingsResponse)
def update_site_settings(
    request: SiteSettingsUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin)
):
    """Update global site settings (Admin Only)."""
    settings = db.query(SiteSettings).first()
    if not settings:
        settings = SiteSettings(id=1)
        db.add(settings)

    resolved_provider = normalize_provider(request.competitor_provider, request.competitor_model)
    settings.maintenance_mode = bool(request.maintenance_mode)
    settings.maintenance_message = request.maintenance_message
    settings.email_alerts_enabled = bool(request.email_alerts_enabled)
    settings.pipeline_mode = request.pipeline_mode
    settings.competitor_provider = resolved_provider
    settings.competitor_model = request.competitor_model
    db.commit()
    db.refresh(settings)

    return {
        "maintenance_mode": 1 if settings.maintenance_mode else 0,
        "maintenance_message": settings.maintenance_message,
        "email_alerts_enabled": 1 if settings.email_alerts_enabled else 0,
        "pipeline_mode": settings.pipeline_mode,
        "competitor_provider": getattr(settings, "competitor_provider", resolved_provider),
        "competitor_model": settings.competitor_model,
    }


@router.get("/providers")
def list_llm_providers(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin),
):
    """Return cached provider validation status, key presence, and accessible model lists."""
    site = db.query(SiteSettings).first()
    active_model = site.competitor_model if site else "gpt-4o-mini"
    active_provider = normalize_provider(
        getattr(site, "competitor_provider", None) if site else None,
        active_model,
    )
    return {
        "active_provider": active_provider,
        "active_model": active_model,
        "providers": get_all_provider_statuses(db),
    }


@router.post("/providers/{provider}/validate")
async def validate_llm_provider(
    provider: str,
    force_refresh: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin),
):
    """Validate API key and fetch/cache accessible models for a specific provider."""
    if provider.strip().lower() not in ("openai", "gemini", "anthropic"):
        raise HTTPException(status_code=400, detail=f"Unsupported provider: {provider}")
    return await validate_provider(db, provider, force_refresh=force_refresh)


@router.get("/pricing")
def get_model_pricing(
    model_id: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin),
):
    """Return effective built-in + custom model pricing rates (USD per 1M tokens)."""
    if model_id:
        rate = lookup_model_rate(model_id, db=db)
        return {"model_id": model_id, "pricing_available": bool(rate), "rate": rate}
    return {"rates": list_effective_pricing_catalog(db)}


@router.put("/pricing")
def upsert_model_pricing(
    request: ModelPricingUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin),
):
    """Persist custom per-1M USD input/cached/output token rate for a model."""
    if request.input_per_1m < 0 or request.output_per_1m < 0:
        raise HTTPException(status_code=400, detail="Token rates cannot be negative.")
    if request.cached_input_per_1m is not None and request.cached_input_per_1m < 0:
        raise HTTPException(status_code=400, detail="Cached token rate cannot be negative.")
    saved = save_custom_model_rate(
        db,
        model_id=request.model_id,
        provider=normalize_provider(request.provider, request.model_id),
        input_per_1m=request.input_per_1m,
        cached_input_per_1m=request.cached_input_per_1m,
        output_per_1m=request.output_per_1m,
        display_name=request.display_name,
    )
    return {"status": "saved", "rate": saved}

@router.post("/password-reset/request-otp")
async def request_password_reset_otp(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Dispatch 6-digit OTP code to the authenticated user's email to authorize a password reset."""
    otp = _issue_user_otp(current_user, db)
    await send_otp_email(to_email=current_user.email, otp=otp)
    return {"message": f"Verification code sent to {current_user.email}"}

@router.post("/password-reset/verify")
def verify_password_reset(
    request: PasswordResetWithOtpRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Verify 6-digit OTP and update user's account password."""
    if len(request.new_password) < 6:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Password must be at least 6 characters long."
        )

    _verify_user_otp_or_raise(current_user, request.otp, db)
    current_user.hashed_password = get_password_hash(request.new_password)
    db.commit()
    db.refresh(current_user)
    return {"message": "Password updated successfully!"}

