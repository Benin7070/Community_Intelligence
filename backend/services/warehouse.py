from datetime import datetime, timedelta
from typing import Optional, Dict, Any, Tuple
from sqlalchemy import func, or_, desc
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from models.user import User
from models.chat import Chat, ChatMessage
from models.preference import ModelPreference
from models.warehouse import (
    DimUser,
    DimModel,
    DimChat,
    DimDate,
    FactChatTurn,
    AggDailyModelKpi,
)


def normalize_model(raw_model: Optional[str]) -> Tuple[str, str, str, str]:
    """Map raw competitor_model strings into (model_key, model_family, provider, display_name)."""
    raw = (raw_model or "").strip()
    low = raw.lower()
    if not raw or low in ("openai (gpt-4o-mini)", "gpt-4o-mini"):
        return ("gpt-4o-mini", "gpt-4o-mini", "openai", "GPT-4o mini")
    if low == "gpt-4o" or "openai (gpt-4o)" in low:
        return ("gpt-4o", "gpt-4o", "openai", "GPT-4o")
    if low.startswith("claude") or "anthropic" in low:
        clean = raw.split("(")[-1].rstrip(")").strip() if "(" in raw else raw
        clean_low = clean.lower()
        if "claude-3.5-sonnet" in low or "claude-3-5-sonnet" in low:
            return ("claude-3.5-sonnet", "claude-3.5-sonnet", "anthropic", "Claude 3.5 Sonnet")
        return (clean_low, clean_low, "anthropic", clean)
    if low.startswith("gemini") or low.startswith("gemma") or "google" in low:
        clean = raw.split("(")[-1].rstrip(")").strip() if "(" in raw else raw
        clean_low = clean.lower().removeprefix("models/")
        if clean_low == "gemini-1.5-pro":
            return ("gemini-1.5-pro", "gemini-1.5-pro", "gemini", "Gemini 1.5 Pro")
        return (clean_low, clean_low, "gemini", clean)
    if (
        low.startswith("gpt-")
        or low.startswith("o1")
        or low.startswith("o3")
        or low.startswith("o4")
        or low.startswith("chatgpt-")
        or "openai" in low
    ):
        clean = raw.split("(")[-1].rstrip(")").strip() if "(" in raw else raw
        clean_low = clean.lower()
        return (clean_low, clean_low, "openai", clean)
    return (low.replace(" ", "_"), "other", "custom", raw)


def normalize_outcome(preferred_model: Optional[str]) -> str:
    if not preferred_model:
        return "unvoted"
    low = str(preferred_model).strip().lower()
    if low == "ci_pipeline":
        return "ci_pipeline"
    if low in ("competitor", "chatgpt"):
        return "competitor"
    if low == "tie":
        return "tie"
    return "unvoted"


def _date_sk_for(dt: Optional[datetime]) -> int:
    d = (dt or datetime.utcnow()).date()
    return int(d.strftime("%Y%m%d"))


def ensure_dim_date(db: Session, dt: Optional[datetime]) -> int:
    target_dt = (dt or datetime.utcnow()).date()
    date_sk = int(target_dt.strftime("%Y%m%d"))
    existing = db.query(DimDate).filter(DimDate.date_sk == date_sk).first()
    if not existing:
        week_start = target_dt - timedelta(days=target_dt.weekday())
        try:
            with db.begin_nested():
                db.add(
                    DimDate(
                        date_sk=date_sk,
                        full_date=target_dt,
                        week_start=week_start,
                        month_label=target_dt.strftime("%Y-%m"),
                    )
                )
                db.flush()
        except IntegrityError:
            pass
    return date_sk


def ensure_dim_model(db: Session, raw_model: Optional[str]) -> Tuple[str, str]:
    model_key, model_family, provider, display_name = normalize_model(raw_model)
    existing = db.query(DimModel).filter(DimModel.model_key == model_key).first()
    if existing:
        if (
            existing.model_family != model_family
            or existing.provider != provider
            or existing.display_name != display_name
        ):
            existing.model_family = model_family
            existing.provider = provider
            existing.display_name = display_name
            db.flush()
    else:
        try:
            with db.begin_nested():
                db.add(
                    DimModel(
                        model_key=model_key,
                        model_family=model_family,
                        provider=provider,
                        display_name=display_name,
                    )
                )
                db.flush()
        except IntegrityError:
            pass
    return model_key, model_family


def sync_user_dimension(
    db: Session,
    email: str,
    role: str = "normal",
    is_suspended: bool = False,
    is_account_deleted: bool = False,
    commit: bool = False,
):
    clean_email = (email or "").strip().lower()
    if not clean_email:
        return
    role_str = role.value if hasattr(role, "value") else str(role or "normal")
    rec = db.query(DimUser).filter(DimUser.email == clean_email).first()
    if rec:
        rec.role = role_str
        rec.is_suspended = bool(is_suspended)
        rec.is_account_deleted = bool(is_account_deleted)
        db.flush()
    else:
        try:
            with db.begin_nested():
                db.add(
                    DimUser(
                        email=clean_email,
                        role=role_str,
                        is_suspended=bool(is_suspended),
                        is_account_deleted=bool(is_account_deleted),
                    )
                )
                db.flush()
        except IntegrityError:
            rec = db.query(DimUser).filter(DimUser.email == clean_email).first()
            if rec:
                rec.role = role_str
                rec.is_suspended = bool(is_suspended)
                rec.is_account_deleted = bool(is_account_deleted)
                db.flush()
    if commit:
        db.commit()


