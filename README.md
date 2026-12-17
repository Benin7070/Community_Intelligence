# Community Intelligence Platform

**An evidence-grounded collective intelligence framework for resolving complex software engineering questions through multi-platform community consensus, contributor credibility modeling, and calibrated uncertainty.**

---

## Research & Design Documents (`safe_docs`)

Full academic documentation, system architecture diagrams, and module definitions are archived in [`safe_docs/`](./safe_docs/):

| Artifact | Purpose | Link |
| --- | --- | --- |
| **Latest Research Paper (IEEE)** | Formal methodology, multi-signal scoring formulation, consensus clustering equations, and empirical evaluation (`Q1`–`Q20`). | [IEEE_Conference_Template.pdf](./safe_docs/IEEE_Conference_Template.pdf) |
| **System Architecture Diagram** | End-to-end 6-layer data, routing, evidence, provenance, and synthesis flow. | [fyp_architecture_updated.png](./safe_docs/fyp_architecture_updated.png) |
| **Core Component Definitions** | Module-level breakdown of Layer 3 processing units (`3.1`–`3.7`) and algorithmic techniques. | [components_definition.png](./safe_docs/components_definition.png) |
| **Editable Architecture Source** | Diagrams.net (`draw.io`) XML specification for the system architecture diagram. | [only_for_tech.xml](./safe_docs/only_for_tech.xml) |

---

## What Is Community Intelligence?

Modern software development relies heavily on Community Question Answering (CQA) ecosystems—such as Stack Overflow, GitHub Issues, Hacker News, and technical forums—where practitioners share fixes, runtime caveats, and architectural trade-offs. Yet extracting trustworthy guidance from raw discussions remains difficult for two fundamental reasons:

1. **Popularity Bias in Community Forums:** Vote tallies and simple heuristics frequently surface older, aesthetically written, or crowd-amplified answers while burying newer, accurate fixes authored by domain experts.
2. **Hallucination & False Certainty in Standalone LLMs:** Zero-shot and generic Large Language Models produce fluent code immediately, but can invent non-existent APIs, rely on outdated package versions, or express high confidence even when real-world practitioners disagree.

**Community Intelligence (CI)** bridges this gap by treating developer communities as a **weighted, verifiable evidence network** rather than raw text. Instead of relying on either raw upvote counts or ungrounded LLM memory, CI decomposes technical threads into structured claims, verifies whether retrieved posts are genuinely independent, scores contributor credibility across multiple reputation signals, measures semantic consensus across distinct authors, and withholds certainty when empirical proof is thin or contradictory.

---

## What We Do

The **Community Intelligence Platform** implements and evaluates this research framework end to end:

- **Selective Query Routing:** Inspects query intent and domain before deciding whether community verification is required—routing general prompts directly to standard synthesis while escalating troubleshooting, version-sensitive, and architectural trade-off queries through the Community Intelligence pipeline.
- **Multi-Signal Contributor Credibility:** Replaces raw upvote sorting with log-normalized contributor scoring combining vote counts, platform reputation, accepted-answer status, badge tiers, contribution history, and temporal recency decay.
- **Provenance & Syndication Filtering:** Builds a Claim–Source Provenance Graph and applies n-gram shingle overlap detection so duplicated or syndicated posts do not artificially inflate consensus.
- **Conflict Awareness & Safe Abstention:** Tracks whether retrieved evidence *supports*, *qualifies*, or *contradicts* candidate solutions, exposing version caveats explicitly and gating outputs when epistemic or aleatoric uncertainty crosses safety thresholds.
- **Controlled Side-by-Side Benchmarking:** Presents the evidence-grounded Community Intelligence answer alongside a standard baseline LLM response (OpenAI, Anthropic, or Google Gemini) under identical prompts, complete with inline citations, provenance lineage, confidence decomposition, token/cost telemetry, and locked human preference evaluation.

---

## System Architecture

The platform follows a **6-layer architecture** separating query routing, multi-platform evidence inference, knowledge lineage, evidence-conditioned synthesis, and human evaluation:

![Community Intelligence 6-Layer System Architecture](./safe_docs/fyp_architecture_updated.png)

### Layer-by-Layer Design

#### Layer 1 — User Interface Layer
Interactive comparative workspace displaying dual side-by-side responses (Baseline Model vs. Community Intelligence), real-time module progress, confidence rulers, inline source citations, provenance graphs, conflict diagnostics, and session preference controls.

#### Layer 2 — Query Understanding & Selective Routing
Resolves conversational context and classifies incoming technical questions by intent, domain, and entities. Requests that do not require community consensus bypass heavy retrieval, while complex empirical or debatable engineering problems activate Layer 3.

