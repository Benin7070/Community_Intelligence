from typing import Any, Dict, List, Optional
from sqlalchemy.orm import Session

from models.user import ModelPricingRate

# Published USD rates per 1M tokens. Versioned suffixes resolve via longest-prefix match.
BUILTIN_PRICING_USD_PER_1M: Dict[str, Dict[str, Any]] = {
    # OpenAI
    "gpt-4o-mini": {
        "provider": "openai",
        "display_name": "GPT-4o mini",
        "input_per_1m": 0.15,
        "cached_input_per_1m": 0.075,
        "output_per_1m": 0.60,
    },
    "gpt-4o": {
        "provider": "openai",
        "display_name": "GPT-4o",
        "input_per_1m": 2.50,
        "cached_input_per_1m": 1.25,
        "output_per_1m": 10.00,
    },
    "gpt-4.1-mini": {
        "provider": "openai",
        "display_name": "GPT-4.1 mini",
        "input_per_1m": 0.40,
        "cached_input_per_1m": 0.10,
        "output_per_1m": 1.60,
    },
    "gpt-4.1-nano": {
        "provider": "openai",
        "display_name": "GPT-4.1 nano",
        "input_per_1m": 0.10,
        "cached_input_per_1m": 0.025,
        "output_per_1m": 0.40,
    },
    "gpt-4.1": {
        "provider": "openai",
        "display_name": "GPT-4.1",
        "input_per_1m": 2.00,
        "cached_input_per_1m": 0.50,
        "output_per_1m": 8.00,
    },
    "o4-mini": {
        "provider": "openai",
        "display_name": "o4-mini",
        "input_per_1m": 1.10,
        "cached_input_per_1m": 0.275,
        "output_per_1m": 4.40,
    },
    "o3-mini": {
        "provider": "openai",
        "display_name": "o3-mini",
        "input_per_1m": 1.10,
        "cached_input_per_1m": 0.55,
        "output_per_1m": 4.40,
    },
    # Google Gemini
    "gemini-2.5-pro": {
        "provider": "gemini",
        "display_name": "Gemini 2.5 Pro",
        "input_per_1m": 1.25,
        "cached_input_per_1m": 0.125,
        "output_per_1m": 10.00,
    },
    "gemini-2.5-flash": {
        "provider": "gemini",
        "display_name": "Gemini 2.5 Flash",
        "input_per_1m": 0.30,
        "cached_input_per_1m": 0.03,
        "output_per_1m": 2.50,
    },
    "gemini-2.0-flash": {
        "provider": "gemini",
        "display_name": "Gemini 2.0 Flash",
        "input_per_1m": 0.10,
        "cached_input_per_1m": 0.025,
        "output_per_1m": 0.40,
    },
    "gemini-1.5-pro": {
        "provider": "gemini",
        "display_name": "Gemini 1.5 Pro",
        "input_per_1m": 1.25,
        "cached_input_per_1m": 0.3125,
        "output_per_1m": 5.00,
    },
    # Anthropic Claude
    "claude-3-5-sonnet": {
        "provider": "anthropic",
        "display_name": "Claude 3.5 Sonnet",
        "input_per_1m": 3.00,
        "cached_input_per_1m": None,
        "output_per_1m": 15.00,
    },
    "claude-3.5-sonnet": {
        "provider": "anthropic",
        "display_name": "Claude 3.5 Sonnet",
        "input_per_1m": 3.00,
        "cached_input_per_1m": None,
        "output_per_1m": 15.00,
    },
    "claude-sonnet-4": {
        "provider": "anthropic",
        "display_name": "Claude Sonnet 4",
        "input_per_1m": 3.00,
        "cached_input_per_1m": 0.30,
        "output_per_1m": 15.00,
    },
    "claude-sonnet-5.5": {
        "provider": "anthropic",
        "display_name": "Claude Sonnet 5.5",
        "input_per_1m": 2.00,
        "cached_input_per_1m": 0.10,
        "output_per_1m": 10.00,
    },
    "claude-sonnet-5-5": {
        "provider": "anthropic",
        "display_name": "Claude Sonnet 5.5",
        "input_per_1m": 2.00,
        "cached_input_per_1m": 0.10,
        "output_per_1m": 10.00,
    },
    "claude-opus-5.5": {
        "provider": "anthropic",
        "display_name": "Claude Opus 5.5",
        "input_per_1m": 4.00,
        "cached_input_per_1m": 0.20,
        "output_per_1m": 20.00,
    },
    "claude-opus-5-5": {
        "provider": "anthropic",
        "display_name": "Claude Opus 5.5",
        "input_per_1m": 4.00,
        "cached_input_per_1m": 0.20,
        "output_per_1m": 20.00,
    },
    "claude-haiku-5.5": {
        "provider": "anthropic",
        "display_name": "Claude Haiku 5.5",
        "input_per_1m": 0.10,
        "cached_input_per_1m": 0.01,
        "output_per_1m": 0.50,
    },
    "claude-haiku-5-5": {
        "provider": "anthropic",
        "display_name": "Claude Haiku 5.5",
        "input_per_1m": 0.10,
        "cached_input_per_1m": 0.01,
        "output_per_1m": 0.50,
    },
}

