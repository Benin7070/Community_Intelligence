from llm.provider import LLMProvider
from pipeline.classifier import classifier

async def execute_classifier_node(query: str) -> dict:
    """Execute the heuristic classifier logic for the Test Rig."""
    result = classifier.classify(query)
    result["token_usage"] = 0
    result["token_details"] = {
        "provider": "local",
        "model_id": "tfidf-multinomial-nb",
        "call_count": 0,
        "usage_available": True,
        "input_tokens": 0,
        "cached_tokens": 0,
        "output_tokens": 0,
        "reasoning_tokens": 0,
        "total_tokens": 0,
    }

    # HYBRID APPROACH: If confidence is low, ask the LLM for a second opinion
    if result["confidence"] < 0.99:
        provider = LLMProvider()
        prompt = (
            f"You are a routing agent. Given this user query: '{query}'\n"
            f"Does it require a specialized Community Intelligence system (e.g., developer debates, tech stack opinions, infrastructure comparisons, local reports, bugs with specific frameworks, community consensus) or is it a standard request that an LLM can answer safely (e.g., math, generic code syntax, creative writing, basic facts)?\n"
            f"If it involves developer opinions, comparing tools/frameworks, or finding fixes for bugs, reply 'CI_SYSTEM'. Otherwise reply 'NORMAL_LLM'.\n"
            f"Reply ONLY with 'CI_SYSTEM' or 'NORMAL_LLM'."
        )

        details = await provider.generate_completion_with_details(prompt)
        llm_decision = details.get("text")
        result["token_usage"] = int(details.get("total_tokens") or 0)
        result["token_details"] = {
            "provider": details.get("provider", "openai"),
            "model_id": details.get("model_id", "gpt-4o-mini"),
            "call_count": int(details.get("call_count") or 0),
            "usage_available": bool(details.get("usage_available")),
            "input_tokens": int(details.get("input_tokens") or 0),
            "cached_tokens": int(details.get("cached_tokens") or 0),
            "output_tokens": int(details.get("output_tokens") or 0),
            "reasoning_tokens": int(details.get("reasoning_tokens") or 0),
            "total_tokens": int(details.get("total_tokens") or 0),
        }
        if llm_decision:
            llm_decision = llm_decision.strip().upper()
            if llm_decision in ["CI_SYSTEM", "NORMAL_LLM"]:
                result["destination"] = llm_decision
                result["prediction_raw"] = f"LLM Override: {llm_decision}"
                # Boost confidence since we used a smart model
                result["confidence"] = 0.95

    return result
