import asyncio
import hashlib
import json
import os
import time
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

from config import settings
from models.user import ProviderModelCache

SUPPORTED_PROVIDERS = ("openai", "gemini", "anthropic")

PROVIDER_META: Dict[str, Dict[str, str]] = {
    "openai": {
        "id": "openai",
        "name": "OpenAI",
        "env_var": "OPENAI_API_KEY",
        "default_model": "gpt-4o-mini",
    },
    "gemini": {
        "id": "gemini",
        "name": "Google Gemini",
        "env_var": "GEMINI_API_KEY",
        "default_model": "gemini-2.0-flash",
    },
    "anthropic": {
        "id": "anthropic",
        "name": "Anthropic",
        "env_var": "ANTHROPIC_API_KEY",
        "default_model": "claude-3-5-sonnet-20241022",
    },
}

_OPENAI_EXCLUDE_TOKENS = (
    "embed",
    "whisper",
    "tts",
    "dall-e",
    "moderation",
    "realtime",
    "transcribe",
    "audio",
    "image",
    "sora",
    "babbage",
    "davinci",
    "search-preview",
)

_OPENAI_PRIORITY = {
    "gpt-4o-mini": 0,
    "gpt-4o": 1,
    "gpt-4.1-mini": 2,
    "gpt-4.1": 3,
    "gpt-4.1-nano": 4,
    "o4-mini": 5,
    "o3-mini": 6,
    "o3": 7,
    "gpt-5-mini": 8,
    "gpt-5": 9,
}

_GEMINI_PRIORITY = {
    "gemini-2.5-flash": 0,
    "gemini-2.5-pro": 1,
    "gemini-2.0-flash": 2,
    "gemini-2.0-flash-lite": 3,
    "gemini-1.5-pro": 4,
    "gemini-1.5-flash": 5,
}

# In-process mirror of ProviderModelCache backed by PostgreSQL/SQLite.
_MEMORY_CACHE: Dict[str, Dict[str, Any]] = {}
_PROVIDER_LOCKS: Dict[str, asyncio.Lock] = {}


def _lock_for(provider: str) -> asyncio.Lock:
    lock = _PROVIDER_LOCKS.get(provider)
    if lock is None:
        lock = asyncio.Lock()
        _PROVIDER_LOCKS[provider] = lock
    return lock


def normalize_provider(provider: Optional[str], fallback_model: Optional[str] = None) -> str:
    raw = (provider or "").strip().lower()
    if raw in SUPPORTED_PROVIDERS:
        return raw
    if raw in ("google", "google_gemini", "genai"):
        return "gemini"
    if raw in ("claude",):
        return "anthropic"
    if raw in ("chatgpt",):
        return "openai"
    return infer_provider_from_model(fallback_model)


def infer_provider_from_model(model_id: Optional[str]) -> str:
    low = (model_id or "").strip().lower()
    if "claude" in low or "anthropic" in low:
        return "anthropic"
    if "gemini" in low or "gemma" in low or "google" in low:
        return "gemini"
    return "openai"


def get_provider_key(provider: str) -> str:
    norm = normalize_provider(provider)
    env_var = PROVIDER_META[norm]["env_var"]
    val = os.getenv(env_var, getattr(settings, env_var, "")) or ""
    return val.strip().strip("'\"").strip()


def _key_hash(key: str) -> Optional[str]:
    if not key:
        return None
    return hashlib.sha256(key.encode("utf-8")).hexdigest()[:16]


def _key_hint(key: str) -> Optional[str]:
    if not key:
        return None
    if len(key) <= 10:
        return f"{key[:2]}...({len(key)} chars)"
    return f"{key[:5]}...{key[-4:]}"


def _friendly_error(provider: str, exc: Exception) -> str:
    msg = str(exc or "").strip()
    low = msg.lower()
    if "401" in msg or "invalid x-api-key" in low or "incorrect api key" in low or "api_key_invalid" in low or "api key not valid" in low:
        return f"Authentication failed: {PROVIDER_META[provider]['env_var']} was rejected by {PROVIDER_META[provider]['name']}."
    if "403" in msg or "permission" in low:
        return f"Access denied (403) by {PROVIDER_META[provider]['name']}."
    if "429" in msg or "quota" in low or "rate limit" in low:
        return f"Rate limit or quota exceeded (429) on {PROVIDER_META[provider]['name']}."
    if isinstance(exc, asyncio.TimeoutError) or "timed out" in low or "timeout" in low:
        return f"Timed out connecting to {PROVIDER_META[provider]['name']} (12s)."
    compact = " ".join(msg.split())
    return compact[:220] if compact else f"Validation failed for {PROVIDER_META[provider]['name']}."


