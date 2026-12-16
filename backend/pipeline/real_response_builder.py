import math
from typing import Any, Dict, List, Tuple

from schemas.pipeline import (
    Claim,
    ConflictInference,
    ConsensusCluster,
    Evidence,
    ProvenanceEdge,
    ProvenanceGraph,
    ProvenanceNode,
    QueryRoutingInfo,
    UncertaintyCalibration,
)


def _infer_routing(query: str, claims: List[Dict[str, Any]]) -> QueryRoutingInfo:
    q_low = (query or "").lower()
    entities: List[str] = []
    seen_ent = set()
    for c in claims:
        for fw in c.get("frameworks") or []:
            fw_str = str(fw).strip()
            if fw_str and fw_str.lower() not in seen_ent:
                seen_ent.add(fw_str.lower())
                entities.append(fw_str)

    if any(k in q_low for k in ("react", "vue", "svelte", "vite", "css", "dom", "frontend", "next")):
        domain = "Frontend & UI Systems"
    elif any(k in q_low for k in ("fastapi", "asyncio", "python", "django", "flask", "uvicorn", "gil")):
        domain = "Python & Async Runtimes"
    elif any(k in q_low for k in ("postgres", "supabase", "sql", "mysql", "sqlite", "redis", "database")):
        domain = "Databases & Storage"
    elif any(k in q_low for k in ("pytorch", "cuda", "gpu", "llm", "openai", "gemini", "model", "ai")):
        domain = "AI & ML Infrastructure"
    elif any(k in q_low for k in ("docker", "kubernetes", "k8s", "nginx", "aws", "cloud", "linux")):
        domain = "Cloud & Infrastructure"
    elif entities:
        domain = f"{entities[0]} Ecosystem"
    else:
        domain = "Software Engineering"

    if any(k in q_low for k in ("vs", "compare", "difference", "better")):
        intent = "comparative_analysis"
    elif any(k in q_low for k in ("error", "fix", "fail", "bug", "block", "oom", "exception", "crash")):
        intent = "empirical_troubleshooting"
    elif any(k in q_low for k in ("best", "how", "should", "recommend", "pattern")):
        intent = "best_practice"
    else:
        intent = "technical_synthesis"

    return QueryRoutingInfo(
        intent=intent,
        domain=domain,
        detected_entities=entities[:8],
        is_ci_pipeline=True,
        confidence=1.0 if entities else 0.85,
        rationale=(
            f"Multi-source community acquisition across live developer threads"
            + (f" covering {', '.join(entities[:3])}." if entities else ".")
        ),
    )


def _extract_sources(m1_data: Dict[str, Any]) -> Tuple[Dict[str, int], Dict[str, Tuple[str, Dict[str, Any]]]]:
    sources_summary: Dict[str, int] = {}
    post_lookup: Dict[str, Tuple[str, Dict[str, Any]]] = {}

    for platform, pdata in (m1_data or {}).items():
        if str(platform).startswith("_") or not isinstance(pdata, dict):
            continue
        items = list((pdata.get("data") or {}).get("items") or [])
        if not items and "queries_run" in pdata:
            for qr in pdata.get("queries_run") or []:
                items.extend(qr.get("hits") or [])
        if items:
            sources_summary[platform] = len(items)
        for item in items:
            pid = str(
                item.get("id")
                or item.get("question_id")
                or item.get("objectID")
                or item.get("url")
                or ""
            ).strip()
            if pid and pid not in post_lookup:
                post_lookup[pid] = (platform, item)

    return sources_summary, post_lookup


def _sentiment_to_rel(sentiment: str) -> str:
    low = (sentiment or "").strip().lower()
    if "neg" in low or "contra" in low or "warn" in low:
        return "contradicts"
    if "pos" in low or "sup" in low:
        return "supports"
    return "qualifies"


def _post_credibility_weight(platform: str, item: Dict[str, Any]) -> float:
    score = (
        item.get("score")
        or item.get("upvoteCount")
        or item.get("comments")
        or item.get("num_comments")
        or 0
    )
    rep = ((item.get("owner") or {}).get("reputation")) or 0
    raw = 0.65 * math.log1p(max(0, int(score or 0))) + 0.35 * math.log1p(max(0, int(rep or 0)))
    return round(min(1.0, max(0.15, raw / 6.0)), 3)