def ensure_dim_chat(
    db: Session,
    chat_id: str,
    user_email: str,
    title: Optional[str] = None,
    is_deleted: bool = False,
    deleted_at: Optional[datetime] = None,
    deleted_by: Optional[str] = None,
):
    rec = db.query(DimChat).filter(DimChat.chat_id == chat_id).first()
    if rec:
        if title and not rec.title:
            rec.title = title
        if is_deleted:
            rec.is_deleted = True
            rec.deleted_at = deleted_at or rec.deleted_at or datetime.utcnow()
            rec.deleted_by = deleted_by or rec.deleted_by or user_email
        db.flush()
    else:
        try:
            with db.begin_nested():
                db.add(
                    DimChat(
                        chat_id=chat_id,
                        user_email=user_email,
                        title=title or "",
                        is_deleted=bool(is_deleted),
                        deleted_at=deleted_at,
                        deleted_by=deleted_by,
                    )
                )
                db.flush()
        except IntegrityError:
            rec = db.query(DimChat).filter(DimChat.chat_id == chat_id).first()
            if rec and is_deleted:
                rec.is_deleted = True
                rec.deleted_at = deleted_at or rec.deleted_at or datetime.utcnow()
                rec.deleted_by = deleted_by or rec.deleted_by or user_email
                db.flush()


def _get_or_create_bucket(
    db: Session, date_sk: int, model_key: str, model_family: str, pipeline_mode: str
) -> AggDailyModelKpi:
    bucket = (
        db.query(AggDailyModelKpi)
        .filter(
            AggDailyModelKpi.date_sk == date_sk,
            AggDailyModelKpi.model_key == model_key,
            AggDailyModelKpi.pipeline_mode == pipeline_mode,
        )
        .first()
    )
    if not bucket:
        try:
            with db.begin_nested():
                bucket = AggDailyModelKpi(
                    date_sk=date_sk,
                    model_key=model_key,
                    model_family=model_family,
                    pipeline_mode=pipeline_mode,
                    total_turns=0,
                    voted_turns=0,
                    locked_turns=0,
                    deleted_turns=0,
                    ci_wins=0,
                    baseline_wins=0,
                    ties=0,
                    sum_ci_latency_ms=0,
                    count_ci_latency=0,
                    sum_comp_latency_ms=0,
                    count_comp_latency=0,
                    sum_ci_tokens=0,
                    sum_comp_tokens=0,
                    sum_ci_input_tokens=0,
                    sum_ci_output_tokens=0,
                    sum_comp_input_tokens=0,
                    sum_comp_output_tokens=0,
                    sum_ci_cost_usd=0.0,
                    sum_comp_cost_usd=0.0,
                    count_ci_cost=0,
                    count_comp_cost=0,
                    sum_confidence=0.0,
                    count_confidence=0,
                    abstentions=0,
                )
                db.add(bucket)
                db.flush()
        except IntegrityError:
            bucket = (
                db.query(AggDailyModelKpi)
                .filter(
                    AggDailyModelKpi.date_sk == date_sk,
                    AggDailyModelKpi.model_key == model_key,
                    AggDailyModelKpi.pipeline_mode == pipeline_mode,
                )
                .first()
            )
    return bucket


def _apply_outcome_delta(bucket: AggDailyModelKpi, outcome: str, delta: int):
    if outcome == "ci_pipeline":
        bucket.ci_wins = max(0, bucket.ci_wins + delta)
    elif outcome == "competitor":
        bucket.baseline_wins = max(0, bucket.baseline_wins + delta)
    elif outcome == "tie":
        bucket.ties = max(0, bucket.ties + delta)


def extract_turn_scalars(resp_obj_or_dict: Any) -> Dict[str, Any]:
    """Extract lightweight analytical metrics from a QueryResponse dict or Pydantic model."""
    if hasattr(resp_obj_or_dict, "model_dump"):
        data = resp_obj_or_dict.model_dump()
    elif isinstance(resp_obj_or_dict, dict):
        data = resp_obj_or_dict
    else:
        return {}

    clusters = data.get("consensus_clusters") or []
    primary = clusters[0] if clusters else None
    uncertainty = (primary or {}).get("uncertainty") or {}

    conf = (
        primary.get("confidence_score")
        if primary and primary.get("confidence_score") is not None
        else uncertainty.get("confidence_score")
    )
    epistemic = uncertainty.get("epistemic_uncertainty")
    aleatoric = uncertainty.get("aleatoric_uncertainty")
    abstention = bool(
        uncertainty.get("abstention_flag")
        or (primary and primary.get("status") == "abstain")
    )

    claims_count = sum(len(c.get("claims") or []) for c in clusters)
    sources_total = sum(int(v or 0) for v in (data.get("sources_summary") or {}).values())
    routing = data.get("routing") or {}

    tb = data.get("token_breakdown") or {}
    ci_tot_obj = tb.get("ci_totals") or {}
    base_obj = tb.get("baseline") or {}
    base_cost_obj = base_obj.get("cost") or {}

    ci_models_used = []
    for st in (tb.get("ci_stages") or []):
        if st.get("source_type") == "deterministic" or not st.get("model_id"):
            continue
        mid = str(st["model_id"])
        if mid not in ci_models_used:
            ci_models_used.append(mid)

    return {
        "ci_latency_ms": int(data.get("ci_latency_ms") or 0),
        "competitor_latency_ms": int(data.get("competitor_latency_ms") or 0),
        "ci_token_usage": int(data.get("ci_token_usage") or 0),
        "competitor_token_usage": int(data.get("competitor_token_usage") or 0),
        "ci_input_tokens": int(ci_tot_obj.get("input_tokens") or 0),
        "ci_output_tokens": int(ci_tot_obj.get("output_tokens") or 0),
        "competitor_input_tokens": int(base_obj.get("input_tokens") or 0),
        "competitor_output_tokens": int(base_obj.get("output_tokens") or 0),
        "ci_cost_usd": (
            float(ci_tot_obj["total_cost_usd"])
            if ci_tot_obj.get("total_cost_usd") is not None
            else None
        ),
        "competitor_cost_usd": (
            float(base_cost_obj["total_cost_usd"])
            if base_cost_obj.get("total_cost_usd") is not None
            else None
        ),
        "ci_model_summary": ", ".join(ci_models_used) if ci_models_used else None,
        "confidence_score": float(conf) if conf is not None else None,
        "epistemic_uncertainty": float(epistemic) if epistemic is not None else None,
        "aleatoric_uncertainty": float(aleatoric) if aleatoric is not None else None,
        "abstention_triggered": abstention,
        "claims_count": int(claims_count),
        "sources_total": int(sources_total),
        "routing_domain": routing.get("domain") or "General",
        "routing_intent": routing.get("intent") or "general_rag",
    }


