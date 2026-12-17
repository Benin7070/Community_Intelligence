import os
from typing import Any, Optional
from urllib.parse import urlparse
from config import settings
from services.llm_registry import (
    SUPPORTED_PROVIDERS,
    PROVIDER_META,
    get_cached_model_for_provider,
    get_cached_valid_providers,
    infer_provider_from_model,
    normalize_provider,
)


def _extract_domain(url: str) -> str:
    try:
        host = urlparse(url).netloc.lower()
        return host.removeprefix("www.")
    except Exception:
        return ""


def _normalize_citations(raw_items: list[dict[str, Any]], limit: int = 20) -> list[dict[str, str]]:
    """Deduplicate citation dicts by URL while preserving encounter order."""
    out: list[dict[str, str]] = []
    seen: set[str] = set()
    for item in raw_items:
        url = str(item.get("url") or "").strip()
        if not url or not (url.startswith("http://") or url.startswith("https://")):
            continue
        norm_url = url.rstrip("/")
        if norm_url in seen:
            continue
        seen.add(norm_url)
        domain = str(item.get("domain") or "").strip() or _extract_domain(url)
        title = str(item.get("title") or "").strip() or domain or url
        out.append({"title": title, "url": url, "domain": domain})
        if len(out) >= limit:
            break
    return out


def _empty_usage(
    *,
    web_search_enabled: bool = False,
    web_search_used: bool = False,
    citations: Optional[list[dict[str, str]]] = None,
    search_queries: Optional[list[str]] = None,
) -> dict[str, Any]:
    return {
        "usage_available": False,
        "input_tokens": 0,
        "cached_tokens": 0,
        "output_tokens": 0,
        "reasoning_tokens": 0,
        "total_tokens": 0,
        "web_search_enabled": web_search_enabled,
        "web_search_used": web_search_used,
        "citations": citations or [],
        "search_queries": search_queries or [],
    }


