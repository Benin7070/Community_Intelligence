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
    ) -> tuple[Optional[str], int]:
        from openai import AsyncOpenAI
        client = AsyncOpenAI(api_key=self.openai_key)
        messages = []
        if system_prompt:
            messages.append({"role": "system", "content": system_prompt})
        messages.append({"role": "user", "content": prompt})
        resp = await client.chat.completions.create(
            model=model_id or PROVIDER_META["openai"]["default_model"],
            messages=messages,
            temperature=0.3
        )
        tokens = 0
        if getattr(resp, "usage", None):
            tokens = resp.usage.total_tokens or (
                (resp.usage.prompt_tokens or 0) + (resp.usage.completion_tokens or 0)
            )
        return resp.choices[0].message.content, int(tokens)

    async def _call_gemini(
        self,
        prompt: str,
        system_prompt: Optional[str],
        model_id: str = "gemini-2.0-flash",
    ) -> tuple[Optional[str], int]:
        from google import genai
        from google.genai import types
        import asyncio

        client = genai.Client(api_key=self.gemini_key)
        config_kwargs = {
            "tools": [{"google_search": {}}],
            "temperature": 0.3,
        }
        if system_prompt:
            config_kwargs["system_instruction"] = system_prompt
        config = types.GenerateContentConfig(**config_kwargs)

        response = await asyncio.to_thread(
            client.models.generate_content,
            model=model_id or PROVIDER_META["gemini"]["default_model"],
            contents=prompt,
            config=config
        )
        tokens = 0
        usage = getattr(response, "usage_metadata", None)
        if usage:
            tokens = usage.total_token_count or (
                (usage.prompt_token_count or 0)
                + (usage.candidates_token_count or 0)
                + (usage.thoughts_token_count or 0)
            )
        return response.text, int(tokens)

    async def _call_anthropic(
        self,
        prompt: str,
        system_prompt: Optional[str],
        model_id: str = "claude-3-5-sonnet-20241022",
    ) -> tuple[Optional[str], int]:
        from anthropic import AsyncAnthropic
        client = AsyncAnthropic(api_key=self.anthropic_key)
        kwargs = {
            "model": model_id or PROVIDER_META["anthropic"]["default_model"],
            "max_tokens": 1024,
            "messages": [{"role": "user", "content": prompt}],
        }
        if system_prompt:
            kwargs["system"] = system_prompt
        resp = await client.messages.create(**kwargs)
        tokens = 0
        if getattr(resp, "usage", None):
            tokens = (resp.usage.input_tokens or 0) + (resp.usage.output_tokens or 0)
        return resp.content[0].text, int(tokens)

    async def generate_completion_with_usage(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        model_preference: Optional[str] = None,
        provider_preference: Optional[str] = None,
    ) -> tuple[Optional[str], int]:
        """Generate completion and return (text, total_tokens) using selected & cached providers."""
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

        # Skip primary only if cached explicitly invalid/missing and valid fallbacks exist
        if ordered and ordered[0] in cached and not cached[ordered[0]].get("is_valid"):
            valid_only = [p for p in ordered if cached.get(p, {}).get("is_valid")]
            if valid_only:
                ordered = valid_only

        for provider_name in ordered:
            if not key_map.get(provider_name):
                continue
            model_id = resolve_provider_model_id(provider_name, model_preference, primary_provider)
            try:
                return await call_map[provider_name](prompt, system_prompt, model_id=model_id)
            except Exception as e:
                print(f"[LLMProvider] {provider_name} ({model_id}) generation failed: {e}")

        # If no external LLM API key is configured/succeeded, signal algorithmic synthesis
        return None, 0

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