def sync_query_turn(
    db: Session,
    *,
    chat_id: str,
    message_id: str,
    user_email: str,
    query: str,
    competitor_model: str,
    pipeline_mode: str,
    scalars: Dict[str, Any],
    r2_payload_uri: Optional[str] = None,
    created_at: Optional[datetime] = None,
):
    """Upsert warehouse fact row + rollup bucket on POST /query completion."""
    ts = created_at or datetime.utcnow()
    date_sk = ensure_dim_date(db, ts)
    model_key, model_family = ensure_dim_model(db, competitor_model)
    sync_user_dimension(db, user_email)
    chat_rec = db.query(Chat).filter(Chat.id == chat_id).first()
    ensure_dim_chat(
        db,
        chat_id,
        user_email,
        title=chat_rec.title if chat_rec else query[:60],
        is_deleted=bool(chat_rec and chat_rec.is_deleted),
        deleted_at=chat_rec.deleted_at if chat_rec else None,
        deleted_by=chat_rec.deleted_by if chat_rec else None,
    )

    ci_ms = int(scalars.get("ci_latency_ms") or 0)
    comp_ms = int(scalars.get("competitor_latency_ms") or 0)
    ci_tok = int(scalars.get("ci_token_usage") or 0)
    comp_tok = int(scalars.get("competitor_token_usage") or 0)
    ci_in_tok = int(scalars.get("ci_input_tokens") or 0)
    ci_out_tok = int(scalars.get("ci_output_tokens") or 0)
    comp_in_tok = int(scalars.get("competitor_input_tokens") or 0)
    comp_out_tok = int(scalars.get("competitor_output_tokens") or 0)
    ci_cost = scalars.get("ci_cost_usd")
    comp_cost = scalars.get("competitor_cost_usd")
    ci_models = scalars.get("ci_model_summary")
    conf = scalars.get("confidence_score")
    abstention = bool(scalars.get("abstention_triggered"))

    existing = (
        db.query(FactChatTurn)
        .filter(FactChatTurn.chat_id == chat_id, FactChatTurn.message_id == message_id)
        .first()
    )
    if existing:
        existing.ci_latency_ms = ci_ms
        existing.competitor_latency_ms = comp_ms
        existing.latency_delta_ms = ci_ms - comp_ms
        existing.ci_token_usage = ci_tok
        existing.competitor_token_usage = comp_tok
        existing.ci_input_tokens = ci_in_tok
        existing.ci_output_tokens = ci_out_tok
        existing.competitor_input_tokens = comp_in_tok
        existing.competitor_output_tokens = comp_out_tok
        existing.ci_cost_usd = ci_cost
        existing.competitor_cost_usd = comp_cost
        existing.ci_model_summary = ci_models
        existing.confidence_score = conf
        existing.epistemic_uncertainty = scalars.get("epistemic_uncertainty")
        existing.aleatoric_uncertainty = scalars.get("aleatoric_uncertainty")
        existing.abstention_triggered = abstention
        existing.claims_count = int(scalars.get("claims_count") or 0)
        existing.sources_total = int(scalars.get("sources_total") or 0)
        existing.routing_domain = scalars.get("routing_domain") or "General"
        existing.routing_intent = scalars.get("routing_intent") or "general_rag"
        if r2_payload_uri:
            existing.r2_payload_uri = r2_payload_uri
        db.commit()
        return

    turn = FactChatTurn(
        chat_id=chat_id,
        message_id=message_id,
        date_sk=date_sk,
        user_email=user_email,
        model_key=model_key,
        model_family=model_family,
        competitor_model_raw=competitor_model or "OpenAI (GPT-4o-mini)",
        pipeline_mode=pipeline_mode or "real",
        query_preview=query or "",
        routing_domain=scalars.get("routing_domain") or "General",
        routing_intent=scalars.get("routing_intent") or "general_rag",
        preferred_outcome="unvoted",
        is_locked=False,
        is_deleted_by_user=bool(chat_rec and chat_rec.is_deleted),
        deleted_at=chat_rec.deleted_at if chat_rec else None,
        deleted_by=chat_rec.deleted_by if chat_rec else None,
        ci_latency_ms=ci_ms,
        competitor_latency_ms=comp_ms,
        latency_delta_ms=ci_ms - comp_ms,
        ci_token_usage=ci_tok,
        competitor_token_usage=comp_tok,
        ci_input_tokens=ci_in_tok,
        ci_output_tokens=ci_out_tok,
        competitor_input_tokens=comp_in_tok,
        competitor_output_tokens=comp_out_tok,
        ci_cost_usd=ci_cost,
        competitor_cost_usd=comp_cost,
        ci_model_summary=ci_models,
        confidence_score=conf,
        epistemic_uncertainty=scalars.get("epistemic_uncertainty"),
        aleatoric_uncertainty=scalars.get("aleatoric_uncertainty"),
        abstention_triggered=abstention,
        claims_count=int(scalars.get("claims_count") or 0),
        sources_total=int(scalars.get("sources_total") or 0),
        r2_payload_uri=r2_payload_uri,
        record_source="session_only",
        created_at=ts,
    )
    db.add(turn)

    bucket = _get_or_create_bucket(db, date_sk, model_key, model_family, pipeline_mode or "real")
    bucket.total_turns += 1
    if chat_rec and chat_rec.is_deleted:
        bucket.deleted_turns += 1
    if ci_ms > 0:
        bucket.sum_ci_latency_ms += ci_ms
        bucket.count_ci_latency += 1
    if comp_ms > 0:
        bucket.sum_comp_latency_ms += comp_ms
        bucket.count_comp_latency += 1
    bucket.sum_ci_tokens += ci_tok
    bucket.sum_comp_tokens += comp_tok
    bucket.sum_ci_input_tokens += ci_in_tok
    bucket.sum_ci_output_tokens += ci_out_tok
    bucket.sum_comp_input_tokens += comp_in_tok
    bucket.sum_comp_output_tokens += comp_out_tok
    if ci_cost is not None:
        bucket.sum_ci_cost_usd += float(ci_cost)
        bucket.count_ci_cost += 1
    if comp_cost is not None:
        bucket.sum_comp_cost_usd += float(comp_cost)
        bucket.count_comp_cost += 1
    if conf is not None:
        bucket.sum_confidence += float(conf)
        bucket.count_confidence += 1
    if abstention:
        bucket.abstentions += 1

    db.commit()


