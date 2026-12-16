import os
from typing import Optional
from config import settings
from services.llm_registry import (
    SUPPORTED_PROVIDERS,
    PROVIDER_META,
    get_cached_model_for_provider,
    get_cached_valid_providers,
    infer_provider_from_model,
    normalize_provider,
)


def resolve_provider_model_id(
    provider_name: str,
    model_preference: Optional[str],
    primary_provider: str,
) -> str:
    """Resolve an executable API model ID for the target provider, using cached accessible models on fallback."""
    if provider_name == primary_provider and model_preference:
        raw = model_preference.strip()
        low = raw.lower()
        if "openai (gpt-4o-mini)" in low:
            return "gpt-4o-mini"
        if "openai (gpt-4o)" in low:
            return "gpt-4o"
        if "(" not in raw and " " not in raw:
            if low == "claude-3.5-sonnet":
                return "claude-3-5-sonnet-20241022"
            return raw.removeprefix("models/")
    return get_cached_model_for_provider(None, provider_name)


class LLMProvider:
    def __init__(self):
        self.openai_key = os.getenv("OPENAI_API_KEY", settings.OPENAI_API_KEY)
        self.gemini_key = os.getenv("GEMINI_API_KEY", settings.GEMINI_API_KEY)
        self.anthropic_key = os.getenv("ANTHROPIC_API_KEY", settings.ANTHROPIC_API_KEY)

    def _provider_order(
        self,
        model_preference: Optional[str],
        provider_preference: Optional[str] = None,
    ) -> list[str]:
        """Resolve selected provider first, then validated fallbacks (skipping cached invalid keys)."""
        all_providers = list(SUPPORTED_PROVIDERS)
        preferred = (
            normalize_provider(provider_preference, model_preference)
            if (provider_preference or model_preference)
            else None
        )
        ordered = (
            [preferred] + [p for p in all_providers if p != preferred]
            if preferred
            else all_providers
        )

        cached = get_cached_valid_providers()
        result = []
        for idx, p in enumerate(ordered):
            entry = cached.get(p)
            # Skip non-primary providers already verified invalid/missing in cache
            if idx > 0 and entry and not entry.get("is_valid"):
                continue
            result.append(p)
        return result or ordered

    async def _call_openai(
        self,
        prompt: str,
        system_prompt: Optional[str],
        model_id: str = "gpt-4o-mini",
        temperature: float = 0.3,
        json_mode: bool = False,
    ) -> tuple[Optional[str], dict]:
        from openai import AsyncOpenAI
        client = AsyncOpenAI(api_key=self.openai_key)
        messages = []
        if system_prompt:
            messages.append({"role": "system", "content": system_prompt})
        messages.append({"role": "user", "content": prompt})
        kwargs = {
            "model": model_id or PROVIDER_META["openai"]["default_model"],
            "messages": messages,
            "temperature": temperature,
        }
        if json_mode:
            kwargs["response_format"] = {"type": "json_object"}
        resp = await client.chat.completions.create(**kwargs)
        usage = getattr(resp, "usage", None)
        if usage:
            in_tok = int(getattr(usage, "prompt_tokens", 0) or 0)
            out_tok = int(getattr(usage, "completion_tokens", 0) or 0)
            p_det = getattr(usage, "prompt_tokens_details", None)
            c_det = getattr(usage, "completion_tokens_details", None)
            cached_tok = int(getattr(p_det, "cached_tokens", 0) or 0) if p_det else 0
            reason_tok = int(getattr(c_det, "reasoning_tokens", 0) or 0) if c_det else 0
            tot_tok = int(getattr(usage, "total_tokens", 0) or (in_tok + out_tok))
            u_dict = {
                "usage_available": True,
                "input_tokens": in_tok,
                "cached_tokens": cached_tok,
                "output_tokens": out_tok,
                "reasoning_tokens": reason_tok,
                "total_tokens": tot_tok,
            }
        else:
            u_dict = {
                "usage_available": False,
                "input_tokens": 0,
                "cached_tokens": 0,
                "output_tokens": 0,
                "reasoning_tokens": 0,
                "total_tokens": 0,
            }
        return resp.choices[0].message.content, u_dict

    async def _call_gemini(
        self,
        prompt: str,
        system_prompt: Optional[str],
        model_id: str = "gemini-2.0-flash",
        temperature: float = 0.3,
        json_mode: bool = False,
    ) -> tuple[Optional[str], dict]:
        from google import genai
        from google.genai import types
        import asyncio

        client = genai.Client(api_key=self.gemini_key)
        config_kwargs = {
            "temperature": temperature,
        }
        if json_mode:
            config_kwargs["response_mime_type"] = "application/json"
        else:
            config_kwargs["tools"] = [{"google_search": {}}]
        if system_prompt:
            config_kwargs["system_instruction"] = system_prompt
        config = types.GenerateContentConfig(**config_kwargs)

        response = await asyncio.to_thread(
            client.models.generate_content,
            model=model_id or PROVIDER_META["gemini"]["default_model"],
            contents=prompt,
            config=config
        )
        usage = getattr(response, "usage_metadata", None)
        if usage:
            in_tok = int(getattr(usage, "prompt_token_count", 0) or 0)
            cand_tok = int(getattr(usage, "candidates_token_count", 0) or 0)
            reason_tok = int(getattr(usage, "thoughts_token_count", 0) or 0)
            cached_tok = int(getattr(usage, "cached_content_token_count", 0) or 0)
            out_tok = cand_tok + reason_tok
            tot_tok = int(getattr(usage, "total_token_count", 0) or (in_tok + out_tok))
            u_dict = {
                "usage_available": True,
                "input_tokens": in_tok,
                "cached_tokens": cached_tok,
                "output_tokens": out_tok,
                "reasoning_tokens": reason_tok,
                "total_tokens": tot_tok,
            }
        else:
            u_dict = {
                "usage_available": False,
                "input_tokens": 0,
                "cached_tokens": 0,
                "output_tokens": 0,
                "reasoning_tokens": 0,
                "total_tokens": 0,
            }
        return response.text, u_dict

    async def _call_anthropic(
        self,
        prompt: str,
        system_prompt: Optional[str],
        model_id: str = "claude-3-5-sonnet-20241022",
        temperature: float = 0.3,
        json_mode: bool = False,
    ) -> tuple[Optional[str], dict]:
        from anthropic import AsyncAnthropic
        client = AsyncAnthropic(api_key=self.anthropic_key)
        kwargs = {
            "model": model_id or PROVIDER_META["anthropic"]["default_model"],
            "max_tokens": 1024,
            "temperature": temperature,
            "messages": [{"role": "user", "content": prompt}],
        }
        if system_prompt:
            kwargs["system"] = system_prompt
        resp = await client.messages.create(**kwargs)
        usage = getattr(resp, "usage", None)
        if usage:
            uncached_in = int(getattr(usage, "input_tokens", 0) or 0)
            cache_read = int(getattr(usage, "cache_read_input_tokens", 0) or 0)
            cache_create = int(getattr(usage, "cache_creation_input_tokens", 0) or 0)
            in_tok = uncached_in + cache_read + cache_create
            out_tok = int(getattr(usage, "output_tokens", 0) or 0)
            u_dict = {
                "usage_available": True,
                "input_tokens": in_tok,
                "cached_tokens": cache_read,
                "output_tokens": out_tok,
                "reasoning_tokens": 0,
                "total_tokens": in_tok + out_tok,
            }
        else:
            u_dict = {
                "usage_available": False,
                "input_tokens": 0,
                "cached_tokens": 0,
                "output_tokens": 0,
                "reasoning_tokens": 0,
                "total_tokens": 0,
            }
        return resp.content[0].text, u_dict

    async def generate_completion_with_details(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        model_preference: Optional[str] = None,
        provider_preference: Optional[str] = None,
        temperature: float = 0.3,
        json_mode: bool = False,
    ) -> dict:
        """Generate completion and return text, resolved (provider, model_id), and split token usage."""
        key_map = {
            "openai": self.openai_key,
            "gemini": self.gemini_key,
            "anthropic": self.anthropic_key,
        }
        call_map = {
            "openai": self._call_openai,
            "gemini": self._call_gemini,
            "anthropic": self._call_anthropic,
        }

        primary_provider = normalize_provider(provider_preference, model_preference)
        ordered = self._provider_order(model_preference, provider_preference)
        cached = get_cached_valid_providers()

        if ordered and ordered[0] in cached and not cached[ordered[0]].get("is_valid"):
            valid_only = [p for p in ordered if cached.get(p, {}).get("is_valid")]
            if valid_only:
                ordered = valid_only

        for provider_name in ordered:
            if not key_map.get(provider_name):
                continue
            model_id = resolve_provider_model_id(provider_name, model_preference, primary_provider)
            try:
                text, usage = await call_map[provider_name](
                    prompt,
                    system_prompt,
                    model_id=model_id,
                    temperature=temperature,
                    json_mode=json_mode,
                )
                return {
                    "text": text,
                    "provider": provider_name,
                    "model_id": model_id,
                    "call_count": 1,
                    **usage,
                }
            except Exception as e:
                print(f"[LLMProvider] {provider_name} ({model_id}) generation failed: {e}")

        return {
            "text": None,
            "provider": primary_provider or "none",
            "model_id": resolve_provider_model_id(primary_provider, model_preference, primary_provider),
            "call_count": 0,
            "usage_available": False,
            "input_tokens": 0,
            "cached_tokens": 0,
            "output_tokens": 0,
            "reasoning_tokens": 0,
            "total_tokens": 0,
        }

    async def generate_completion_with_usage(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        model_preference: Optional[str] = None,
        provider_preference: Optional[str] = None,
    ) -> tuple[Optional[str], int]:
        """Generate completion and return (text, total_tokens) using selected & cached providers."""
        details = await self.generate_completion_with_details(
            prompt,
            system_prompt=system_prompt,
            model_preference=model_preference,
            provider_preference=provider_preference,
        )
        return details["text"], int(details["total_tokens"] or 0)

    async def generate_completion(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        model_preference: Optional[str] = None,
        provider_preference: Optional[str] = None,
    ) -> Optional[str]:
        text, _ = await self.generate_completion_with_usage(
            prompt,
            system_prompt,
            model_preference,
            provider_preference=provider_preference,
        )
        return text