def build_real_mode_structured_payload(
    *,
    query: str,
    m1_data: Dict[str, Any],
    m2_data: Dict[str, Any],
    m3_data: Dict[str, Any],
    m4_data: Dict[str, Any],
    m5_data: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Build real structured ConsensusCluster, UncertaintyCalibration, ConflictInference,
    ProvenanceGraph, sources_summary, caveats, and routing from live M1-M5 outputs.
    """
    sources_summary, post_lookup = _extract_sources(m1_data)
    raw_claims = [
        c for c in ((m2_data or {}).get("claims") or [])
        if isinstance(c, dict) and c.get("core_claim") and not c.get("error")
    ]
    routing = _infer_routing(query, raw_claims)

    claims_by_post: Dict[str, Dict[str, Any]] = {}
    for c in raw_claims:
        pid = str(c.get("post_id") or "").strip()
        if pid and pid not in claims_by_post:
            claims_by_post[pid] = c

    m4_meta = (m4_data or {}).get("_meta") or {}
    ranked = (
        (m5_data or {}).get("ranked_solutions_passthrough")
        or (m4_data or {}).get("ranked_solutions")
        or []
    )

    raw_conf_pct = (m5_data or {}).get("bayesian_confidence")
    if raw_conf_pct is None:
        raw_conf_pct = m4_meta.get("top_confidence_percent", 0.0)
    top_conf_score = round(max(0.0, min(1.0, float(raw_conf_pct or 0.0) / 100.0)), 4)

    guard_action = (m5_data or {}).get("guard_action", "PROCEED")
    calibration_reason = (m5_data or {}).get("calibration_reason") or ""

    sentiment_by_cluster = {
        (c.get("distinct_argument") or "").strip(): c.get("overall_sentiment", "neutral")
        for c in ((m3_data or {}).get("clusters") or [])
        if isinstance(c, dict)
    }

    all_weights = [max(0.0, float(sol.get("collective_weight_W") or 0.0)) for sol in ranked]
    top_w = all_weights[0] if all_weights else 0.0
    runner_up_w = all_weights[1] if len(all_weights) > 1 else 0.0
    total_w = sum(all_weights)

    consensus_clusters: List[ConsensusCluster] = []
    all_claims_flat: List[Claim] = []
    all_evidence_flat: List[Evidence] = []
    seen_claim_ids = set()

    for idx, sol in enumerate(ranked):
        topic = (sol.get("distinct_argument") or f"Consensus cluster {idx + 1}").strip()
        weight = float(sol.get("collective_weight_W") or 0.0)
        cids = [str(cid) for cid in (sol.get("supporting_claim_ids") or [])]

        cluster_claims: List[Claim] = []
        cluster_evidence: List[Evidence] = []
        cluster_sentiment = sentiment_by_cluster.get(topic, "neutral")

        for c_idx, pid in enumerate(cids):
            c_raw = claims_by_post.get(pid)
            p_entry = post_lookup.get(pid)
            platform = (
                (c_raw.get("source") if c_raw else None)
                or (p_entry[0] if p_entry else None)
                or "Community"
            )
            post_item = p_entry[1] if p_entry else {}
            url = (
                (c_raw.get("url") if c_raw else None)
                or post_item.get("html_url")
                or post_item.get("link")
                or post_item.get("url")
                or ""
            )
            claim_text = (
                (c_raw.get("core_claim") if c_raw else None)
                or post_item.get("title")
                or topic
            )
            claim_id = f"CLM-{idx + 1}-{c_idx + 1}-{pid[:10]}"
            clm = Claim(
                claim_id=claim_id,
                text=claim_text,
                source_post_id=pid,
                platform=platform,
                metadata={
                    "source_url": url,
                    "frameworks": (c_raw.get("frameworks") if c_raw else []) or [],
                    "versions": (c_raw.get("versions") if c_raw else []) or [],
                },
            )
            cluster_claims.append(clm)

            rel = _sentiment_to_rel(
                (c_raw.get("sentiment") if c_raw else None) or cluster_sentiment
            )
            cred = _post_credibility_weight(platform, post_item)
            ev = Evidence(
                evidence_id=f"EV-{idx + 1}-{c_idx + 1}-{pid[:10]}",
                claim_id=claim_id,
                content=claim_text,
                relationship=rel,
                source_post_id=pid,
                platform=platform,
                independence_score=1.0,
                credibility_weight=cred,
            )
            cluster_evidence.append(ev)

            if claim_id not in seen_claim_ids:
                seen_claim_ids.add(claim_id)
                all_claims_flat.append(clm)
                all_evidence_flat.append(ev)

        cluster_conf = (
            top_conf_score
            if idx == 0
            else round(1.0 / (1.0 + math.exp(-(weight - 5.0))), 4)
        )
        ev_count = len(cluster_evidence)
        neg_count = sum(1 for e in cluster_evidence if e.relationship == "contradicts")
        epistemic = round(1.0 / (1.0 + 0.35 * max(0, ev_count)), 3)
        competing_ratio = (runner_up_w / top_w) if (idx == 0 and top_w > 0 and runner_up_w > 0) else 0.0
        aleatoric = round(
            min(1.0, max(neg_count / max(1, ev_count), competing_ratio * 0.6)),
            3,
        )

        abstain = guard_action == "HALT_PIPELINE" and idx == 0
        if abstain:
            c_status = "abstain"
        elif neg_count > 0 or (idx == 0 and guard_action == "PROCEED_WITH_WARNING"):
            c_status = "contradicted"
        elif ev_count > 0:
            c_status = "supported"
        else:
            c_status = "uncertain"

        unc = UncertaintyCalibration(
            confidence_score=cluster_conf,
            epistemic_uncertainty=epistemic,
            aleatoric_uncertainty=aleatoric,
            abstention_flag=abstain,
            abstention_reason=calibration_reason if (abstain or guard_action == "PROCEED_WITH_WARNING") else None,
            calibration_method="IEEE S_cred Log-Norm & Bayesian Sigmoid Guardrail (M4/M5)",
        )
        consensus_clusters.append(
            ConsensusCluster(
                cluster_id=f"CLUSTER-{idx + 1}",
                topic=topic,
                claims=cluster_claims,
                evidence=cluster_evidence,
                collective_weight=round(weight, 4),
                confidence_score=cluster_conf,
                status=c_status,
                uncertainty=unc,
            )
        )

    # Fallback cluster if M4 returned 0 clusters (so real abstention / 0% is explicit, never 88%)
    if not consensus_clusters:
        epistemic = round(1.0 / (1.0 + 0.35 * max(0, len(raw_claims))), 3)
        abstain = True
        reason = calibration_reason or "No corroborated consensus clusters met the evidence threshold."
        consensus_clusters.append(
            ConsensusCluster(
                cluster_id="CLUSTER-EMPTY",
                topic="Insufficient empirical consensus",
                claims=[],
                evidence=[],
                collective_weight=0.0,
                confidence_score=top_conf_score,
                status="abstain",
                uncertainty=UncertaintyCalibration(
                    confidence_score=top_conf_score,
                    epistemic_uncertainty=epistemic,
                    aleatoric_uncertainty=0.0,
                    abstention_flag=abstain,
                    abstention_reason=reason,
                    calibration_method="IEEE S_cred Log-Norm & Bayesian Sigmoid Guardrail (M4/M5)",
                ),
            )
        )

    # Real ConflictInference computed from M4 cluster weights & evidence stances
    contradiction_ev = [e for e in all_evidence_flat if e.relationship == "contradicts"]
    conflict_detected = bool(
        contradiction_ev
        or guard_action == "PROCEED_WITH_WARNING"
        or (len(all_weights) > 1 and top_w > 0 and runner_up_w >= top_w * 0.45)
    )

    if total_w > 0:
        conflict_penalty = (len(contradiction_ev) / max(1, len(all_evidence_flat))) * 0.4
        consensus_rate = round(max(0.0, min(1.0, (top_w / total_w) * (1.0 - conflict_penalty))), 3)
    elif all_evidence_flat:
        sup = sum(1 for e in all_evidence_flat if e.relationship == "supports")
        qual = sum(1 for e in all_evidence_flat if e.relationship == "qualifies")
        consensus_rate = round((sup + 0.5 * qual) / len(all_evidence_flat), 3)
    else:
        consensus_rate = 0.0

    viewpoints = [
        f"Option {idx + 1} (W={sol.get('collective_weight_W', 0)}): {sol.get('distinct_argument', '')[:110]}"
        for idx, sol in enumerate(ranked[:3])
        if sol.get("distinct_argument")
    ]
    if guard_action == "HALT_PIPELINE":
        strategy = f"Abstention Guardrail: {calibration_reason or 'Insufficient corroborating evidence weight.'}"
    elif conflict_detected:
        strategy = (
            f"Weighted Conflict Resolution: {len(ranked)} competing cluster(s); primary argument holds weight "
            f"{round(top_w, 2)} vs runner-up {round(runner_up_w, 2)}."
        )
    else:
        strategy = (
            f"Unified Community Consensus across {sum(sources_summary.values())} retrieved post(s) "
            f"with primary weight {round(top_w, 2)}."
        )

    conflict_summary = ConflictInference(
        conflict_detected=conflict_detected,
        competing_viewpoints=viewpoints,
        resolution_strategy=strategy,
        consensus_rate=consensus_rate,
    )

    # Build ProvenanceGraph (Query -> Posts -> Claims -> Evidence)
    nodes: List[ProvenanceNode] = [
        ProvenanceNode(id="NODE-QUERY", label="User Query", type="query", details=query[:80])
    ]
    edges: List[ProvenanceEdge] = []
    added_posts = set()

    for clm in all_claims_flat[:14]:
        post_node_id = f"POST-{clm.source_post_id}"
        if post_node_id not in added_posts:
            added_posts.add(post_node_id)
            p_entry = post_lookup.get(clm.source_post_id)
            p_item = p_entry[1] if p_entry else {}
            p_cred = _post_credibility_weight(clm.platform, p_item)
            nodes.append(
                ProvenanceNode(
                    id=post_node_id,
                    label=f"{clm.platform}: {clm.source_post_id[:12]}",
                    type="source",
                    platform=clm.platform,
                    credibility=p_cred,
                    details=(p_item.get("title") or clm.metadata.get("source_url") or "")[:90],
                )
            )
            edges.append(
                ProvenanceEdge(source="NODE-QUERY", target=post_node_id, label="retrieved_from", weight=1.0)
            )

        c_node_id = f"CLM-{clm.claim_id}"
        nodes.append(
            ProvenanceNode(
                id=c_node_id,
                label=clm.text[:48] + ("…" if len(clm.text) > 48 else ""),
                type="claim",
                platform=clm.platform,
                details=clm.text[:140],
            )
        )
        edges.append(
            ProvenanceEdge(source=post_node_id, target=c_node_id, label="asserts_claim", weight=1.0)
        )

    for ev in all_evidence_flat[:14]:
        ev_node_id = f"EV-{ev.evidence_id}"
        nodes.append(
            ProvenanceNode(
                id=ev_node_id,
                label=f"{ev.relationship}: {ev.platform}",
                type="evidence",
                platform=ev.platform,
                credibility=ev.credibility_weight,
                details=ev.content[:120],
            )
        )
        edges.append(
            ProvenanceEdge(
                source=f"CLM-{ev.claim_id}",
                target=ev_node_id,
                label=ev.relationship,
                weight=ev.credibility_weight,
            )
        )

    provenance_graph = ProvenanceGraph(nodes=nodes, edges=edges)

    caveats: List[str] = []
    if guard_action != "PROCEED" and calibration_reason:
        caveats.append(calibration_reason)
    for ev in contradiction_ev[:3]:
        caveats.append(f"[{ev.platform}] Contradiction: {ev.content[:120]}")
    if not caveats and ranked:
        caveats.append(
            f"Calibrated at {round(top_conf_score * 100, 1)}% from {len(all_evidence_flat)} live community claim(s) across {', '.join(sources_summary.keys()) or 'retrieved sources'}."
        )

    return {
        "routing": routing,
        "consensus_clusters": consensus_clusters,
        "provenance_graph": provenance_graph,
        "conflict_summary": conflict_summary,
        "sources_summary": sources_summary,
        "caveats": caveats,
    }