def sync_feedback_vote(
    db: Session,
    *,
    chat_id: str,
    message_id: str,
    feedback_id: str,
    user_email: str,
    query: str,
    preferred_model: Optional[str],
    competitor_model: Optional[str],
    competitor_latency_ms: int,
    ci_latency_ms: int,
    is_locked: bool,
    competitor_response: str = "",
    ci_response: str = "",
):
    """Idempotently sync a vote/lock change into fact_chat_turns & agg_daily_model_kpis."""
    new_outcome = normalize_outcome(preferred_model)
    new_locked = bool(is_locked)

    fact = (
        db.query(FactChatTurn)
        .filter(FactChatTurn.chat_id == chat_id, FactChatTurn.message_id == message_id)
        .first()
    )

    if not fact:
        # Handle legacy/testrig feedback submissions where POST /query did not precede feedback
        now = datetime.utcnow()
        date_sk = ensure_dim_date(db, now)
        raw_mod = competitor_model or "OpenAI (GPT-4o-mini)"
        model_key, model_family = ensure_dim_model(db, raw_mod)
        sync_user_dimension(db, user_email)
        chat_rec = db.query(Chat).filter(Chat.id == chat_id).first()
        ensure_dim_chat(
            db,
            chat_id,
            user_email,
            title=chat_rec.title if chat_rec else (query or "")[:60],
            is_deleted=bool(chat_rec and chat_rec.is_deleted),
            deleted_at=chat_rec.deleted_at if chat_rec else None,
            deleted_by=chat_rec.deleted_by if chat_rec else None,
        )
        ci_ms = int(ci_latency_ms or 0)
        comp_ms = int(competitor_latency_ms or 0)
        fact = FactChatTurn(
            chat_id=chat_id,
            message_id=message_id,
            feedback_id=feedback_id,
            date_sk=date_sk,
            user_email=user_email,
            model_key=model_key,
            model_family=model_family,
            competitor_model_raw=raw_mod,
            pipeline_mode="real",
            query_preview=query or "",
            preferred_outcome=new_outcome,
            is_locked=new_locked,
            is_deleted_by_user=bool(chat_rec and chat_rec.is_deleted),
            deleted_at=chat_rec.deleted_at if chat_rec else None,
            deleted_by=chat_rec.deleted_by if chat_rec else None,
            ci_latency_ms=ci_ms,
            competitor_latency_ms=comp_ms,
            latency_delta_ms=ci_ms - comp_ms,
            competitor_response_fallback=competitor_response or "",
            ci_response_fallback=ci_response or "",
            record_source="evaluated",
            created_at=now,
        )
        db.add(fact)

        bucket = _get_or_create_bucket(db, date_sk, model_key, model_family, "real")
        bucket.total_turns += 1
        if new_outcome != "unvoted":
            bucket.voted_turns += 1
            _apply_outcome_delta(bucket, new_outcome, 1)
        if new_locked:
            bucket.locked_turns += 1
        if chat_rec and chat_rec.is_deleted:
            bucket.deleted_turns += 1
        if ci_ms > 0:
            bucket.sum_ci_latency_ms += ci_ms
            bucket.count_ci_latency += 1
        if comp_ms > 0:
            bucket.sum_comp_latency_ms += comp_ms
            bucket.count_comp_latency += 1
        db.commit()
        return

    # Update existing turn & compute exact net delta for the rollup bucket
    bucket = _get_or_create_bucket(
        db, fact.date_sk, fact.model_key, fact.model_family, fact.pipeline_mode
    )

    prev_outcome = fact.preferred_outcome
    prev_locked = bool(fact.is_locked)

    if prev_outcome != new_outcome:
        if prev_outcome == "unvoted" and new_outcome != "unvoted":
            bucket.voted_turns += 1
        elif prev_outcome != "unvoted" and new_outcome == "unvoted":
            bucket.voted_turns = max(0, bucket.voted_turns - 1)
        _apply_outcome_delta(bucket, prev_outcome, -1)
        _apply_outcome_delta(bucket, new_outcome, 1)
        fact.preferred_outcome = new_outcome

    if not prev_locked and new_locked:
        bucket.locked_turns += 1
        fact.is_locked = True
    elif prev_locked and not new_locked:
        bucket.locked_turns = max(0, bucket.locked_turns - 1)
        fact.is_locked = False

    # Fill latency if OLTP post/query left 0 on older rows
    if fact.ci_latency_ms == 0 and ci_latency_ms:
        fact.ci_latency_ms = int(ci_latency_ms)
        bucket.sum_ci_latency_ms += fact.ci_latency_ms
        bucket.count_ci_latency += 1
    if fact.competitor_latency_ms == 0 and competitor_latency_ms:
        fact.competitor_latency_ms = int(competitor_latency_ms)
        bucket.sum_comp_latency_ms += fact.competitor_latency_ms
        bucket.count_comp_latency += 1
    fact.latency_delta_ms = fact.ci_latency_ms - fact.competitor_latency_ms

    fact.feedback_id = feedback_id
    fact.record_source = "evaluated"
    if competitor_response:
        fact.competitor_response_fallback = competitor_response
    if ci_response:
        fact.ci_response_fallback = ci_response

    db.commit()


