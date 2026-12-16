import os
import json
from typing import List, Dict, Any
from config import settings
from llm.provider import LLMProvider

async def execute_synthesis_node(claims_data: Dict[str, Any]) -> Dict[str, Any]:
    """
    Takes the JSON output from M2 (Claim Modeling), containing an array of claims.
    Uses an LLM to cluster (deduplicate) semantically identical claims into distinct arguments/solutions.
    """
    api_key = os.getenv("OPENAI_API_KEY", settings.OPENAI_API_KEY)
    empty_details = {
        "provider": "none",
        "model_id": "gpt-4o-mini",
        "call_count": 0,
        "usage_available": False,
        "input_tokens": 0,
        "cached_tokens": 0,
        "output_tokens": 0,
        "reasoning_tokens": 0,
        "total_tokens": 0,
    }
    if not api_key:
        return {"error": "OPENAI_API_KEY is not configured.", "_meta": {"token_usage": 0, "token_details": empty_details}, "clusters": []}

    claims = claims_data.get("claims", [])
    if not claims:
        return {"error": "No claims provided to synthesize.", "_meta": {"token_usage": 0, "token_details": empty_details}, "clusters": []}

    # Prepare a highly compressed list of claims to send to the LLM to save tokens
    compressed_claims = []
    for claim in claims:
        compressed_claims.append({
            "claim_id": claim.get("post_id"),  # Using post_id as the unique identifier for the claim
            "core_claim": claim.get("core_claim"),
            "frameworks": claim.get("frameworks", []),
            "sentiment": claim.get("sentiment")
        })

    prompt = f"""
    You are an expert technical aggregator.
    I will provide you with a list of extracted technical claims made by developers.
    Many of these claims are duplicates or variations of the exact same argument or solution.

    Your job is to perform Semantic Clustering:
    1. Group all claims that are making the exact same argument or proposing the exact same solution together into a single "Cluster".
    2. Write a clear, distinct summary of that grouped argument/solution.
    3. List the original 'claim_id's of all the claims that support this cluster.
    4. Calculate the 'support_count' (the number of claims in the cluster).

    Input Claims:
    {json.dumps(compressed_claims)}

    Output strictly in this JSON schema:
    {{
      "clusters": [
        {{
          "distinct_argument": "Use Vite 6.1 instead of Webpack",
          "supporting_claim_ids": ["1", "5", "8"],
          "support_count": 3,
          "overall_sentiment": "positive"
        }}
      ]
    }}
    """

    try:
        provider = LLMProvider()
        details = await provider.generate_completion_with_details(
            prompt,
            system_prompt="You output only valid JSON.",
            model_preference="gpt-4o-mini",
            provider_preference="openai",
            temperature=0.0,
            json_mode=True,
        )
        result_content = details.get("text")
        if not result_content:
            raise ValueError("No LLM response received for synthesis clustering.")
        clean_json = result_content.replace("```json", "").replace("```", "").strip()
        result_json = json.loads(clean_json)
        tokens = int(details.get("total_tokens") or 0)
        token_details = {
            "provider": details.get("provider", "openai"),
            "model_id": details.get("model_id", "gpt-4o-mini"),
            "call_count": int(details.get("call_count") or 0),
            "usage_available": bool(details.get("usage_available")),
            "input_tokens": int(details.get("input_tokens") or 0),
            "cached_tokens": int(details.get("cached_tokens") or 0),
            "output_tokens": int(details.get("output_tokens") or 0),
            "reasoning_tokens": int(details.get("reasoning_tokens") or 0),
            "total_tokens": tokens,
        }

        # Add metadata
        result_json["_meta"] = {
            "total_input_claims": len(claims),
            "total_distinct_clusters": len(result_json.get("clusters", [])),
            "token_usage": tokens,
            "token_details": token_details,
            "note": "M3 clustered the raw claims into distinct, deduplicated arguments."
        }

        return result_json

    except Exception as e:
        print(f"Error in M3 Synthesis: {e}")
        return {"error": str(e), "_meta": {"token_usage": 0, "token_details": empty_details}, "clusters": []}