def _parse_models_json(raw: Optional[str]) -> List[Dict[str, str]]:
    if not raw:
        return []
    try:
        data = json.loads(raw)
        if isinstance(data, list):
            return [m for m in data if isinstance(m, dict) and m.get("id")]
    except Exception:
        pass
    return []


def _serialize_entry(
    provider: str,
    *,
    key: str,
    row: Optional[ProviderModelCache],
    from_cache: bool,
) -> Dict[str, Any]:
    meta = PROVIDER_META[provider]
    k_hash = _key_hash(key)
    k_hint = _key_hint(key)
    if not key:
        return {
            "provider": provider,
            "name": meta["name"],
            "env_var": meta["env_var"],
            "default_model": meta["default_model"],
            "key_configured": False,
            "key_hint": None,
            "is_valid": False,
            "status": "missing",
            "error_message": f"{meta['env_var']} is not set in environment.",
            "latency_ms": 0,
            "models": [],
            "validated_at": None,
            "from_cache": False,
        }

    if row and row.key_hash == k_hash:
        models = _parse_models_json(row.models_json)
        return {
            "provider": provider,
            "name": meta["name"],
            "env_var": meta["env_var"],
            "default_model": meta["default_model"],
            "key_configured": True,
            "key_hint": k_hint,
            "is_valid": bool(row.is_valid),
            "status": row.status or ("valid" if row.is_valid else "invalid"),
            "error_message": row.error_message,
            "latency_ms": int(row.latency_ms or 0),
            "models": models,
            "validated_at": row.validated_at.isoformat() + "Z" if row.validated_at else None,
            "from_cache": from_cache,
        }

    return {
        "provider": provider,
        "name": meta["name"],
        "env_var": meta["env_var"],
        "default_model": meta["default_model"],
        "key_configured": True,
        "key_hint": k_hint,
        "is_valid": False,
        "status": "untested",
        "error_message": None,
        "latency_ms": 0,
        "models": [],
        "validated_at": None,
        "from_cache": False,
    }


def _save_cache_entry(
    db: Session,
    provider: str,
    *,
    key: str,
    is_valid: bool,
    status: str,
    error_message: Optional[str],
    latency_ms: int,
    models: List[Dict[str, str]],
) -> Dict[str, Any]:
    now = datetime.utcnow()
    k_hash = _key_hash(key)
    k_hint = _key_hint(key)
    models_json = json.dumps(models)

    row = db.query(ProviderModelCache).filter(ProviderModelCache.provider == provider).first()
    if not row:
        row = ProviderModelCache(provider=provider)
        db.add(row)

    row.key_configured = bool(key)
    row.key_hash = k_hash
    row.key_hint = k_hint
    row.is_valid = bool(is_valid)
    row.status = status
    row.error_message = error_message
    row.latency_ms = int(latency_ms or 0)
    row.models_json = models_json
    row.validated_at = now
    db.commit()
    db.refresh(row)

    payload = _serialize_entry(provider, key=key, row=row, from_cache=False)
    _MEMORY_CACHE[provider] = {**payload, "_key_hash": k_hash}
    return payload


def _get_cached_entry(db: Optional[Session], provider: str, key: str) -> Optional[Dict[str, Any]]:
    k_hash = _key_hash(key)
    mem = _MEMORY_CACHE.get(provider)
    if mem and mem.get("_key_hash") == k_hash:
        return {**{k: v for k, v in mem.items() if k != "_key_hash"}, "from_cache": True}

    if db is None:
        return None
    row = db.query(ProviderModelCache).filter(ProviderModelCache.provider == provider).first()
    if row and row.key_hash == k_hash and row.status in ("valid", "invalid"):
        payload = _serialize_entry(provider, key=key, row=row, from_cache=True)
        _MEMORY_CACHE[provider] = {**payload, "_key_hash": k_hash}
        return payload
    return None