#### Layer 3 — Community Intelligence Core
A modular verification pipeline ([component definitions](./safe_docs/components_definition.png)) that converts raw threads into calibrated, structured evidence:

| Module | Function | Core Mechanism |
| --- | --- | --- |
| **3.1 Community Data Acquisition** | Concurrent retrieval across supported developer ecosystems | Asynchronous queries against Stack Overflow, GitHub Issues, and Hacker News |
| **3.2 Claim & Context Modeling** | Structured decomposition of thread content | Extracts technical assertions tagged with platform, version, and runtime metadata |
| **3.3 Evidence Assessment** | Directional stance classification | Links candidate evidence to claims as `supports`, `contradicts`, or `qualifies` |
| **3.4 Provenance & Independence** | Copy and syndication detection | 3-gram shingle Jaccard cross-similarity scoring: $I(e) = \max(0.25,\, 1 - \max_j \text{Sim}(e, e_j))$ |
| **3.5 Reliability & Community Signals** | Author & post authority weighting | Log-normalized scoring over votes, reputation, badges, accepted flag, and exponential age decay |
| **3.6 Collective Support & Conflict Inference** | Cross-source consensus & disagreement detection | Signed aggregation across stance weights (`+1.0` supports, `+0.5` qualifies, `-0.8` contradicts) scaled by credibility and independence |
| **3.7 Uncertainty & Abstention** | Hallucination prevention & confidence gating | Decomposes epistemic uncertainty (evidence sparsity) and aleatoric uncertainty (contradiction share) into sigmoid-calibrated confidence with an abstention safety gate (`< 0.35`) |

#### Layer 4 — Data & Knowledge Layer
Maintains the intermediate raw thread store, extracted claim/metadata records, and the **Claim–Source Provenance Graph** linking queries, source discussions, authors, and directional evidence relationships for full auditability.

#### Layer 5 — LLM Synthesis & Response Engine
Constrains the generative model to operate strictly as an **evidence-backed synthesizer**. Conditioned on ranked consensus clusters, contributor credibility tiers, detected contradictions, and abstention status, it structures recommended solutions, environment caveats, decision guidance, and inline citations—paired cleanly against a baseline LLM answer for evaluation.

#### Layer 6 — Human Feedback & Preference Loop
Records human evaluator verdicts (locked side-by-side preference selections and session traces) to measure empirical improvement of community-grounded answers against standalone model baselines over time.

---

## Latest Research Paper Summary

> **Title:** *AI Driven Collective Community Intelligence Framework for Multi-Platform Knowledge Synthesis*  
> **Authors:** M. Ayyadurai, Avishikar Kannan, Aniruth S V, Benin A F (Department of Artificial Intelligence and Machine Learning, Rajalakshmi Engineering College, Chennai, India)  
> **Document:** [`safe_docs/IEEE_Conference_Template.pdf`](./safe_docs/IEEE_Conference_Template.pdf)

Key contributions formalized in the paper:

- **Six-Signal Log-Normalized Credibility Model:**

$$S_{\text{cred}}(a, u) = 0.35\,\text{Norm}(\log(1 + \text{Votes})) + 0.25\,\text{Norm}(\log(1 + \text{Reputation})) + 0.15\,\text{AcceptedFlag} + 0.10\,\text{Norm}(\log(1 + \text{GoldBadges})) + 0.10\,\text{Norm}(\log(1 + \text{TotalAnswers})) + 0.05\,\text{Norm}(\log(1 + \text{SilverBadges}))$$

- **Credibility Tier Calibration:** Categorizes retrieved answers into **Expert** ($\ge 0.65$), **Trusted** ($0.45 \le S_{\text{cred}} < 0.65$), **Regular** ($0.25 \le S_{\text{cred}} < 0.45$), and **Novice** ($< 0.25$) tiers—achieving a mean top-tier score of $0.568 \pm 0.113$ across 20 evaluated technical queries ($30\%$ Expert, $60\%$ Trusted, $10\%$ Regular, $0\%$ Novice).
- **Semantic Consensus Clustering:** Maps candidate thread texts into dense vector embeddings, groups claims exceeding cosine similarity $\theta = 0.80$ across at least two distinct contributors ($|\{u \mid (a, u) \in C_k\}| \ge 2$), and ranks consensus clusters by average contributor credibility weighted by cluster size $W(C_k)$.
- **Structured Verification Output:** Evaluates primary consensus support (reaching $88.00\%$ primary consensus support in the benchmark PyTorch multiprocessing case study, cluster weight $22.00$ vs. $5.02$ alternative) with decision flowcharts, solution comparison matrices, and anti-pattern warnings.