def sync_chat_deleted(
    db: Session,
    *,
    chat_id: str,
    deleted_at: datetime,
    deleted_by: str,
    commit: bool = True,
):
    """Mark dim_chats and fact_chat_turns as deleted and adjust daily buckets without double counting."""
    dim_chat = db.query(DimChat).filter(DimChat.chat_id == chat_id).first()
    if dim_chat:
        dim_chat.is_deleted = True
        dim_chat.deleted_at = deleted_at
        dim_chat.deleted_by = deleted_by

    turns = (
        db.query(FactChatTurn)
        .filter(FactChatTurn.chat_id == chat_id, FactChatTurn.is_deleted_by_user == False)
        .all()
    )
    for t in turns:
        t.is_deleted_by_user = True
        t.deleted_at = deleted_at
        t.deleted_by = deleted_by
        bucket = _get_or_create_bucket(db, t.date_sk, t.model_key, t.model_family, t.pipeline_mode)
        bucket.deleted_turns += 1

    if commit:
        db.commit()
    else:
        db.flush()


def rebuild_warehouse(db: Session):
    """Idempotently and quickly rebuild warehouse fact & rollup tables using in-memory batch staging."""
    db.query(AggDailyModelKpi).delete()
    db.query(FactChatTurn).delete()
    db.flush()

    existing_users = {u.email: u for u in db.query(DimUser).all()}
    existing_models = {m.model_key: m for m in db.query(DimModel).all()}
    existing_dates = {d.date_sk: d for d in db.query(DimDate).all()}
    existing_chats = {c.chat_id: c for c in db.query(DimChat).all()}

    def stage_user(email: str, role: str = "normal", is_suspended: bool = False):
        em = (email or "").strip().lower()
        if not em:
            return
        if em in existing_users:
            u = existing_users[em]
            u.role = role
            u.is_suspended = is_suspended
            u.is_account_deleted = False
        else:
            rec = DimUser(
                email=em,
                role=role,
                is_suspended=is_suspended,
                is_account_deleted=False,
            )
            db.add(rec)
            existing_users[em] = rec

    def stage_model(raw_mod: Optional[str]) -> Tuple[str, str]:
        mkey, mfam, prov, dname = normalize_model(raw_mod)
        if mkey in existing_models:
            rec = existing_models[mkey]
            rec.model_family = mfam
            rec.provider = prov
            rec.display_name = dname
        else:
            rec = DimModel(
                model_key=mkey,
                model_family=mfam,
                provider=prov,
                display_name=dname,
            )
            db.add(rec)
            existing_models[mkey] = rec
        return mkey, mfam

    def stage_date(dt: Optional[datetime]) -> int:
        td = (dt or datetime.utcnow()).date()
        dsk = int(td.strftime("%Y%m%d"))
        if dsk not in existing_dates:
            rec = DimDate(
                date_sk=dsk,
                full_date=td,
                week_start=td - timedelta(days=td.weekday()),
                month_label=td.strftime("%Y-%m"),
            )
            db.add(rec)
            existing_dates[dsk] = rec
        return dsk

    def stage_chat(cid: str, u_email: str, title: Optional[str], is_del: bool, del_at: Optional[datetime], del_by: Optional[str]):
        if cid in existing_chats:
            rec = existing_chats[cid]
            if title and not rec.title:
                rec.title = title
            if is_del:
                rec.is_deleted = True
                rec.deleted_at = del_at or rec.deleted_at
                rec.deleted_by = del_by or rec.deleted_by or u_email
        else:
            rec = DimChat(
                chat_id=cid,
                user_email=u_email,
                title=title or "",
                is_deleted=is_del,
                deleted_at=del_at,
                deleted_by=del_by,
            )
            db.add(rec)
            existing_chats[cid] = rec

    for u in db.query(User).all():
        stage_user(
            u.email,
            role=u.role.value if hasattr(u.role, "value") else str(u.role or "normal"),
            is_suspended=bool(getattr(u, "is_suspended", 0)),
        )

    chats = db.query(Chat).all()
    chat_map = {c.id: c for c in chats}
    for c in chats:
        stage_user(c.user_email)
        stage_chat(c.id, c.user_email, c.title, bool(c.is_deleted), c.deleted_at, c.deleted_by)

    msgs = db.query(ChatMessage).order_by(ChatMessage.created_at.asc()).all()
    turns_by_key: Dict[Tuple[str, str], Dict[str, Any]] = {}
    for m in msgs:
        base_id = m.id[:-2] if (m.id.endswith("_u") or m.id.endswith("_a")) else m.id
        entry = turns_by_key.setdefault((m.chat_id, base_id), {"user": None, "assistant": None})
        if m.role == "user":
            entry["user"] = m
        elif m.role == "assistant":
            entry["assistant"] = m

    prefs = db.query(ModelPreference).order_by(ModelPreference.id.asc()).all()
    pref_by_key: Dict[Tuple[str, str], ModelPreference] = {
        (p.chat_id, p.message_id): p for p in prefs
    }

    all_keys = sorted(set(turns_by_key.keys()) | set(pref_by_key.keys()), key=lambda k: k[0] + k[1])
    bucket_cache: Dict[Tuple[int, str, str], AggDailyModelKpi] = {}
    facts_to_add = []

    for chat_id, message_id in all_keys:
        turn_msgs = turns_by_key.get((chat_id, message_id), {})
        u_msg = turn_msgs.get("user")
        a_msg = turn_msgs.get("assistant")
        pref = pref_by_key.get((chat_id, message_id))
        chat_rec = chat_map.get(chat_id)

        user_email = (
            (pref.user_email if pref else None)
            or (chat_rec.user_email if chat_rec else None)
            or "unknown"
        )
        raw_model = (
            (pref.competitor_model if pref and pref.competitor_model else None)
            or (a_msg.competitor_model if a_msg and a_msg.competitor_model else None)
            or "OpenAI (GPT-4o-mini)"
        )
        model_key, model_family = stage_model(raw_model)
        stage_user(user_email)

        created_dt = (
            (pref.created_at if pref and pref.created_at else None)
            or (a_msg.created_at if a_msg else None)
            or (u_msg.created_at if u_msg else None)
            or (chat_rec.created_at if chat_rec else None)
            or datetime.utcnow()
        )
        date_sk = stage_date(created_dt)
        is_del = bool((chat_rec and chat_rec.is_deleted) or (pref and pref.session_deleted))
        del_at = (chat_rec.deleted_at if chat_rec else None) or (pref.session_deleted_at if pref else None)
        del_by = (chat_rec.deleted_by if chat_rec and chat_rec.deleted_by else None) or (user_email if is_del else None)
        stage_chat(
            chat_id,
            user_email,
            chat_rec.title if chat_rec else ((pref.query if pref else "")[:60]),
            is_del,
            del_at,
            del_by,
        )

        outcome = normalize_outcome(pref.preferred_model if pref else None)
        is_locked = bool(pref.is_locked) if pref else False
        ci_ms = int(pref.ci_latency_ms or 0) if pref else 0
        comp_ms = int(pref.competitor_latency_ms or 0) if pref else 0
        query_text = (
            (pref.query if pref and pref.query else None)
            or (u_msg.preview_text if u_msg and u_msg.preview_text else None)
            or (chat_rec.title if chat_rec else "Untitled prompt")
        )

        facts_to_add.append(
            FactChatTurn(
                chat_id=chat_id,
                message_id=message_id,
                feedback_id=pref.feedback_id if pref else f"session_{chat_id}_{message_id}",
                date_sk=date_sk,
                user_email=user_email,
                model_key=model_key,
                model_family=model_family,
                competitor_model_raw=raw_model,
                pipeline_mode="real",
                query_preview=query_text,
                preferred_outcome=outcome,
                is_locked=is_locked,
                is_deleted_by_user=is_del,
                deleted_at=del_at,
                deleted_by=del_by,
                ci_latency_ms=ci_ms,
                competitor_latency_ms=comp_ms,
                latency_delta_ms=ci_ms - comp_ms,
                r2_payload_uri=a_msg.r2_url if a_msg else None,
                competitor_response_fallback=pref.competitor_response if pref else "",
                ci_response_fallback=(pref.ci_response if pref else None) or (a_msg.preview_text if a_msg else ""),
                record_source="evaluated" if pref else "session_only",
                created_at=created_dt,
            )
        )

        b_key = (date_sk, model_key, "real")
        bucket = bucket_cache.get(b_key)
        if not bucket:
            bucket = AggDailyModelKpi(
                date_sk=date_sk,
                model_key=model_key,
                model_family=model_family,
                pipeline_mode="real",
                total_turns=0,
                voted_turns=0,
                locked_turns=0,
                deleted_turns=0,
                ci_wins=0,
                baseline_wins=0,
                ties=0,
                sum_ci_latency_ms=0,
                count_ci_latency=0,
                sum_comp_latency_ms=0,
                count_comp_latency=0,
                sum_ci_tokens=0,
                sum_comp_tokens=0,
                sum_ci_input_tokens=0,
                sum_ci_output_tokens=0,
                sum_comp_input_tokens=0,
                sum_comp_output_tokens=0,
                sum_ci_cost_usd=0.0,
                sum_comp_cost_usd=0.0,
                count_ci_cost=0,
                count_comp_cost=0,
                sum_confidence=0.0,
                count_confidence=0,
                abstentions=0,
            )
            bucket_cache[b_key] = bucket

        bucket.total_turns += 1
        if outcome != "unvoted":
            bucket.voted_turns += 1
            _apply_outcome_delta(bucket, outcome, 1)
        if is_locked:
            bucket.locked_turns += 1
        if is_del:
            bucket.deleted_turns += 1
        if ci_ms > 0:
            bucket.sum_ci_latency_ms += ci_ms
            bucket.count_ci_latency += 1
        if comp_ms > 0:
            bucket.sum_comp_latency_ms += comp_ms
            bucket.count_comp_latency += 1

    db.add_all(facts_to_add)
    db.add_all(list(bucket_cache.values()))
    db.commit()