def _supports_openai_temperature(model_id: str) -> bool:
    low = (model_id or "").lower()
    return not (
        low.startswith("o1")
        or low.startswith("o3")
        or low.startswith("o4")
        or low.startswith("gpt-5")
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
        web_search: bool = False,
    ) -> tuple[Optional[str], dict]:
        from openai import AsyncOpenAI
        client = AsyncOpenAI(api_key=self.openai_key)
        resolved_model = model_id or PROVIDER_META["openai"]["default_model"]

        # Prefer Responses API with live web_search when requested and not in JSON extraction mode.
        if web_search and not json_mode:
            resp_kwargs: dict[str, Any] = {
                "model": resolved_model,
                "input": prompt,
                "tools": [{"type": "web_search"}],
            }
            if system_prompt:
                resp_kwargs["instructions"] = system_prompt
            if _supports_openai_temperature(resolved_model):
                resp_kwargs["temperature"] = temperature
            try:
                try:
                    resp = await client.responses.create(**resp_kwargs)
                except Exception as first_err:
                    # Some OpenAI reasoning/custom snapshots reject temperature even when name omits o1/o3/gpt-5
                    if "temperature" in resp_kwargs and "temperature" in str(first_err).lower():
                        retry_kwargs = dict(resp_kwargs)
                        retry_kwargs.pop("temperature", None)
                        resp = await client.responses.create(**retry_kwargs)
                    else:
                        raise

                text = getattr(resp, "output_text", None) or ""
                text_fallback_parts: list[str] = []
                raw_citations: list[dict[str, Any]] = []
                search_queries: list[str] = []
                web_search_used = False

                for item in getattr(resp, "output", None) or []:
                    itype = getattr(item, "type", None)
                    if itype == "web_search_call":
                        web_search_used = True
                        action = getattr(item, "action", None)
                        q = getattr(action, "query", None) if action else None
                        if isinstance(q, str) and q.strip() and q not in search_queries:
                            search_queries.append(q.strip())
                        for qq in (getattr(action, "queries", None) or [] if action else []):
                            if isinstance(qq, str) and qq.strip() and qq not in search_queries:
                                search_queries.append(qq.strip())
                    for part in getattr(item, "content", None) or []:
                        ptext = getattr(part, "text", None)
                        if ptext:
                            text_fallback_parts.append(ptext)
                        for ann in getattr(part, "annotations", None) or []:
                            url = getattr(ann, "url", None)
                            if url:
                                raw_citations.append({
                                    "url": url,
                                    "title": getattr(ann, "title", "") or "",
                                })

                if not text and text_fallback_parts:
                    text = "\n\n".join(text_fallback_parts)

                citations = _normalize_citations(raw_citations)
                if citations:
                    web_search_used = True

                usage = getattr(resp, "usage", None)
                if usage:
                    in_tok = int(getattr(usage, "input_tokens", 0) or 0)
                    out_tok = int(getattr(usage, "output_tokens", 0) or 0)
                    in_det = getattr(usage, "input_tokens_details", None)
                    out_det = getattr(usage, "output_tokens_details", None)
                    cached_tok = int(getattr(in_det, "cached_tokens", 0) or 0) if in_det else 0
                    reason_tok = int(getattr(out_det, "reasoning_tokens", 0) or 0) if out_det else 0
                    tot_tok = int(getattr(usage, "total_tokens", 0) or (in_tok + out_tok))
                    u_dict = {
                        "usage_available": True,
                        "input_tokens": in_tok,
                        "cached_tokens": cached_tok,
                        "output_tokens": out_tok,
                        "reasoning_tokens": reason_tok,
                        "total_tokens": tot_tok,
                        "web_search_enabled": True,
                        "web_search_used": web_search_used,
                        "citations": citations,
                        "search_queries": search_queries,
                    }
                else:
                    u_dict = _empty_usage(
                        web_search_enabled=True,
                        web_search_used=web_search_used,
                        citations=citations,
                        search_queries=search_queries,
                    )
                return text, u_dict
            except Exception as resp_err:
                print(f"[LLMProvider] openai responses web_search fallback for {resolved_model}: {resp_err}")

        messages = []
        if system_prompt:
            messages.append({"role": "system", "content": system_prompt})
        messages.append({"role": "user", "content": prompt})
        kwargs: dict[str, Any] = {
            "model": resolved_model,
            "messages": messages,
        }
        if _supports_openai_temperature(resolved_model):
            kwargs["temperature"] = temperature
        if json_mode:
            kwargs["response_format"] = {"type": "json_object"}
        try:
            resp = await client.chat.completions.create(**kwargs)
        except Exception as err:
            if "temperature" in kwargs and "temperature" in str(err).lower():
                kwargs.pop("temperature", None)
                resp = await client.chat.completions.create(**kwargs)
            else:
                raise

        msg = resp.choices[0].message
        raw_citations = []
        for ann in getattr(msg, "annotations", None) or []:
            url_cit = getattr(ann, "url_citation", None)
            if url_cit and getattr(url_cit, "url", None):
                raw_citations.append({
                    "url": getattr(url_cit, "url", ""),
                    "title": getattr(url_cit, "title", "") or "",
                })
            elif getattr(ann, "url", None):
                raw_citations.append({
                    "url": getattr(ann, "url", ""),
                    "title": getattr(ann, "title", "") or "",
                })
        citations = _normalize_citations(raw_citations)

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
                "web_search_enabled": False,
                "web_search_used": bool(citations),
                "citations": citations,
                "search_queries": [],
            }
        else:
            u_dict = _empty_usage(
                web_search_enabled=False,
                web_search_used=bool(citations),
                citations=citations,
            )
        return msg.content, u_dict

    async def _call_gemini(
        self,
        prompt: str,
        system_prompt: Optional[str],
        model_id: str = "gemini-2.0-flash",
        temperature: float = 0.3,
        json_mode: bool = False,
        web_search: bool = False,
    ) -> tuple[Optional[str], dict]:
        from google import genai
        from google.genai import types
        import asyncio

        client = genai.Client(api_key=self.gemini_key)
        resolved_model = model_id or PROVIDER_META["gemini"]["default_model"]
        search_requested = bool(web_search and not json_mode)

        def _build_config(enable_search: bool) -> types.GenerateContentConfig:
            cfg: dict[str, Any] = {"temperature": temperature}
            if json_mode:
                cfg["response_mime_type"] = "application/json"
            elif enable_search:
                cfg["tools"] = [{"google_search": {}}]
            if system_prompt:
                cfg["system_instruction"] = system_prompt
            return types.GenerateContentConfig(**cfg)

        search_enabled = search_requested
        try:
            response = await asyncio.to_thread(
                client.models.generate_content,
                model=resolved_model,
                contents=prompt,
                config=_build_config(search_requested),
            )
        except Exception as err:
            if search_requested:
                print(f"[LLMProvider] gemini google_search fallback for {resolved_model}: {err}")
                search_enabled = False
                response = await asyncio.to_thread(
                    client.models.generate_content,
                    model=resolved_model,
                    contents=prompt,
                    config=_build_config(False),
                )
            else:
                raise

        raw_citations: list[dict[str, Any]] = []
        search_queries: list[str] = []
        cands = getattr(response, "candidates", None) or []
        if cands:
            gm = getattr(cands[0], "grounding_metadata", None)
            if gm:
                for q in getattr(gm, "web_search_queries", None) or []:
                    if isinstance(q, str) and q.strip() and q not in search_queries:
                        search_queries.append(q.strip())
                for ch in getattr(gm, "grounding_chunks", None) or []:
                    web = getattr(ch, "web", None)
                    if web and getattr(web, "uri", None):
                        raw_citations.append({
                            "url": getattr(web, "uri", ""),
                            "title": getattr(web, "title", "") or "",
                            "domain": getattr(web, "domain", "") or "",
                        })
            cm = getattr(cands[0], "citation_metadata", None)
            if cm:
                for cit in getattr(cm, "citations", None) or []:
                    if getattr(cit, "uri", None):
                        raw_citations.append({
                            "url": getattr(cit, "uri", ""),
                            "title": getattr(cit, "title", "") or "",
                        })

        citations = _normalize_citations(raw_citations)
        web_search_used = bool(citations or search_queries)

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
                "web_search_enabled": search_enabled,
                "web_search_used": web_search_used,
                "citations": citations,
                "search_queries": search_queries,
            }
        else:
            u_dict = _empty_usage(
                web_search_enabled=search_enabled,
                web_search_used=web_search_used,
                citations=citations,
                search_queries=search_queries,
            )
        return response.text, u_dict

    async def _call_anthropic(
        self,
        prompt: str,
        system_prompt: Optional[str],
        model_id: str = "claude-3-5-sonnet-20241022",
        temperature: float = 0.3,
        json_mode: bool = False,
        web_search: bool = False,
    ) -> tuple[Optional[str], dict]:
        from anthropic import AsyncAnthropic
        client = AsyncAnthropic(api_key=self.anthropic_key)
        resolved_model = model_id or PROVIDER_META["anthropic"]["default_model"]
        search_requested = bool(web_search and not json_mode)

        base_kwargs: dict[str, Any] = {
            "model": resolved_model,
            "max_tokens": 4096,
            "temperature": temperature,
            "messages": [{"role": "user", "content": prompt}],
        }
        if system_prompt:
            base_kwargs["system"] = system_prompt

        search_enabled = search_requested
        if search_requested:
            try:
                resp = await client.messages.create(
                    **base_kwargs,
                    tools=[{"type": "web_search_20250305", "name": "web_search", "max_uses": 5}],
                )
            except Exception as err:
                print(f"[LLMProvider] anthropic web_search fallback for {resolved_model}: {err}")
                search_enabled = False
                resp = await client.messages.create(**base_kwargs)
        else:
            resp = await client.messages.create(**base_kwargs)

        text_chunks: list[str] = []
        saw_tool_since_text = False
        raw_citations: list[dict[str, Any]] = []
        search_queries: list[str] = []
        web_search_used = False

        for block in getattr(resp, "content", None) or []:
            btype = getattr(block, "type", None)
            if btype == "text" or (btype is None and hasattr(block, "text")):
                btext = getattr(block, "text", "") or ""
                if btext:
                    if (
                        text_chunks
                        and saw_tool_since_text
                        and not text_chunks[-1].endswith("\n")
                        and not btext.startswith("\n")
                    ):
                        text_chunks.append("\n\n")
                    text_chunks.append(btext)
                    saw_tool_since_text = False
                for cit in getattr(block, "citations", None) or []:
                    if getattr(cit, "url", None):
                        raw_citations.append({
                            "url": getattr(cit, "url", ""),
                            "title": getattr(cit, "title", "") or "",
                        })
            elif btype in ("server_tool_use", "web_search_tool_result"):
                saw_tool_since_text = True
                if btype == "server_tool_use" and getattr(block, "name", "") == "web_search":
                    web_search_used = True
                    inp = getattr(block, "input", None)
                    if isinstance(inp, dict) and isinstance(inp.get("query"), str):
                        q = inp["query"].strip()
                        if q and q not in search_queries:
                            search_queries.append(q)
                elif btype == "web_search_tool_result":
                    web_search_used = True
                    for res in getattr(block, "content", None) or []:
                        if getattr(res, "url", None):
                            raw_citations.append({
                                "url": getattr(res, "url", ""),
                                "title": getattr(res, "title", "") or "",
                            })

        text = "".join(text_chunks)
        citations = _normalize_citations(raw_citations)
        if citations:
            web_search_used = True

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
                "web_search_enabled": search_enabled,
                "web_search_used": web_search_used,
                "citations": citations,
                "search_queries": search_queries,
            }
        else:
            u_dict = _empty_usage(
                web_search_enabled=search_enabled,
                web_search_used=web_search_used,
                citations=citations,
                search_queries=search_queries,
            )
        return text, u_dict

    async def generate_completion_with_details(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        model_preference: Optional[str] = None,
        provider_preference: Optional[str] = None,
        temperature: float = 0.3,
        json_mode: bool = False,
        web_search: bool = False,
    ) -> dict:
        """Generate completion and return text, resolved (provider, model_id), split token usage, and web citations."""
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
                    web_search=web_search,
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
            **_empty_usage(web_search_enabled=web_search),
        }

    async def generate_completion_with_usage(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        model_preference: Optional[str] = None,
        provider_preference: Optional[str] = None,
        web_search: bool = False,
    ) -> tuple[Optional[str], int]:
        """Generate completion and return (text, total_tokens) using selected & cached providers."""
        details = await self.generate_completion_with_details(
            prompt,
            system_prompt=system_prompt,
            model_preference=model_preference,
            provider_preference=provider_preference,
            web_search=web_search,
        )
        return details["text"], int(details["total_tokens"] or 0)

    async def generate_completion(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        model_preference: Optional[str] = None,
        provider_preference: Optional[str] = None,
        web_search: bool = False,
    ) -> Optional[str]:
        text, _ = await self.generate_completion_with_usage(
            prompt,
            system_prompt,
            model_preference,
            provider_preference=provider_preference,
            web_search=web_search,
        )
        return text
