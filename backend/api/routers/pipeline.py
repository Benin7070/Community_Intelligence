import asyncio
from contextvars import ContextVar
import uuid
import time
from typing import List, Dict, Any, Optional
from fastapi import APIRouter, HTTPException, Depends, status
from sqlalchemy.orm import Session

from database import get_db
from models.preference import ModelPreference
from schemas.pipeline import (
    QueryRequest,
    QueryResponse,
    FeedbackRequest,
    FeedbackResponse
)
from pipeline.orchestrator import PipelineOrchestrator
from llm.synthesis import SynthesisEngine
from api.websocket import manager
from api.deps import get_current_user, get_current_admin
from models.user import User, SiteSettings
from models.chat import Chat, ChatMessage
from datetime import datetime
from storage.r2 import upload_text_to_r2, get_presigned_url
from services.warehouse import (
    extract_turn_scalars,
    sync_query_turn,
    sync_feedback_vote,
    query_chat_records_and_kpis,
    rebuild_warehouse,
)
import json

router = APIRouter()
orchestrator = PipelineOrchestrator()
synthesis_engine = SynthesisEngine()
_ws_user_email: ContextVar[Optional[str]] = ContextVar("ws_user_email", default=None)


async def _emit_ws(event_data: dict, user_email: Optional[str] = None):
    target_email = user_email or _ws_user_email.get()
    if target_email:
        await manager.send_to_user(target_email, event_data)


async def process_pipeline_event(event_data: dict):
    await _emit_ws(event_data)

# Hook the orchestrator to the websocket manager
orchestrator.set_event_callback(process_pipeline_event)