async def _validate_openai(key: str) -> List[Dict[str, str]]:
    from openai import AsyncOpenAI

    client = AsyncOpenAI(api_key=key, timeout=12.0)
    page = await asyncio.wait_for(client.models.list(), timeout=12.0)
    raw_items = getattr(page, "data", []) or []

    models: List[Dict[str, str]] = []
    seen = set()
    for item in raw_items:
        mid = (getattr(item, "id", "") or "").strip()
        if not mid or mid in seen:
            continue
        low = mid.lower()
        if any(tok in low for tok in _OPENAI_EXCLUDE_TOKENS):
            continue
        if not (
            low.startswith("gpt-")
            or low.startswith("o1")
            or low.startswith("o3")
            or low.startswith("o4")
            or low.startswith("chatgpt-")
        ):
            continue
        seen.add(mid)
        models.append({"id": mid, "display_name": mid})

    models.sort(key=lambda m: (_OPENAI_PRIORITY.get(m["id"], 100), m["id"]))
    return models


async def _validate_gemini(key: str) -> List[Dict[str, str]]:
    def _sync_list() -> List[Dict[str, str]]:
        from google import genai

        client = genai.Client(api_key=key)
        items: List[Dict[str, str]] = []
        seen = set()
        for m in client.models.list():
            actions = list(getattr(m, "supported_actions", None) or [])
            if actions and "generateContent" not in actions:
                continue
            raw_name = (getattr(m, "name", "") or "").strip()
            mid = raw_name.removeprefix("models/")
            if not mid or mid in seen:
                continue
            seen.add(mid)
            disp = (getattr(m, "display_name", None) or mid).strip()
            items.append({"id": mid, "display_name": disp})
        items.sort(key=lambda m: (_GEMINI_PRIORITY.get(m["id"], 100), m["id"]))
        return items

    return await asyncio.wait_for(asyncio.to_thread(_sync_list), timeout=12.0)


async def _validate_anthropic(key: str) -> List[Dict[str, str]]:
    from anthropic import AsyncAnthropic

    client = AsyncAnthropic(api_key=key, timeout=12.0)
    page = await asyncio.wait_for(client.models.list(), timeout=12.0)
    raw_items = getattr(page, "data", []) or []
    models: List[Dict[str, str]] = []
    seen = set()
    for item in raw_items:
        mid = (getattr(item, "id", "") or "").strip()
        if not mid or mid in seen:
            continue
        seen.add(mid)
        disp = (getattr(item, "display_name", None) or mid).strip()
        models.append({"id": mid, "display_name": disp})
    return models


async def validate_provider(
    db: Session,
    provider: str,
    *,
    force_refresh: bool = False,
) -> Dict[str, Any]:
    """
    Validate API key availability and live accessibility for a provider,
    fetch its accessible models list, and cache the result in DB + memory.
    """
    norm = normalize_provider(provider)
    async with _lock_for(norm):
        key = get_provider_key(norm)
        if not key:
            return _save_cache_entry(
                db,
                norm,
                key="",
                is_valid=False,
                status="missing",
                error_message=f"{PROVIDER_META[norm]['env_var']} is not set in environment.",
                latency_ms=0,
                models=[],
            )

        if not force_refresh:
            cached = _get_cached_entry(db, norm, key)
            if cached:
                return cached

        t0 = time.perf_counter()
        try:
            if norm == "openai":
                models = await _validate_openai(key)
            elif norm == "gemini":
                models = await _validate_gemini(key)
            else:
                models = await _validate_anthropic(key)

            latency_ms = round((time.perf_counter() - t0) * 1000)
            if not models:
                return _save_cache_entry(
                    db,
                    norm,
                    key=key,
                    is_valid=False,
                    status="invalid",
                    error_message=f"{PROVIDER_META[norm]['name']} authenticated, but no generative chat models are accessible for this key.",
                    latency_ms=latency_ms,
                    models=[],
                )

            return _save_cache_entry(
                db,
                norm,
                key=key,
                is_valid=True,
                status="valid",
                error_message=None,
                latency_ms=latency_ms,
                models=models,
            )
        except Exception as exc:
            latency_ms = round((time.perf_counter() - t0) * 1000)
            return _save_cache_entry(
                db,
                norm,
                key=key,
                is_valid=False,
                status="invalid",
                error_message=_friendly_error(norm, exc),
                latency_ms=latency_ms,
                models=[],
            )