def backfill_warehouse_if_empty(db: Session):
    """Populate warehouse on first boot if facts table is empty while OLTP rows exist."""
    fact_count = db.query(func.count(FactChatTurn.turn_sk)).scalar() or 0
    if fact_count > 0:
        return
    has_oltp = (
        (db.query(func.count(ChatMessage.id)).scalar() or 0) > 0
        or (db.query(func.count(ModelPreference.id)).scalar() or 0) > 0
    )
    if has_oltp:
        try:
            rebuild_warehouse(db)
        except IntegrityError:
            db.rollback()


def query_chat_records_and_kpis(
    db: Session,
    *,
    search: Optional[str] = None,
    model_family: Optional[str] = None,
    preferred_outcome: Optional[str] = None,
    is_locked: Optional[str] = None,
    session_state: Optional[str] = None,
    page: int = 1,
    page_size: int = 25,
) -> Dict[str, Any]:
    """
    Fast SQL warehouse read:
    1) Reads O(models * days) pre-aggregated rollups for overall KPIs + per-model matrix.
    2) Pushes all dropdown filters + pagination directly to SQL over fact_chat_turns.
    """
    # 1. Read rollup buckets -> overall KPIs + per-model breakdown
    buckets = db.query(AggDailyModelKpi).all()
    overall = {
        "total_turns": 0,
        "voted_turns": 0,
        "locked_turns": 0,
        "deleted_turns": 0,
        "ci_wins": 0,
        "baseline_wins": 0,
        "ties": 0,
        "unvoted_turns": 0,
        "sum_ci_latency_ms": 0,
        "count_ci_latency": 0,
        "sum_comp_latency_ms": 0,
        "count_comp_latency": 0,
        "total_ci_tokens": 0,
        "total_comp_tokens": 0,
        "total_ci_input_tokens": 0,
        "total_ci_output_tokens": 0,
        "total_comp_input_tokens": 0,
        "total_comp_output_tokens": 0,
        "total_ci_cost_usd": 0.0,
        "total_comp_cost_usd": 0.0,
        "count_ci_cost": 0,
        "count_comp_cost": 0,
        "sum_confidence": 0.0,
        "count_confidence": 0,
        "abstentions": 0,
    }
    by_family: Dict[str, Dict[str, Any]] = {}

    for b in buckets:
        overall["total_turns"] += b.total_turns
        overall["voted_turns"] += b.voted_turns
        overall["locked_turns"] += b.locked_turns
        overall["deleted_turns"] += b.deleted_turns
        overall["ci_wins"] += b.ci_wins
        overall["baseline_wins"] += b.baseline_wins
        overall["ties"] += b.ties
        overall["sum_ci_latency_ms"] += int(b.sum_ci_latency_ms or 0)
        overall["count_ci_latency"] += int(b.count_ci_latency or 0)
        overall["sum_comp_latency_ms"] += int(b.sum_comp_latency_ms or 0)
        overall["count_comp_latency"] += int(b.count_comp_latency or 0)
        overall["total_ci_tokens"] += int(b.sum_ci_tokens or 0)
        overall["total_comp_tokens"] += int(b.sum_comp_tokens or 0)
        overall["total_ci_input_tokens"] += int(getattr(b, "sum_ci_input_tokens", 0) or 0)
        overall["total_ci_output_tokens"] += int(getattr(b, "sum_ci_output_tokens", 0) or 0)
        overall["total_comp_input_tokens"] += int(getattr(b, "sum_comp_input_tokens", 0) or 0)
        overall["total_comp_output_tokens"] += int(getattr(b, "sum_comp_output_tokens", 0) or 0)
        overall["total_ci_cost_usd"] += float(getattr(b, "sum_ci_cost_usd", 0.0) or 0.0)
        overall["total_comp_cost_usd"] += float(getattr(b, "sum_comp_cost_usd", 0.0) or 0.0)
        overall["count_ci_cost"] += int(getattr(b, "count_ci_cost", 0) or 0)
        overall["count_comp_cost"] += int(getattr(b, "count_comp_cost", 0) or 0)
        overall["sum_confidence"] += float(b.sum_confidence or 0.0)
        overall["count_confidence"] += int(b.count_confidence or 0)
        overall["abstentions"] += int(b.abstentions or 0)

        fam = by_family.setdefault(
            b.model_family,
            {
                "model_family": b.model_family,
                "total_turns": 0,
                "voted_turns": 0,
                "ci_wins": 0,
                "baseline_wins": 0,
                "ties": 0,
                "sum_ci_latency_ms": 0,
                "count_ci_latency": 0,
                "sum_comp_latency_ms": 0,
                "count_comp_latency": 0,
                "total_ci_tokens": 0,
                "total_comp_tokens": 0,
                "total_ci_cost_usd": 0.0,
                "total_comp_cost_usd": 0.0,
            },
        )
        fam["total_turns"] += b.total_turns
        fam["voted_turns"] += b.voted_turns
        fam["ci_wins"] += b.ci_wins
        fam["baseline_wins"] += b.baseline_wins
        fam["ties"] += b.ties
        fam["sum_ci_latency_ms"] += int(b.sum_ci_latency_ms or 0)
        fam["count_ci_latency"] += int(b.count_ci_latency or 0)
        fam["sum_comp_latency_ms"] += int(b.sum_comp_latency_ms or 0)
        fam["count_comp_latency"] += int(b.count_comp_latency or 0)
        fam["total_ci_tokens"] += int(b.sum_ci_tokens or 0)
        fam["total_comp_tokens"] += int(b.sum_comp_tokens or 0)
        fam["total_ci_cost_usd"] += float(getattr(b, "sum_ci_cost_usd", 0.0) or 0.0)
        fam["total_comp_cost_usd"] += float(getattr(b, "sum_comp_cost_usd", 0.0) or 0.0)

    overall["unvoted_turns"] = max(0, overall["total_turns"] - overall["voted_turns"])
    overall["active_turns"] = max(0, overall["total_turns"] - overall["deleted_turns"])
    overall["ci_win_rate_pct"] = (
        round((overall["ci_wins"] / overall["voted_turns"]) * 100, 1)
        if overall["voted_turns"] > 0
        else 0.0
    )
    overall["avg_ci_latency_ms"] = (
        round(overall["sum_ci_latency_ms"] / overall["count_ci_latency"])
        if overall["count_ci_latency"] > 0
        else 0
    )
    overall["avg_comp_latency_ms"] = (
        round(overall["sum_comp_latency_ms"] / overall["count_comp_latency"])
        if overall["count_comp_latency"] > 0
        else 0
    )
    overall["total_ci_cost_usd"] = round(overall["total_ci_cost_usd"], 6)
    overall["total_comp_cost_usd"] = round(overall["total_comp_cost_usd"], 6)
    overall["avg_confidence_pct"] = (
        round((overall["sum_confidence"] / overall["count_confidence"]) * 100, 1)
        if overall["count_confidence"] > 0
        else None
    )

    model_breakdown = []
    for fam_key, fm in sorted(by_family.items()):
        v = fm["voted_turns"]
        model_breakdown.append({
            "model_family": fam_key,
            "total_turns": fm["total_turns"],
            "voted_turns": v,
            "ci_wins": fm["ci_wins"],
            "baseline_wins": fm["baseline_wins"],
            "ties": fm["ties"],
            "ci_win_rate_pct": round((fm["ci_wins"] / v) * 100, 1) if v > 0 else 0.0,
            "avg_ci_latency_ms": (
                round(fm["sum_ci_latency_ms"] / fm["count_ci_latency"])
                if fm["count_ci_latency"] > 0
                else 0
            ),
            "avg_comp_latency_ms": (
                round(fm["sum_comp_latency_ms"] / fm["count_comp_latency"])
                if fm["count_comp_latency"] > 0
                else 0
            ),
            "total_ci_tokens": fm["total_ci_tokens"],
            "total_comp_tokens": fm["total_comp_tokens"],
            "total_ci_cost_usd": round(fm["total_ci_cost_usd"], 6),
            "total_comp_cost_usd": round(fm["total_comp_cost_usd"], 6),
        })

    # 2. SQL filtered query on fact_chat_turns
    q = db.query(FactChatTurn)
    if search and search.strip():
        needle = f"%{search.strip().lower()}%"
        q = q.filter(
            or_(
                func.lower(FactChatTurn.query_preview).like(needle),
                func.lower(FactChatTurn.user_email).like(needle),
                func.lower(FactChatTurn.chat_id).like(needle),
                func.lower(FactChatTurn.message_id).like(needle),
            )
        )
    if model_family:
        q = q.filter(FactChatTurn.model_family == model_family)
    if preferred_outcome:
        if preferred_outcome == "ci":
            q = q.filter(FactChatTurn.preferred_outcome == "ci_pipeline")
        elif preferred_outcome == "base":
            q = q.filter(FactChatTurn.preferred_outcome == "competitor")
        elif preferred_outcome == "none":
            q = q.filter(FactChatTurn.preferred_outcome == "unvoted")
        else:
            q = q.filter(FactChatTurn.preferred_outcome == preferred_outcome)
    if is_locked == "1":
        q = q.filter(FactChatTurn.is_locked == True)
    elif is_locked == "0":
        q = q.filter(FactChatTurn.is_locked == False)
    if session_state == "deleted":
        q = q.filter(FactChatTurn.is_deleted_by_user == True)
    elif session_state == "active":
        q = q.filter(FactChatTurn.is_deleted_by_user == False)

    filtered_total = q.count()
    safe_size = max(1, min(100, int(page_size or 25)))
    safe_page = max(1, int(page or 1))
    rows = (
        q.order_by(desc(FactChatTurn.created_at), desc(FactChatTurn.turn_sk))
        .offset((safe_page - 1) * safe_size)
        .limit(safe_size)
        .all()
    )

    # Precompute turn index & total turns per session only for chats visible on this page
    visible_chat_ids = {r.chat_id for r in rows}
    session_turn_positions: Dict[Tuple[str, str], Tuple[int, int]] = {}
    if visible_chat_ids:
        chat_turns = (
            db.query(FactChatTurn.chat_id, FactChatTurn.message_id)
            .filter(FactChatTurn.chat_id.in_(visible_chat_ids))
            .order_by(FactChatTurn.created_at.asc(), FactChatTurn.turn_sk.asc())
            .all()
        )
        grouped: Dict[str, list] = {}
        for cid, mid in chat_turns:
            grouped.setdefault(cid, []).append(mid)
        for cid, mids in grouped.items():
            total_in_chat = len(mids)
            for idx, mid in enumerate(mids, 1):
                session_turn_positions[(cid, mid)] = (idx, total_in_chat)

    records = []
    for r in rows:
        t_pos, t_total = session_turn_positions.get((r.chat_id, r.message_id), (1, 1))
        records.append({
            "turn_sk": r.turn_sk,
            "feedback_id": r.feedback_id,
            "chat_id": r.chat_id,
            "message_id": r.message_id,
            "user_email": r.user_email,
            "query": r.query_preview,
            "preferred_model": None if r.preferred_outcome == "unvoted" else r.preferred_outcome,
            "competitor_model": r.competitor_model_raw,
            "model_family": r.model_family,
            "model_key": r.model_key,
            "ci_latency_ms": r.ci_latency_ms,
            "competitor_latency_ms": r.competitor_latency_ms,
            "latency_delta_ms": r.latency_delta_ms,
            "ci_token_usage": r.ci_token_usage,
            "competitor_token_usage": r.competitor_token_usage,
            "ci_input_tokens": int(getattr(r, "ci_input_tokens", 0) or 0),
            "ci_output_tokens": int(getattr(r, "ci_output_tokens", 0) or 0),
            "competitor_input_tokens": int(getattr(r, "competitor_input_tokens", 0) or 0),
            "competitor_output_tokens": int(getattr(r, "competitor_output_tokens", 0) or 0),
            "ci_cost_usd": getattr(r, "ci_cost_usd", None),
            "competitor_cost_usd": getattr(r, "competitor_cost_usd", None),
            "ci_model_summary": getattr(r, "ci_model_summary", None),
            "confidence_score": r.confidence_score,
            "epistemic_uncertainty": r.epistemic_uncertainty,
            "aleatoric_uncertainty": r.aleatoric_uncertainty,
            "abstention_triggered": bool(r.abstention_triggered),
            "claims_count": r.claims_count,
            "sources_total": r.sources_total,
            "routing_domain": r.routing_domain,
            "routing_intent": r.routing_intent,
            "is_locked": bool(r.is_locked),
            "chat_is_deleted": bool(r.is_deleted_by_user),
            "deleted_at": r.deleted_at.isoformat() if r.deleted_at else None,
            "deleted_by": r.deleted_by,
            "has_payload": bool(r.r2_payload_uri),
            "record_source": r.record_source,
            "competitor_response": r.competitor_response_fallback or "",
            "ci_response": r.ci_response_fallback or "",
            "turn_index": t_pos,
            "session_turn_count": t_total,
            "time_str": r.created_at.strftime("%Y-%m-%d %H:%M UTC") if r.created_at else "",
            "timestamp": int(r.created_at.timestamp()) if r.created_at else 0,
        })

    return {
        "kpis": {
            **overall,
            "by_model": model_breakdown,
        },
        "records": records,
        "pagination": {
            "page": safe_page,
            "page_size": safe_size,
            "total": filtered_total,
            "total_pages": max(1, (filtered_total + safe_size - 1) // safe_size),
        },
    }