@router.post("/query", response_model=QueryResponse)
async def run_query(
    request: QueryRequest, 
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    ws_ctx = _ws_user_email.set(current_user.email)
    try:
        settings = db.query(SiteSettings).first()
        if settings and settings.maintenance_mode:
            role_val = current_user.role.value if hasattr(current_user.role, 'value') else current_user.role
            is_bypassed = getattr(current_user, 'bypass_maintenance', 0) == 1
            if role_val != "admin" and not is_bypassed:
                raise HTTPException(status_code=503, detail=settings.maintenance_message)

        chat_id = request.chat_id or f"chat_{uuid.uuid4().hex[:8]}"
        message_id = request.message_id or f"msg_{uuid.uuid4().hex[:8]}"
        competitor_provider = getattr(settings, "competitor_provider", None) if settings else None
        competitor_model = (
            request.competitor_model
            or (settings.competitor_model if settings and settings.competitor_model else None)
            or "gpt-4o-mini"
        )

        # 0. Ensure Chat belongs to caller (if existing) and save User Message
        chat = db.query(Chat).filter(Chat.id == chat_id).first()
        if chat:
            if (chat.user_email or "").lower() != current_user.email.lower():
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You do not have permission to write to this chat session.",
                )
            if chat.is_deleted:
                raise HTTPException(status_code=400, detail="This chat session was deleted by the user.")
        else:
            chat = Chat(id=chat_id, user_email=current_user.email, title=request.query[:50] + "...")
            db.add(chat)

        existing_msg = (
            db.query(ChatMessage)
            .filter(ChatMessage.id.in_([f"{message_id}_u", f"{message_id}_a"]))
            .first()
        )
        if existing_msg:
            msg_chat = db.query(Chat).filter(Chat.id == existing_msg.chat_id).first()
            if msg_chat and (msg_chat.user_email or "").lower() != current_user.email.lower():
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You do not have permission to use this message identifier.",
                )
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Message ID already exists.",
            )
        
        user_msg = ChatMessage(
            id=message_id + "_u", 
            chat_id=chat_id, 
            role="user", 
            preview_text=request.query
        )
        db.add(user_msg)
        db.commit()

        pipeline_mode = settings.pipeline_mode if settings else "real"
        router_tokens = 0
        router_token_details = None
        router_confidence = None

        # --- DYNAMIC ROUTING FROM TEST RIG DEPLOYMENT ---
        # Always run Query Router BEFORE launching pipelines so non-CI queries execute Standard LLM only once.
        if pipeline_mode == "real":
            import os
            import json
            RULES_FILE = os.path.join(os.path.dirname(__file__), "..", "..", "config", "pipeline_rules.json")
            if os.path.exists(RULES_FILE):
                try:
                    with open(RULES_FILE, "r") as f:
                        rules_data = json.load(f)
                        rule = rules_data.get("routingRule")
                        if rule and rule.get("key") == "destination":
                            from testrig.classifier_node import execute_classifier_node
                            await _emit_ws({"module": "0.0 Query Router", "status": "started", "details": {"task": "Classifying query intent"}}, current_user.email)
                            classification = await execute_classifier_node(request.query)
                            router_tokens = int(classification.get("token_usage", 0) or 0)
                            router_token_details = classification.get("token_details")
                            router_confidence = classification.get("confidence")
                            dest = classification.get("destination")

                            # Follow the visual rule set in Test Rig
                            if dest != rule.get("value"):
                                pipeline_mode = "standard"
                                await _emit_ws({"module": "0.0 Query Router", "status": "completed", "details": {"note": f"Routed to Standard LLM (Intent: {dest})", "confidence": router_confidence, "token_usage": router_tokens, "token_details": router_token_details}}, current_user.email)
                            else:
                                await _emit_ws({"module": "0.0 Query Router", "status": "completed", "details": {"note": f"Routed to CI Pipeline (Intent: {dest})", "confidence": router_confidence, "token_usage": router_tokens, "token_details": router_token_details}}, current_user.email)
                except Exception as e:
                    print(f"Routing rule error: {e}")
                    pass
        
        ci_start = time.time()
        
        if pipeline_mode == "real":
            # --- REAL COMMUNITY INTELLIGENCE PIPELINE (PARALLEL CI + BASELINE) ---
            from llm.provider import LLMProvider
            from services.pricing import build_token_breakdown, make_token_stage_entry
            from testrig.acquisition_node import execute_acquisition_node
            from testrig.claim_node import execute_claim_modeling_node
            from testrig.synthesis_node import execute_synthesis_node
            from testrig.reliability_node import execute_reliability_node
            from testrig.uncertainty_node import execute_uncertainty_node
            from testrig.beautifier_node import execute_beautifier_node

            provider = LLMProvider()

            async def _run_ci_stages():
                ci_t0 = time.perf_counter()

                # M1: Acquisition
                await _emit_ws({"module": "1.0 Data Acquisition", "status": "started", "details": {"query": request.query}}, current_user.email)
                m1_res = await execute_acquisition_node(request.query, ["Stack Overflow", "GitHub"])
                await _emit_ws({"module": "1.0 Data Acquisition", "status": "completed", "details": {"note": "Fetched live data"}}, current_user.email)

                # M2: Claim Extraction
                await _emit_ws({"module": "2.0 Claim Extraction", "status": "started", "details": {"task": "Extracting technical claims"}}, current_user.email)
                m2_res = await execute_claim_modeling_node(m1_res)
                await _emit_ws({"module": "2.0 Claim Extraction", "status": "completed", "details": {"claims": len(m2_res.get("claims", []))}}, current_user.email)

                # M3: Synthesis & Clustering
                await _emit_ws({"module": "3.0 Synthesis & Clustering", "status": "started", "details": {"task": "Clustering semantic claims"}}, current_user.email)
                m3_res = await execute_synthesis_node(m2_res)
                await _emit_ws({"module": "3.0 Synthesis & Clustering", "status": "completed", "details": {"clusters": len(m3_res.get("clusters", []))}}, current_user.email)

                # M4: Reliability (Math Engine)
                await _emit_ws({"module": "4.0 Reliability & Math Engine", "status": "started", "details": {"task": "Calculating S_cred"}}, current_user.email)
                m4_res = await execute_reliability_node(m3_res, m1_res)
                await _emit_ws({"module": "4.0 Reliability & Math Engine", "status": "completed", "details": {"confidence": m4_res.get("_meta", {}).get("top_confidence_percent", 0)}}, current_user.email)

                # M5: Uncertainty (Abstain Guard)
                await _emit_ws({"module": "5.0 Uncertainty & Abstain Guard", "status": "started", "details": {"task": "Checking confidence threshold"}}, current_user.email)
                m5_res = await execute_uncertainty_node(m4_res)
                await _emit_ws({"module": "5.0 Uncertainty & Abstain Guard", "status": "completed", "details": {"action": m5_res.get("guard_action")}}, current_user.email)

                # M6: Beautifier (Final Answer)
                await _emit_ws({"module": "6.0 Beautifier & Generation", "status": "started", "details": {"task": "Writing NLP response"}}, current_user.email)
                m6_res = await execute_beautifier_node(m5_res, m1_res, request.query)
                await _emit_ws({"module": "6.0 Beautifier & Generation", "status": "completed", "details": {"headline": m6_res.get("headline_answer", "")[:80] + "..."}}, current_user.email)

                ci_ms = round((time.perf_counter() - ci_t0) * 1000)
                return m1_res, m2_res, m3_res, m4_res, m5_res, m6_res, ci_ms

            async def _run_competitor_baseline():
                comp_t0 = time.perf_counter()
                details = {
                    "provider": competitor_provider or "openai",
                    "model_id": competitor_model,
                    "call_count": 0,
                    "usage_available": False,
                    "input_tokens": 0,
                    "cached_tokens": 0,
                    "output_tokens": 0,
                    "reasoning_tokens": 0,
                    "total_tokens": 0,
                }
                try:
                    today_str = datetime.utcnow().strftime("%Y-%m-%d")
                    competitor_system = (
                        f"You are a helpful AI conversational assistant. Today's date is {today_str}. "
                        f"Use live web search when helpful and reference authoritative sources clearly."
                    )
                    competitor_prompt = f"Please provide a comprehensive technical answer to this query: {request.query}"
                    details = await provider.generate_completion_with_details(
                        competitor_prompt,
                        system_prompt=competitor_system,
                        model_preference=competitor_model,
                        provider_preference=competitor_provider,
                        web_search=True,
                    )
                    resp_text = details.get("text")
                    tok_count = int(details.get("total_tokens") or 0)
                    web_enabled = bool(details.get("web_search_enabled"))
                    cits = list(details.get("citations") or [])
                    s_queries = list(details.get("search_queries") or [])
                except Exception as e:
                    resp_text = f"Competitor Baseline failed: {str(e)}"
                    tok_count = 0
                    web_enabled = False
                    cits = []
                    s_queries = []
                comp_ms = round((time.perf_counter() - comp_t0) * 1000)
                return details, resp_text, tok_count, web_enabled, cits, s_queries, comp_ms

            (
                (m1_data, m2_data, m3_data, m4_data, m5_data, m6_data, ci_only_latency_ms),
                (comp_details, chatgpt_response, competitor_tokens, baseline_web_search, baseline_citations, baseline_search_queries, competitor_latency_ms),
            ) = await asyncio.gather(_run_ci_stages(), _run_competitor_baseline())

            headline_answer = m6_data.get("headline_answer", "")
            detailed_synthesis = m6_data.get("detailed_synthesis", "")
            confidence_explanation = m6_data.get("confidence_explanation", "")
            ci_token_usage = (
                router_tokens
                + int(m1_data.get("_meta", {}).get("token_usage", 0) or 0)
                + int(m2_data.get("_meta", {}).get("token_usage", 0) or 0)
                + int(m3_data.get("_meta", {}).get("token_usage", 0) or 0)
                + int(m6_data.get("ci_token_usage", 0) or 0)
            )

            ci_stage_entries = []
            if router_token_details is not None:
                r_type = "llm" if (router_token_details.get("call_count") or 0) > 0 else "deterministic"
                ci_stage_entries.append(
                    make_token_stage_entry(
                        "0.0",
                        "0.0 Query Router",
                        source_type=r_type,
                        token_details=router_token_details,
                        db=db,
                    )
                )
            ci_stage_entries.extend([
                make_token_stage_entry(
                    "1.0",
                    "1.0 Data Acquisition",
                    source_type="llm",
                    token_details=(m1_data.get("_meta") or {}).get("token_details"),
                    db=db,
                ),
                make_token_stage_entry(
                    "2.0",
                    "2.0 Claim Extraction",
                    source_type="llm",
                    token_details=(m2_data.get("_meta") or {}).get("token_details"),
                    db=db,
                ),
                make_token_stage_entry(
                    "3.0",
                    "3.0 Synthesis & Clustering",
                    source_type="llm",
                    token_details=(m3_data.get("_meta") or {}).get("token_details"),
                    db=db,
                ),
                make_token_stage_entry(
                    "4.0",
                    "4.0 Reliability & Math",
                    source_type="deterministic",
                    token_details={"provider": "local", "model_id": "ieee-scred-sigmoid"},
                    db=db,
                ),
                make_token_stage_entry(
                    "5.0",
                    "5.0 Uncertainty Guardrail",
                    source_type="deterministic",
                    token_details={"provider": "local", "model_id": "bayesian-abstain-guard"},
                    db=db,
                ),
                make_token_stage_entry(
                    "6.0",
                    "6.0 Beautifier & Generation",
                    source_type="llm",
                    token_details=m6_data.get("token_details"),
                    db=db,
                ),
            ])
            base_stage_entry = make_token_stage_entry(
                "baseline",
                "Competitor Baseline",
                source_type="llm" if comp_details.get("call_count") else "fallback",
                token_details=comp_details,
                fallback_provider=competitor_provider or "openai",
                fallback_model_id=competitor_model,
                db=db,
            )
            real_token_breakdown = build_token_breakdown(
                baseline_entry=base_stage_entry,
                ci_stages=ci_stage_entries,
            )
            ci_token_usage = real_token_breakdown["ci_totals"]["total_tokens"]
            competitor_tokens = real_token_breakdown["baseline"]["total_tokens"]

            from pipeline.real_response_builder import build_real_mode_structured_payload
            real_structured = build_real_mode_structured_payload(
                query=request.query,
                m1_data=m1_data,
                m2_data=m2_data,
                m3_data=m3_data,
                m4_data=m4_data,
                m5_data=m5_data,
            )

            real_sources_count = sum(real_structured["sources_summary"].values())
            real_claims_count = sum(len(c.claims) for c in real_structured["consensus_clusters"])
            real_conf_pct = (m5_data or {}).get("bayesian_confidence")
            real_conf_score = (float(real_conf_pct) / 100.0) if real_conf_pct is not None else None
            real_abstain = (m5_data or {}).get("guard_action") == "HALT_PIPELINE"
                
        elif pipeline_mode == "mock":
            # --- MOCK COMMUNITY INTELLIGENCE PIPELINE ---
            orch_t0 = time.perf_counter()
            pipeline_result = await orchestrator.run(request.query)
            orch_latency_ms = round((time.perf_counter() - orch_t0) * 1000)

            await _emit_ws({
                "module": "5.0 LLM Synthesis & Response",
                "status": "started",
                "details": {
                    "task": "Generating Evidence-Grounded Synthesis",
                    "clusters": len(pipeline_result["clusters"])
                }
            }, current_user.email)
            
            final_response = await synthesis_engine.synthesize(
                query=request.query,
                routing=pipeline_result["routing"],
                clusters=pipeline_result["clusters"],
                provenance_graph=pipeline_result["provenance_graph"],
                conflict_summary=pipeline_result["conflict_summary"],
                sources_summary=pipeline_result["sources_summary"],
                competitor_model=competitor_model,
                chat_id=chat_id,
                message_id=message_id
            )
            final_response.ci_latency_ms = orch_latency_ms + int(final_response.ci_latency_ms or 0)
            headline_answer = final_response.headline_answer
            detailed_synthesis = final_response.detailed_synthesis
            confidence_explanation = final_response.confidence_explanation
            
            await _emit_ws({
                "module": "5.0 LLM Synthesis & Response",
                "status": "completed",
                "details": {
                    "headline": headline_answer[:80] + "...",
                    "confidence": confidence_explanation
                }
            }, current_user.email)
            
        else:
            # --- STANDARD LLM PIPELINE (SINGLE RUN) ---
            from llm.provider import LLMProvider
            from schemas.pipeline import QueryRoutingInfo
            from services.pricing import build_token_breakdown, make_token_stage_entry
            provider = LLMProvider()
            await _emit_ws({"module": "Standard LLM Generation", "status": "started", "details": {"task": "Generating generic response"}}, current_user.email)

            std_t0 = time.perf_counter()
            today_str = datetime.utcnow().strftime("%Y-%m-%d")
            std_system = (
                f"You are a helpful AI assistant. Today's date is {today_str}. "
                f"Use live web search when helpful and cite authoritative sources clearly."
            )
            prompt = f"Please answer the following query: {request.query}"
            std_details = await provider.generate_completion_with_details(
                prompt,
                system_prompt=std_system,
                model_preference=competitor_model,
                provider_preference=competitor_provider,
                web_search=True,
            )
            std_latency_ms = round((time.perf_counter() - std_t0) * 1000)
            competitor_latency_ms = std_latency_ms
            raw_response = std_details.get("text")
            std_tokens = int(std_details.get("total_tokens") or 0)
            baseline_web_search = bool(std_details.get("web_search_enabled"))
            baseline_citations = list(std_details.get("citations") or [])
            baseline_search_queries = list(std_details.get("search_queries") or [])

            real_structured = {
                "routing": QueryRoutingInfo(
                    intent="standard_llm",
                    domain="General",
                    is_ci_pipeline=False,
                    confidence=float(router_confidence) if router_confidence is not None else 1.0,
                    rationale="Query Router routed to Standard LLM (single generation run).",
                )
            }

            headline_answer = "Generated via Standard LLM."
            detailed_synthesis = raw_response or "No LLM provider configured."
            chatgpt_response = raw_response
            confidence_explanation = "Confidence: Unknown (Standard LLMs do not calibrate confidence)."

            std_ci_stages = []
            if router_token_details is not None:
                r_type = "llm" if (router_token_details.get("call_count") or 0) > 0 else "deterministic"
                std_ci_stages.append(
                    make_token_stage_entry(
                        "0.0",
                        "0.0 Query Router",
                        source_type=r_type,
                        token_details=router_token_details,
                        db=db,
                    )
                )
            std_ci_stages.append(
                make_token_stage_entry(
                    "standard",
                    "Standard LLM Answer",
                    source_type="llm" if std_details.get("call_count") else "fallback",
                    token_details=std_details,
                    fallback_provider=competitor_provider or "openai",
                    fallback_model_id=competitor_model,
                    db=db,
                )
            )
            std_base_entry = make_token_stage_entry(
                "baseline",
                "Competitor Baseline",
                source_type="llm" if std_details.get("call_count") else "fallback",
                token_details=std_details,
                fallback_provider=competitor_provider or "openai",
                fallback_model_id=competitor_model,
                db=db,
            )
            real_token_breakdown = build_token_breakdown(
                baseline_entry=std_base_entry,
                ci_stages=std_ci_stages,
            )
            ci_token_usage = real_token_breakdown["ci_totals"]["total_tokens"]
            competitor_tokens = real_token_breakdown["baseline"]["total_tokens"]

            await _emit_ws({"module": "Standard LLM Generation", "status": "completed", "details": {"headline": "Standard LLM Response ready.", "token_usage": std_tokens, "token_details": std_details}}, current_user.email)

        if pipeline_mode == "real":
            ci_latency_ms = ci_only_latency_ms
        elif pipeline_mode == "mock":
            ci_latency_ms = int(final_response.ci_latency_ms or 0)
        else:
            ci_latency_ms = std_latency_ms

        if pipeline_mode == "mock":
            # final_response is already a QueryResponse from synthesis_engine
            final_response.ci_latency_ms = ci_latency_ms
            final_response.chat_id = chat_id
            final_response.message_id = message_id
            final_response.competitor_model = competitor_model
        else:
            from schemas.pipeline import (
                ConflictInference,
                ProvenanceGraph,
                QueryResponse,
                QueryRoutingInfo,
            )
            structured = real_structured if 'real_structured' in locals() else {}
            final_response = QueryResponse(
                query=request.query,
                headline_answer=headline_answer,
                detailed_synthesis=detailed_synthesis,
                chatgpt_response=chatgpt_response if 'chatgpt_response' in locals() else None,
                confidence_explanation=confidence_explanation,
                ci_latency_ms=ci_latency_ms,
                competitor_latency_ms=competitor_latency_ms if 'competitor_latency_ms' in locals() else 0,
                ci_token_usage=ci_token_usage if 'ci_token_usage' in locals() else 0,
                competitor_token_usage=competitor_tokens if 'competitor_tokens' in locals() else 0,
                token_breakdown=real_token_breakdown if 'real_token_breakdown' in locals() else None,
                baseline_web_search=baseline_web_search if 'baseline_web_search' in locals() else False,
                baseline_citations=baseline_citations if 'baseline_citations' in locals() else [],
                baseline_search_queries=baseline_search_queries if 'baseline_search_queries' in locals() else [],
                competitor_model=competitor_model,
                chat_id=chat_id,
                message_id=message_id,
                routing=structured.get("routing") or QueryRoutingInfo(
                    intent="general_rag",
                    domain="General"
                ),
                consensus_clusters=structured.get("consensus_clusters") or [],
                provenance_graph=structured.get("provenance_graph") or ProvenanceGraph(),
                conflict_summary=structured.get("conflict_summary") or ConflictInference(),
                sources_summary=structured.get("sources_summary") or {},
                caveats=structured.get("caveats") or [],
            )
        
        # Step 3: Complete execution
        await _emit_ws({
            "module": "System",
            "status": "completed",
            "details": {
                "message": f"Pipeline Completed (Mode: {pipeline_mode})",
                "query": request.query
            }
        }, current_user.email)
        
        # Save assistant compound message to R2 as JSON to prevent database bloat
        assistant_json = final_response.model_dump_json()
        r2_uri = upload_text_to_r2(assistant_json, prefix="chats/history")
        
        assistant_msg = ChatMessage(
            id=message_id + "_a",
            chat_id=chat_id,
            role="assistant",
            r2_url=r2_uri,
            preview_text=final_response.headline_answer[:100],
            competitor_model=competitor_model
        )
        db.add(assistant_msg)
        db.commit()

        scalars = extract_turn_scalars(final_response)
        if pipeline_mode == "real":
            if scalars.get("confidence_score") is None and 'real_conf_score' in locals():
                scalars["confidence_score"] = real_conf_score
            if scalars.get("claims_count", 0) == 0 and 'real_claims_count' in locals():
                scalars["claims_count"] = real_claims_count
            if scalars.get("sources_total", 0) == 0 and 'real_sources_count' in locals():
                scalars["sources_total"] = real_sources_count
            if 'real_abstain' in locals():
                scalars["abstention_triggered"] = real_abstain

        sync_query_turn(
            db,
            chat_id=chat_id,
            message_id=message_id,
            user_email=current_user.email,
            query=request.query,
            competitor_model=competitor_model,
            pipeline_mode=pipeline_mode,
            scalars=scalars,
            r2_payload_uri=r2_uri,
        )

        return final_response
    except HTTPException:
        raise
    except Exception as e:
        await _emit_ws({
            "module": "System",
            "status": "error",
            "details": {"error": str(e)}
        }, current_user.email)
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        _ws_user_email.reset(ws_ctx)