def get_all_provider_statuses(db: Session) -> List[Dict[str, Any]]:
    """Return cached/present status and accessible models for all providers without making network calls."""
    statuses: List[Dict[str, Any]] = []
    for provider in SUPPORTED_PROVIDERS:
        key = get_provider_key(provider)
        if not key:
            statuses.append(_serialize_entry(provider, key="", row=None, from_cache=False))
            continue
        cached = _get_cached_entry(db, provider, key)
        if cached:
            statuses.append(cached)
        else:
            statuses.append(_serialize_entry(provider, key=key, row=None, from_cache=False))
    return statuses


def get_cached_model_for_provider(db: Optional[Session], provider: str) -> str:
    """Return the first cached accessible model for a provider, or its safe default."""
    norm = normalize_provider(provider)
    key = get_provider_key(norm)
    if key:
        cached = _get_cached_entry(db, norm, key)
        if cached and cached.get("is_valid") and cached.get("models"):
            return cached["models"][0]["id"]
    return PROVIDER_META[norm]["default_model"]


def get_cached_valid_providers(db: Optional[Session] = None) -> Dict[str, Dict[str, Any]]:
    """Return map of provider -> cached status dict for runtime LLM execution decisions."""
    out: Dict[str, Dict[str, Any]] = {}
    for p in SUPPORTED_PROVIDERS:
        key = get_provider_key(p)
        cached = _get_cached_entry(db, p, key) if key else None
        if cached:
            out[p] = cached
    return out


def warm_provider_cache(db: Session) -> None:
    """Hydrate in-memory provider validation cache from persistent DB table on boot."""
    rows = db.query(ProviderModelCache).all()
    for row in rows:
        prov = normalize_provider(row.provider)
        key = get_provider_key(prov)
        if key and row.key_hash == _key_hash(key):
            payload = _serialize_entry(prov, key=key, row=row, from_cache=True)
            _MEMORY_CACHE[prov] = {**payload, "_key_hash": row.key_hash}


async def check_all_providers_health(
    db: Session,
    *,
    force_refresh: bool = False,
) -> Dict[str, Any]:
    """Shared health check helper used by System Health (auth.py) and Control Center."""
    t0 = time.perf_counter()
    results = []
    for p in SUPPORTED_PROVIDERS:
        res = await validate_provider(db, p, force_refresh=force_refresh)
        results.append(res)

    latency_ms = round((time.perf_counter() - t0) * 1000)
    valid_providers = [r["name"] for r in results if r["is_valid"]]
    configured_providers = [r["name"] for r in results if r["key_configured"]]
    invalid_notes = [
        f"{r['name']} ({r['error_message'] or r['status']})"
        for r in results
        if r["key_configured"] and not r["is_valid"]
    ]

    if valid_providers:
        status = "active"
        msg = f"{len(valid_providers)}/{len(SUPPORTED_PROVIDERS)} provider(s) validated: {', '.join(valid_providers)}."
        if invalid_notes:
            msg += f" Failed: {'; '.join(invalid_notes)}"
    elif configured_providers:
        status = "degraded"
        msg = f"Keys configured ({', '.join(configured_providers)}) but validation failed. G4F/extractive fallback active."
    else:
        status = "degraded"
        msg = "No official provider keys configured. Fallback mode active."

    return {
        "id": "llm_api",
        "name": "LLM API Providers",
        "type": "ai",
        "status": status,
        "healthy": len(valid_providers) > 0,
        "latency_ms": latency_ms,
        "message": msg,
        "details": {
            "validated_providers": ", ".join(valid_providers) if valid_providers else "None",
            "configured_keys": ", ".join(configured_providers) if configured_providers else "None",
            "accessible_model_counts": ", ".join(f"{r['name']}: {len(r['models'])}" for r in results),
            "provider_errors": "; ".join(invalid_notes) if invalid_notes else "None",
        },
    }