_CUSTOM_PRICING_CACHE: Dict[str, Dict[str, Any]] = {}


def canonical_pricing_key(model_id: Optional[str]) -> str:
    raw = (model_id or "").strip()
    if "(" in raw and raw.endswith(")"):
        raw = raw.split("(", 1)[1].rstrip(")").strip()
    return raw.lower().removeprefix("models/")


def warm_pricing_cache(db: Session) -> None:
    rows = db.query(ModelPricingRate).all()
    _CUSTOM_PRICING_CACHE.clear()
    for row in rows:
        key = canonical_pricing_key(row.model_key)
        _CUSTOM_PRICING_CACHE[key] = {
            "provider": row.provider,
            "display_name": row.display_name or row.model_key,
            "input_per_1m": float(row.input_per_1m),
            "cached_input_per_1m": (
                float(row.cached_input_per_1m) if row.cached_input_per_1m is not None else None
            ),
            "output_per_1m": float(row.output_per_1m),
            "source": "custom",
        }


def save_custom_model_rate(
    db: Session,
    *,
    model_id: str,
    provider: str,
    input_per_1m: float,
    output_per_1m: float,
    cached_input_per_1m: Optional[float] = None,
    display_name: Optional[str] = None,
) -> Dict[str, Any]:
    key = canonical_pricing_key(model_id)
    row = db.query(ModelPricingRate).filter(ModelPricingRate.model_key == key).first()
    if not row:
        row = ModelPricingRate(model_key=key)
        db.add(row)
    row.provider = (provider or "openai").strip().lower()
    row.display_name = display_name or model_id
    row.input_per_1m = float(input_per_1m)
    row.cached_input_per_1m = float(cached_input_per_1m) if cached_input_per_1m is not None else None
    row.output_per_1m = float(output_per_1m)
    db.commit()
    db.refresh(row)

    entry = {
        "model_key": row.model_key,
        "provider": row.provider,
        "display_name": row.display_name,
        "input_per_1m": float(row.input_per_1m),
        "cached_input_per_1m": (
            float(row.cached_input_per_1m) if row.cached_input_per_1m is not None else None
        ),
        "output_per_1m": float(row.output_per_1m),
        "source": "custom",
    }
    _CUSTOM_PRICING_CACHE[key] = entry
    return entry


def _resolve_from_dict(table: Dict[str, Dict[str, Any]], key: str) -> Optional[Dict[str, Any]]:
    if key in table:
        return {**table[key], "matched_key": key}
    # Longest-prefix match avoids 'gpt-4o' matching 'gpt-4o-mini-2024-07-18'
    for candidate in sorted(table.keys(), key=len, reverse=True):
        if key.startswith(candidate + "-") or key.startswith(candidate + "@"):
            return {**table[candidate], "matched_key": candidate}
    return None