@router.post("/feedback", response_model=FeedbackResponse)
async def submit_feedback(
    feedback: FeedbackRequest, 
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Layer 6: Human / Community Feedback & RLHF Model Preference Loop (Persisted in Supabase PostgreSQL)"""
    ws_ctx = _ws_user_email.set(current_user.email)
    try:
        fb_id = f"fb_{uuid.uuid4().hex[:8]}"
        chat_id = feedback.chat_id or f"chat_{uuid.uuid4().hex[:8]}"
        message_id = feedback.message_id or f"msg_{uuid.uuid4().hex[:8]}"

        # Verify ownership of target chat and/or message before reading or updating preference rows
        if feedback.chat_id:
            chat_rec = db.query(Chat).filter(Chat.id == feedback.chat_id).first()
            if chat_rec and (chat_rec.user_email or "").lower() != current_user.email.lower():
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You do not have permission to submit feedback for this chat session.",
                )

        if feedback.message_id:
            msg_rec = (
                db.query(ChatMessage)
                .filter(ChatMessage.id.in_([message_id, f"{message_id}_u", f"{message_id}_a"]))
                .first()
            )
            if msg_rec:
                parent_chat = db.query(Chat).filter(Chat.id == msg_rec.chat_id).first()
                if parent_chat and (parent_chat.user_email or "").lower() != current_user.email.lower():
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="You do not have permission to vote on another user's message.",
                    )
                if feedback.chat_id and msg_rec.chat_id != feedback.chat_id:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Message does not belong to the specified chat session.",
                    )
                if not feedback.chat_id:
                    chat_id = msg_rec.chat_id

        # Check if a record with this message_id already exists (update vs insert)
        existing_record = db.query(ModelPreference).filter(ModelPreference.message_id == message_id).first()
        if existing_record:
            if (existing_record.user_email or "").lower() != current_user.email.lower():
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You cannot overwrite another user's vote.",
                )
            if feedback.chat_id and existing_record.chat_id != chat_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Vote record does not belong to this chat session.",
                )
            if existing_record.is_locked:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="This preference vote is locked and cannot be overwritten.",
                )

            existing_record.preferred_model = feedback.preferred_model
            existing_record.is_locked = feedback.is_locked
            if feedback.comment:
                existing_record.comment = feedback.comment
            if feedback.competitor_model:
                existing_record.competitor_model = feedback.competitor_model
            if feedback.competitor_response:
                existing_record.competitor_response = feedback.competitor_response
            if feedback.ci_response:
                existing_record.ci_response = feedback.ci_response
            if feedback.competitor_latency_ms:
                existing_record.competitor_latency_ms = feedback.competitor_latency_ms
            if feedback.ci_latency_ms:
                existing_record.ci_latency_ms = feedback.ci_latency_ms
            db.commit()
            db.refresh(existing_record)
            fb_id = existing_record.feedback_id
        else:
            new_record = ModelPreference(
                feedback_id=fb_id,
                chat_id=chat_id,
                message_id=message_id,
                user_email=current_user.email,
                query=feedback.query,
                feedback_type=feedback.feedback_type,
                preferred_model=feedback.preferred_model,
                competitor_model=feedback.competitor_model or "OpenAI (GPT-4o-mini)",
                competitor_response=feedback.competitor_response or "",
                ci_response=feedback.ci_response or "",
                competitor_latency_ms=feedback.competitor_latency_ms or 0,
                ci_latency_ms=feedback.ci_latency_ms or 0,
                is_locked=feedback.is_locked,
                comment=feedback.comment,
                cluster_id=feedback.cluster_id,
                timestamp=int(time.time()),
                time_str=datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC")
            )
            db.add(new_record)
            db.commit()
            db.refresh(new_record)

        sync_feedback_vote(
            db,
            chat_id=chat_id,
            message_id=message_id,
            feedback_id=fb_id,
            user_email=current_user.email,
            query=feedback.query,
            preferred_model=feedback.preferred_model,
            competitor_model=feedback.competitor_model,
            competitor_latency_ms=int(feedback.competitor_latency_ms or 0),
            ci_latency_ms=int(feedback.ci_latency_ms or 0),
            is_locked=bool(feedback.is_locked),
            competitor_response=feedback.competitor_response or "",
            ci_response=feedback.ci_response or "",
        )

        user_total_count = db.query(ModelPreference).filter(ModelPreference.user_email == current_user.email).count()

        # Send telemetry only to the owning user's active WebSocket connections
        await _emit_ws({
            "module": "6.0 Human / Community Feedback Loop",
            "status": "recorded",
            "details": {
                "feedback_id": fb_id,
                "chat_id": chat_id,
                "message_id": message_id,
                "type": feedback.feedback_type,
                "preferred_model": feedback.preferred_model or "N/A",
                "is_locked": feedback.is_locked,
                "total_feedback_count": user_total_count,
                "improvement_signal": "RLHF model preference locked and persisted to Supabase database"
            }
        }, current_user.email)

        return FeedbackResponse(
            status="recorded",
            message="Preference choice locked and persisted in Supabase database.",
            feedback_id=fb_id,
            chat_id=chat_id,
            message_id=message_id,
            preferred_model=feedback.preferred_model,
            is_locked=feedback.is_locked
        )
    finally:
        _ws_user_email.reset(ws_ctx)

@router.get("/feedback/preferences")
async def get_user_preferences(
    current_user: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """Retrieve all chat records (preferences + unvoted turns + user-deleted status) for Admin Chat Records."""
    chats = db.query(Chat).all()
    chat_map = {c.id: c for c in chats}

    all_msgs = db.query(ChatMessage).order_by(ChatMessage.created_at.asc()).all()
    turns_by_key = {}
    for m in all_msgs:
        base_id = m.id[:-2] if (m.id.endswith("_u") or m.id.endswith("_a")) else m.id
        key = (m.chat_id, base_id)
        entry = turns_by_key.setdefault(key, {"user": None, "assistant": None})
        if m.role == "user":
            entry["user"] = m
        elif m.role == "assistant":
            entry["assistant"] = m

    db_prefs = db.query(ModelPreference).order_by(ModelPreference.id.desc()).all()
    seen_keys = set()
    results = []

    for p in db_prefs:
        seen_keys.add((p.chat_id, p.message_id))
        chat_rec = chat_map.get(p.chat_id)
        turn = turns_by_key.get((p.chat_id, p.message_id), {})
        a_msg = turn.get("assistant")

        p_dict = p.to_dict()
        if p_dict.get("competitor_response", "").startswith("r2://"):
            p_dict["competitor_response"] = get_presigned_url(p_dict["competitor_response"])
        if p_dict.get("ci_response", "").startswith("r2://"):
            p_dict["ci_response"] = get_presigned_url(p_dict["ci_response"])

        is_del = bool(p.session_deleted or (chat_rec and chat_rec.is_deleted))
        del_at = (
            chat_rec.deleted_at.isoformat()
            if (chat_rec and chat_rec.deleted_at)
            else p_dict.get("session_deleted_at")
        )
        p_dict["chat_is_deleted"] = is_del
        p_dict["deleted_at"] = del_at
        p_dict["deleted_by"] = chat_rec.deleted_by if (chat_rec and chat_rec.deleted_by) else (p.user_email if is_del else None)
        p_dict["has_payload"] = bool(a_msg and a_msg.r2_url)
        p_dict["record_source"] = "evaluated"
        results.append(p_dict)

    for (c_id, base_id), turn in turns_by_key.items():
        if (c_id, base_id) in seen_keys:
            continue
        chat_rec = chat_map.get(c_id)
        u_msg = turn.get("user")
        a_msg = turn.get("assistant")
        if not u_msg and not a_msg:
            continue
        created_dt = (a_msg.created_at if a_msg else None) or (u_msg.created_at if u_msg else None)
        ts = int(created_dt.timestamp()) if created_dt else 0
        results.append({
            "feedback_id": f"session_{c_id}_{base_id}",
            "chat_id": c_id,
            "message_id": base_id,
            "user_email": chat_rec.user_email if chat_rec else "unknown",
            "query": (u_msg.preview_text if u_msg else None) or (chat_rec.title if chat_rec else "Untitled prompt"),
            "feedback_type": "unvoted",
            "preferred_model": None,
            "competitor_model": (a_msg.competitor_model if a_msg else None) or "OpenAI (GPT-4o-mini)",
            "competitor_response": "",
            "ci_response": (a_msg.preview_text if a_msg else "") or "",
            "competitor_latency_ms": 0,
            "ci_latency_ms": 0,
            "is_locked": False,
            "session_deleted": bool(chat_rec and chat_rec.is_deleted),
            "chat_is_deleted": bool(chat_rec and chat_rec.is_deleted),
            "deleted_at": chat_rec.deleted_at.isoformat() if (chat_rec and chat_rec.deleted_at) else None,
            "deleted_by": chat_rec.deleted_by if (chat_rec and chat_rec.deleted_by) else None,
            "has_payload": bool(a_msg and a_msg.r2_url),
            "record_source": "session_only",
            "comment": "",
            "cluster_id": "",
            "timestamp": ts,
            "time_str": created_dt.strftime("%Y-%m-%d %H:%M UTC") if created_dt else "",
        })

    results.sort(key=lambda r: r.get("timestamp") or 0, reverse=True)
    return results


@router.get("/analytics/chat-records")
async def get_warehouse_chat_records(
    search: str = "",
    model_family: str = "",
    preferred_outcome: str = "",
    is_locked: str = "",
    session_state: str = "",
    page: int = 1,
    page_size: int = 25,
    current_user: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """Fast star-schema warehouse endpoint for Admin Chat Records & KPI rollups."""
    return query_chat_records_and_kpis(
        db,
        search=search,
        model_family=model_family,
        preferred_outcome=preferred_outcome,
        is_locked=is_locked,
        session_state=session_state,
        page=page,
        page_size=page_size,
    )


@router.post("/analytics/reconcile")
async def reconcile_warehouse(
    current_user: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """Rebuild warehouse facts and rollup buckets from existing OLTP rows."""
    rebuild_warehouse(db)
    summary = query_chat_records_and_kpis(db, page=1, page_size=1)
    return {"status": "reconciled", "kpis": summary["kpis"]}

@router.get("/feedback/stats")
async def get_feedback_stats(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Retrieve Layer 6 continuous improvement metrics (scoped to current user unless admin)."""
    role_val = current_user.role.value if hasattr(current_user.role, "value") else current_user.role
    query = db.query(ModelPreference)
    if role_val != "admin":
        query = query.filter(ModelPreference.user_email == current_user.email)
    all_prefs = query.all()
    total = len(all_prefs)
    helpful = sum(1 for f in all_prefs if f.feedback_type == "helpful")
    incorrect = sum(1 for f in all_prefs if f.feedback_type == "incorrect")
    missing = sum(1 for f in all_prefs if f.feedback_type == "missing_evidence")
    prefs = sum(1 for f in all_prefs if f.feedback_type == "preference")
    
    return {
        "total_feedback": total,
        "preferences_recorded": prefs,
        "helpful": helpful,
        "incorrect": incorrect,
        "missing_evidence": missing,
        "calibration_factor": round((helpful + prefs + 1) / (total + 2), 3) if total > 0 else 0.5
    }

