import os
from typing import Optional
from config import settings


class LLMProvider:
    def __init__(self):
        self.openai_key = os.getenv("OPENAI_API_KEY", settings.OPENAI_API_KEY)
        self.gemini_key = os.getenv("GEMINI_API_KEY", settings.GEMINI_API_KEY)
        self.anthropic_key = os.getenv("ANTHROPIC_API_KEY", settings.ANTHROPIC_API_KEY)

    def _provider_order(self, model_preference: Optional[str]) -> list[str]:
        """Resolve preferred provider first, then configured fallbacks."""
        all_providers = ["openai", "gemini", "anthropic"]
        preferred = None
        if model_preference:
            pref = model_preference.lower()
            if "gpt" in pref or "openai" in pref:
                preferred = "openai"
            elif "gemini" in pref:
                preferred = "gemini"
            elif "claude" in pref or "anthropic" in pref:
                preferred = "anthropic"

        if preferred:
            return [preferred] + [p for p in all_providers if p != preferred]
        return all_providers

    async def _call_openai(self, prompt: str, system_prompt: Optional[str]) -> tuple[Optional[str], int]:
        from openai import AsyncOpenAI
        client = AsyncOpenAI(api_key=self.openai_key)
        messages = []
        if system_prompt:
            messages.append({"role": "system", "content": system_prompt})
        messages.append({"role": "user", "content": prompt})
        resp = await client.chat.completions.create(
            model="gpt-4o-mini",
            messages=messages,
            temperature=0.3
        )
        tokens = 0
        if getattr(resp, "usage", None):
            tokens = resp.usage.total_tokens or (
                (resp.usage.prompt_tokens or 0) + (resp.usage.completion_tokens or 0)
            )
        return resp.choices[0].message.content, int(tokens)

    async def _call_gemini(self, prompt: str, system_prompt: Optional[str]) -> tuple[Optional[str], int]:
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
            model="gemini-2.0-flash",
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

    async def _call_anthropic(self, prompt: str, system_prompt: Optional[str]) -> tuple[Optional[str], int]:
        from anthropic import AsyncAnthropic
        client = AsyncAnthropic(api_key=self.anthropic_key)
        kwargs = {
            "model": "claude-3-5-sonnet-20241022",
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
        model_preference: Optional[str] = None
    ) -> tuple[Optional[str], int]:
        """Generate completion and return (text, total_tokens) from the active provider."""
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

        for provider_name in self._provider_order(model_preference):
            if not key_map[provider_name]:
                continue
            try:
                return await call_map[provider_name](prompt, system_prompt)
            except Exception as e:
                print(f"[LLMProvider] {provider_name} generation failed: {e}")

        # If no external LLM API key is configured/succeeded, signal algorithmic synthesis
        return None, 0

    async def generate_completion(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        model_preference: Optional[str] = None
    ) -> Optional[str]:
        text, _ = await self.generate_completion_with_usage(prompt, system_prompt, model_preference)
        return text