def lookup_model_rate(model_id: Optional[str], db: Optional[Session] = None) -> Optional[Dict[str, Any]]:
    key = canonical_pricing_key(model_id)
    if not key:
        return None

    if db is not None and not _CUSTOM_PRICING_CACHE:
        warm_pricing_cache(db)

    custom_match = _resolve_from_dict(_CUSTOM_PRICING_CACHE, key)
    if custom_match:
        return {**custom_match, "source": "custom"}

    if db is not None:
        row = db.query(ModelPricingRate).filter(ModelPricingRate.model_key == key).first()
        if row:
            entry = {
                "matched_key": row.model_key,
                "provider": row.provider,
                "display_name": row.display_name or row.model_key,
                "input_per_1m": float(row.input_per_1m),
                "cached_input_per_1m": (
                    float(row.cached_input_per_1m) if row.cached_input_per_1m is not None else None
                ),
                "output_per_1m": float(row.output_per_1m),
                "source": "custom",
            }
            _CUSTOM_PRICING_CACHE[key] = entry
            return entry

    builtin_match = _resolve_from_dict(BUILTIN_PRICING_USD_PER_1M, key)
    if builtin_match:
        return {**builtin_match, "source": "catalog"}
    return None


def list_effective_pricing_catalog(db: Session) -> List[Dict[str, Any]]:
    warm_pricing_cache(db)
    merged: Dict[str, Dict[str, Any]] = {}
    for k, v in BUILTIN_PRICING_USD_PER_1M.items():
        merged[k] = {"model_key": k, **v, "source": "catalog"}
    for k, v in _CUSTOM_PRICING_CACHE.items():
        merged[k] = {"model_key": k, **v, "source": "custom"}
    return sorted(merged.values(), key=lambda x: (x.get("provider", ""), x["model_key"]))


def compute_stage_cost(
    *,
    model_id: Optional[str],
    input_tokens: int,
    output_tokens: int,
    cached_tokens: int = 0,
    source_type: str = "llm",
    db: Optional[Session] = None,
) -> Dict[str, Any]:
    """
    Compute exact USD breakdown using official or admin-configured per-1M token rates.
    Deterministic stages cost $0.00; unconfigured models report pricing_available=False.
    """
    if source_type == "deterministic":
        return {
            "pricing_available": True,
            "pricing_source": "deterministic",
            "currency": "USD",
            "input_rate_per_1m": 0.0,
            "cached_input_rate_per_1m": 0.0,
            "output_rate_per_1m": 0.0,
            "input_cost_usd": 0.0,
            "cached_cost_usd": 0.0,
            "output_cost_usd": 0.0,
            "total_cost_usd": 0.0,
        }

    rate = lookup_model_rate(model_id, db=db)
    if not rate:
        return {
            "pricing_available": False,
            "pricing_source": "unlisted",
            "currency": "USD",
            "input_rate_per_1m": None,
            "cached_input_rate_per_1m": None,
            "output_rate_per_1m": None,
            "input_cost_usd": None,
            "cached_cost_usd": None,
            "output_cost_usd": None,
            "total_cost_usd": None,
        }

    safe_in = max(0, int(input_tokens or 0))
    safe_cached = min(safe_in, max(0, int(cached_tokens or 0)))
    safe_uncached = max(0, safe_in - safe_cached)
    safe_out = max(0, int(output_tokens or 0))

    in_rate = float(rate["input_per_1m"])
    c_rate = (
        float(rate["cached_input_per_1m"])
        if rate.get("cached_input_per_1m") is not None
        else in_rate
    )
    out_rate = float(rate["output_per_1m"])

    in_cost = (safe_uncached / 1_000_000.0) * in_rate
    c_cost = (safe_cached / 1_000_000.0) * c_rate
    out_cost = (safe_out / 1_000_000.0) * out_rate
    total_cost = in_cost + c_cost + out_cost

    return {
        "pricing_available": True,
        "pricing_source": rate.get("source", "catalog"),
        "currency": "USD",
        "input_rate_per_1m": in_rate,
        "cached_input_rate_per_1m": c_rate,
        "output_rate_per_1m": out_rate,
        "input_cost_usd": round(in_cost, 8),
        "cached_cost_usd": round(c_cost, 8),
        "output_cost_usd": round(out_cost, 8),
        "total_cost_usd": round(total_cost, 8),
    }


def make_token_stage_entry(
    stage_id: str,
    stage_label: str,
    *,
    source_type: str = "llm",
    token_details: Optional[Dict[str, Any]] = None,
    fallback_provider: str = "none",
    fallback_model_id: str = "",
    db: Optional[Session] = None,
) -> Dict[str, Any]:
    """Normalize a node/baseline usage dict into a TokenStageEntry dict with computed USD cost."""
    det = token_details or {}
    if source_type == "deterministic":
        in_tok = cached_tok = out_tok = reason_tok = tot_tok = 0
        calls = 0
        usage_avail = True
        prov = det.get("provider") or "local"
        mod = det.get("model_id") or "deterministic-math"
    else:
        in_tok = int(det.get("input_tokens") or 0)
        cached_tok = int(det.get("cached_tokens") or 0)
        out_tok = int(det.get("output_tokens") or 0)
        reason_tok = int(det.get("reasoning_tokens") or 0)
        tot_tok = int(det.get("total_tokens") or (in_tok + out_tok))
        calls = int(det.get("call_count") or (1 if tot_tok > 0 or det.get("usage_available") else 0))
        usage_avail = bool(det.get("usage_available"))
        prov = det.get("provider") or fallback_provider or "none"
        mod = det.get("model_id") or fallback_model_id or ""

    cost = compute_stage_cost(
        model_id=mod,
        input_tokens=in_tok,
        cached_tokens=cached_tok,
        output_tokens=out_tok,
        source_type=source_type,
        db=db,
    )
    return {
        "stage_id": stage_id,
        "stage_label": stage_label,
        "source_type": source_type,
        "provider": prov,
        "model_id": mod,
        "call_count": calls,
        "usage_available": usage_avail,
        "input_tokens": in_tok,
        "cached_tokens": cached_tok,
        "output_tokens": out_tok,
        "reasoning_tokens": reason_tok,
        "total_tokens": tot_tok,
        "cost": cost,
    }


def build_token_breakdown(
    *,
    baseline_entry: Dict[str, Any],
    ci_stages: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """Aggregate exact token & USD cost totals across CI stages vs Baseline."""
    ci_in = sum(int(s.get("input_tokens") or 0) for s in ci_stages)
    ci_cached = sum(int(s.get("cached_tokens") or 0) for s in ci_stages)
    ci_out = sum(int(s.get("output_tokens") or 0) for s in ci_stages)
    ci_reason = sum(int(s.get("reasoning_tokens") or 0) for s in ci_stages)
    ci_tot = sum(int(s.get("total_tokens") or 0) for s in ci_stages)

    pricing_complete = True
    known_cost = 0.0
    for s in ci_stages:
        sc = s.get("cost") or {}
        if s.get("source_type") == "deterministic":
            continue
        if (s.get("total_tokens") or 0) == 0 and (s.get("call_count") or 0) == 0:
            continue
        if sc.get("pricing_available") and sc.get("total_cost_usd") is not None:
            known_cost += float(sc["total_cost_usd"])
        else:
            pricing_complete = False

    known_cost = round(known_cost, 8)
    ci_total_cost = known_cost if pricing_complete else None

    base_tot = int(baseline_entry.get("total_tokens") or 0)
    base_cost_obj = baseline_entry.get("cost") or {}
    base_cost = (
        float(base_cost_obj["total_cost_usd"])
        if base_cost_obj.get("pricing_available") and base_cost_obj.get("total_cost_usd") is not None
        else None
    )

    grand_cost = (
        round(ci_total_cost + base_cost, 8)
        if (ci_total_cost is not None and base_cost is not None)
        else None
    )
    delta_cost = (
        round(ci_total_cost - base_cost, 8)
        if (ci_total_cost is not None and base_cost is not None)
        else None
    )
    ratio = round(ci_tot / base_tot, 2) if base_tot > 0 else None

    return {
        "baseline": baseline_entry,
        "ci_totals": {
            "input_tokens": ci_in,
            "cached_tokens": ci_cached,
            "output_tokens": ci_out,
            "reasoning_tokens": ci_reason,
            "total_tokens": ci_tot,
            "total_cost_usd": ci_total_cost,
            "known_cost_usd": known_cost,
            "pricing_complete": pricing_complete,
        },
        "ci_stages": ci_stages,
        "grand_total_tokens": ci_tot + base_tot,
        "grand_total_cost_usd": grand_cost,
        "delta_tokens": ci_tot - base_tot,
        "delta_cost_usd": delta_cost,
        "ratio_to_baseline": ratio,
    }
