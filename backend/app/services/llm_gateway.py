"""
Kavach Control Plane — Unified Multi-Provider LLM Gateway
Supports Groq, OpenRouter, Google Gemini, and local Ollama with:
- Deterministic priority & persisted SuperAdmin routing overrides
- Real HTTP inference calls & OpenAI-compatible function/tool calling
- Live provider probing (latency, status, available models, exact errors)
- Zero fake responses when providers fail or keys are missing
"""

import json
import logging
import os
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings

logger = logging.getLogger("kavach.llm_gateway")


def _mask_secret(secret: Optional[str]) -> Optional[str]:
    if not secret or len(secret.strip()) < 8:
        return None
    s = secret.strip()
    return f"{s[:8]}••••{s[-4:]}"


class LLMGateway:
    """Authoritative backend multi-provider LLM client & router."""

    ROUTING_CATEGORY = "ai_routing"

    def _load_env_config(self) -> Dict[str, Any]:
        settings = get_settings()
        return {
            "primary_provider": (os.getenv("AI_PRIMARY_PROVIDER") or getattr(settings, "ai_primary_provider", "auto") or "auto").lower(),
            "groq_api_key": os.getenv("GROQ_API_KEY") or getattr(settings, "groq_api_key", None),
            "groq_base_url": (os.getenv("GROQ_BASE_URL") or getattr(settings, "groq_base_url", "https://api.groq.com/openai/v1")).rstrip("/"),
            "groq_model": os.getenv("GROQ_MODEL") or getattr(settings, "groq_model", "openai/gpt-oss-120b"),
            "openrouter_api_key": os.getenv("OPENROUTER_API_KEY") or getattr(settings, "openrouter_api_key", None),
            "openrouter_base_url": (os.getenv("OPENROUTER_BASE_URL") or getattr(settings, "openrouter_base_url", "https://openrouter.ai/api/v1")).rstrip("/"),
            "openrouter_model": os.getenv("OPENROUTER_MODEL") or getattr(settings, "openrouter_model", "openrouter/free"),
            "gemini_api_key": os.getenv("GEMINI_API_KEY") or getattr(settings, "gemini_api_key", None),
            "gemini_model": os.getenv("GEMINI_MODEL") or getattr(settings, "gemini_model", "gemini-2.5-flash-lite"),
            "ollama_base_url": (os.getenv("OLLAMA_BASE_URL") or getattr(settings, "ollama_base_url", "http://localhost:11434")).rstrip("/"),
            "ollama_model": os.getenv("LLM_MODEL") or getattr(settings, "llm_model", "llama3.2"),
        }

    async def get_routing_config(self, db: Optional[AsyncSession] = None) -> Dict[str, Any]:
        cfg = self._load_env_config()
        if db is not None:
            try:
                from app.models.code_audit_models import CodeSecurityConfig
                row = (
                    await db.execute(select(CodeSecurityConfig).where(CodeSecurityConfig.category == self.ROUTING_CATEGORY))
                ).scalar_one_or_none()
                if row and isinstance(row.settings_json, dict):
                    for k in ("primary_provider", "groq_model", "openrouter_model", "gemini_model", "ollama_model"):
                        if row.settings_json.get(k):
                            cfg[k] = row.settings_json[k]
            except Exception as exc:
                logger.debug(f"Could not read persisted ai_routing config: {exc}")
        return cfg

    async def save_routing_config(
        self,
        db: AsyncSession,
        updates: Dict[str, Any],
    ) -> Dict[str, Any]:
        from app.models.code_audit_models import CodeSecurityConfig

        row = (
            await db.execute(select(CodeSecurityConfig).where(CodeSecurityConfig.category == self.ROUTING_CATEGORY))
        ).scalar_one_or_none()
        allowed = {}
        for k in ("primary_provider", "groq_model", "openrouter_model", "gemini_model", "ollama_model"):
            if k in updates and updates[k] is not None:
                allowed[k] = str(updates[k]).strip()

        now = datetime.now(timezone.utc)
        if not row:
            row = CodeSecurityConfig(
                id=uuid.uuid4(),
                category=self.ROUTING_CATEGORY,
                provider="MULTI_LLM",
                status="CONFIGURED",
                settings_json=allowed,
                last_tested_at=now,
            )
            db.add(row)
        else:
            merged = dict(row.settings_json or {})
            merged.update(allowed)
            row.settings_json = merged
            row.status = "CONFIGURED"
            row.last_tested_at = now
        await db.commit()
        return await self.get_routing_config(db)

    def _ordered_providers(self, cfg: Dict[str, Any], preferred: Optional[str] = None) -> List[str]:
        base_order = ["groq", "openrouter", "gemini", "ollama"]
        chosen = (preferred or cfg.get("primary_provider") or "auto").lower()
        if chosen in base_order:
            return [chosen] + [p for p in base_order if p != chosen]
        return base_order

    async def probe_providers(self, db: Optional[AsyncSession] = None) -> Dict[str, Any]:
        """Probes real live connectivity and model availability across Groq, OpenRouter, Gemini, and Ollama."""
        cfg = await self.get_routing_config(db)
        results: List[Dict[str, Any]] = []

        async with httpx.AsyncClient(timeout=8.0) as client:
            # 1. Groq Probe
            g_key = cfg.get("groq_api_key")
            if not g_key:
                results.append({
                    "provider": "groq",
                    "label": "Groq Cloud Inference",
                    "status": "NOT CONFIGURED",
                    "configured": False,
                    "base_url": cfg["groq_base_url"],
                    "active_model": cfg["groq_model"],
                    "masked_key": None,
                    "latency_ms": None,
                    "models": [],
                    "error": "GROQ_API_KEY is not configured.",
                })
            else:
                t0 = time.perf_counter()
                try:
                    resp = await client.get(
                        f"{cfg['groq_base_url']}/models",
                        headers={"Authorization": f"Bearer {g_key}", "User-Agent": "Kavach/1.0"},
                    )
                    lat = round((time.perf_counter() - t0) * 1000.0, 1)
                    if resp.status_code == 200:
                        models = [m.get("id") for m in resp.json().get("data", []) if m.get("id")]
                        results.append({
                            "provider": "groq",
                            "label": "Groq Cloud Inference",
                            "status": "OPERATIONAL",
                            "configured": True,
                            "base_url": cfg["groq_base_url"],
                            "active_model": cfg["groq_model"],
                            "masked_key": _mask_secret(g_key),
                            "latency_ms": lat,
                            "models_count": len(models),
                            "models": models[:40],
                            "error": None,
                        })
                    else:
                        results.append({
                            "provider": "groq",
                            "label": "Groq Cloud Inference",
                            "status": "AUTH FAILED" if resp.status_code in (401, 403) else "DEGRADED",
                            "configured": True,
                            "base_url": cfg["groq_base_url"],
                            "active_model": cfg["groq_model"],
                            "masked_key": _mask_secret(g_key),
                            "latency_ms": lat,
                            "models": [],
                            "error": f"HTTP {resp.status_code}: {resp.text[:160]}",
                        })
                except Exception as exc:
                    results.append({
                        "provider": "groq",
                        "label": "Groq Cloud Inference",
                        "status": "UNREACHABLE",
                        "configured": True,
                        "base_url": cfg["groq_base_url"],
                        "active_model": cfg["groq_model"],
                        "masked_key": _mask_secret(g_key),
                        "latency_ms": round((time.perf_counter() - t0) * 1000.0, 1),
                        "models": [],
                        "error": str(exc),
                    })

            # 2. OpenRouter Probe
            or_key = cfg.get("openrouter_api_key")
            if not or_key:
                results.append({
                    "provider": "openrouter",
                    "label": "OpenRouter Multi-Model Gateway",
                    "status": "NOT CONFIGURED",
                    "configured": False,
                    "base_url": cfg["openrouter_base_url"],
                    "active_model": cfg["openrouter_model"],
                    "masked_key": None,
                    "latency_ms": None,
                    "models": [],
                    "error": "OPENROUTER_API_KEY is not configured.",
                })
            else:
                t0 = time.perf_counter()
                try:
                    resp = await client.get(
                        f"{cfg['openrouter_base_url']}/models",
                        headers={"Authorization": f"Bearer {or_key}", "User-Agent": "Kavach/1.0"},
                    )
                    lat = round((time.perf_counter() - t0) * 1000.0, 1)
                    if resp.status_code == 200:
                        all_models = [m.get("id") for m in resp.json().get("data", []) if m.get("id")]
                        curated = [
                            m for m in all_models
                            if any(tok in m for tok in ("openrouter/free", "gemini", "claude", "gpt-", "llama", "qwen", "deepseek"))
                        ]
                        results.append({
                            "provider": "openrouter",
                            "label": "OpenRouter Multi-Model Gateway",
                            "status": "OPERATIONAL",
                            "configured": True,
                            "base_url": cfg["openrouter_base_url"],
                            "active_model": cfg["openrouter_model"],
                            "masked_key": _mask_secret(or_key),
                            "latency_ms": lat,
                            "models_count": len(all_models),
                            "models": (["openrouter/free"] + [m for m in curated if m != "openrouter/free"])[:40],
                            "error": None,
                        })
                    else:
                        results.append({
                            "provider": "openrouter",
                            "label": "OpenRouter Multi-Model Gateway",
                            "status": "AUTH FAILED" if resp.status_code in (401, 403) else "DEGRADED",
                            "configured": True,
                            "base_url": cfg["openrouter_base_url"],
                            "active_model": cfg["openrouter_model"],
                            "masked_key": _mask_secret(or_key),
                            "latency_ms": lat,
                            "models": [],
                            "error": f"HTTP {resp.status_code}: {resp.text[:160]}",
                        })
                except Exception as exc:
                    results.append({
                        "provider": "openrouter",
                        "label": "OpenRouter Multi-Model Gateway",
                        "status": "UNREACHABLE",
                        "configured": True,
                        "base_url": cfg["openrouter_base_url"],
                        "active_model": cfg["openrouter_model"],
                        "masked_key": _mask_secret(or_key),
                        "latency_ms": round((time.perf_counter() - t0) * 1000.0, 1),
                        "models": [],
                        "error": str(exc),
                    })

            # 3. Google Gemini Probe
            gem_key = cfg.get("gemini_api_key")
            if not gem_key or gem_key.startswith("dummy"):
                results.append({
                    "provider": "gemini",
                    "label": "Google Gemini",
                    "status": "NOT CONFIGURED",
                    "configured": False,
                    "base_url": "https://generativelanguage.googleapis.com/v1beta",
                    "active_model": cfg["gemini_model"],
                    "masked_key": None,
                    "latency_ms": None,
                    "models": [],
                    "error": "GEMINI_API_KEY is not configured.",
                })
            else:
                t0 = time.perf_counter()
                try:
                    resp = await client.get(
                        "https://generativelanguage.googleapis.com/v1beta/models",
                        params={"key": gem_key},
                    )
                    lat = round((time.perf_counter() - t0) * 1000.0, 1)
                    if resp.status_code == 200:
                        models = [
                            m.get("name", "").replace("models/", "")
                            for m in resp.json().get("models", [])
                            if m.get("name")
                        ]
                        results.append({
                            "provider": "gemini",
                            "label": "Google Gemini",
                            "status": "OPERATIONAL",
                            "configured": True,
                            "base_url": "https://generativelanguage.googleapis.com/v1beta",
                            "active_model": cfg["gemini_model"],
                            "masked_key": _mask_secret(gem_key),
                            "latency_ms": lat,
                            "models_count": len(models),
                            "models": models[:30],
                            "error": None,
                        })
                    else:
                        results.append({
                            "provider": "gemini",
                            "label": "Google Gemini",
                            "status": "AUTH FAILED" if resp.status_code in (400, 401, 403) else "DEGRADED",
                            "configured": True,
                            "base_url": "https://generativelanguage.googleapis.com/v1beta",
                            "active_model": cfg["gemini_model"],
                            "masked_key": _mask_secret(gem_key),
                            "latency_ms": lat,
                            "models": ["gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-2.0-flash"],
                            "error": f"HTTP {resp.status_code}: API key rejected by Gemini endpoint (check AI Studio key format AIza...)",
                        })
                except Exception as exc:
                    results.append({
                        "provider": "gemini",
                        "label": "Google Gemini",
                        "status": "UNREACHABLE",
                        "configured": True,
                        "base_url": "https://generativelanguage.googleapis.com/v1beta",
                        "active_model": cfg["gemini_model"],
                        "masked_key": _mask_secret(gem_key),
                        "latency_ms": round((time.perf_counter() - t0) * 1000.0, 1),
                        "models": [],
                        "error": str(exc),
                    })

            # 4. Ollama Local Probe
            t0 = time.perf_counter()
            try:
                resp = await client.get(f"{cfg['ollama_base_url']}/api/tags")
                lat = round((time.perf_counter() - t0) * 1000.0, 1)
                if resp.status_code == 200:
                    models = [m.get("name") for m in resp.json().get("models", []) if m.get("name")]
                    results.append({
                        "provider": "ollama",
                        "label": "Ollama Local Runtime",
                        "status": "OPERATIONAL",
                        "configured": True,
                        "base_url": cfg["ollama_base_url"],
                        "active_model": cfg["ollama_model"],
                        "masked_key": "local-socket",
                        "latency_ms": lat,
                        "models_count": len(models),
                        "models": models,
                        "error": None,
                    })
                else:
                    results.append({
                        "provider": "ollama",
                        "label": "Ollama Local Runtime",
                        "status": "OFFLINE",
                        "configured": False,
                        "base_url": cfg["ollama_base_url"],
                        "active_model": cfg["ollama_model"],
                        "masked_key": None,
                        "latency_ms": lat,
                        "models": [],
                        "error": f"HTTP {resp.status_code}",
                    })
            except Exception:
                results.append({
                    "provider": "ollama",
                    "label": "Ollama Local Runtime",
                    "status": "NOT RUNNING",
                    "configured": False,
                    "base_url": cfg["ollama_base_url"],
                    "active_model": cfg["ollama_model"],
                    "masked_key": None,
                    "latency_ms": None,
                    "models": [],
                    "error": "No local Ollama daemon listening on configured port.",
                })

        return {
            "routing": {
                "primary_provider": cfg["primary_provider"],
                "groq_model": cfg["groq_model"],
                "openrouter_model": cfg["openrouter_model"],
                "gemini_model": cfg["gemini_model"],
                "ollama_model": cfg["ollama_model"],
            },
            "providers": results,
            "checked_at": datetime.now(timezone.utc).isoformat(),
        }

    async def _call_openai_compat(
        self,
        *,
        provider: str,
        base_url: str,
        api_key: str,
        model: str,
        messages: List[Dict[str, Any]],
        tools: Optional[List[Dict[str, Any]]] = None,
        json_mode: bool = False,
        temperature: float = 0.15,
        max_tokens: int = 2048,
        extra_headers: Optional[Dict[str, str]] = None,
    ) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if tools:
            payload["tools"] = tools
            payload["tool_choice"] = "auto"
        elif json_mode:
            payload["response_format"] = {"type": "json_object"}

        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "User-Agent": "Kavach-Control-Plane/2.0",
            **(extra_headers or {}),
        }

        t0 = time.perf_counter()
        async with httpx.AsyncClient(timeout=40.0) as client:
            resp = await client.post(f"{base_url}/chat/completions", headers=headers, json=payload)
        lat = round((time.perf_counter() - t0) * 1000.0, 1)

        if resp.status_code != 200:
            raise RuntimeError(f"{provider} HTTP {resp.status_code}: {resp.text[:250]}")

        data = resp.json()
        choices = data.get("choices") or []
        if not choices:
            raise RuntimeError(f"{provider} returned empty choices list")

        msg = choices[0].get("message") or {}
        raw_tc = msg.get("tool_calls") or []
        parsed_tools: List[Dict[str, Any]] = []
        for tc in raw_tc:
            fn = tc.get("function") or {}
            args_raw = fn.get("arguments") or "{}"
            try:
                args = json.loads(args_raw) if isinstance(args_raw, str) else args_raw
            except Exception:
                args = {"raw": args_raw}
            parsed_tools.append({
                "id": tc.get("id") or f"call_{uuid.uuid4().hex[:8]}",
                "name": fn.get("name"),
                "arguments": args,
            })

        return {
            "provider": provider,
            "model": data.get("model") or model,
            "content": msg.get("content") or "",
            "reasoning": msg.get("reasoning") or msg.get("reasoning_content") or "",
            "tool_calls": parsed_tools,
            "usage": data.get("usage") or {},
            "latency_ms": lat,
        }

    async def _call_gemini(
        self,
        *,
        api_key: str,
        model: str,
        messages: List[Dict[str, Any]],
        json_mode: bool = False,
        temperature: float = 0.15,
        max_tokens: int = 2048,
    ) -> Dict[str, Any]:
        sys_parts: List[str] = []
        contents: List[Dict[str, Any]] = []
        for m in messages:
            role = m.get("role", "user")
            text = str(m.get("content") or "")
            if role == "system":
                if text:
                    sys_parts.append(text)
                continue
            gem_role = "model" if role == "assistant" else "user"
            if text:
                contents.append({"role": gem_role, "parts": [{"text": text}]})

        if not contents:
            contents = [{"role": "user", "parts": [{"text": "Proceed."}]}]

        payload: Dict[str, Any] = {
            "contents": contents,
            "generationConfig": {
                "temperature": temperature,
                "maxOutputTokens": max_tokens,
            },
        }
        if sys_parts:
            payload["systemInstruction"] = {"parts": [{"text": "\n\n".join(sys_parts)}]}
        if json_mode:
            payload["generationConfig"]["responseMimeType"] = "application/json"

        t0 = time.perf_counter()
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                params={"key": api_key},
                headers={"Content-Type": "application/json"},
                json=payload,
            )
        lat = round((time.perf_counter() - t0) * 1000.0, 1)

        if resp.status_code != 200:
            raise RuntimeError(f"gemini HTTP {resp.status_code}: {resp.text[:250]}")

        data = resp.json()
        parts = data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
        text_out = "".join(p.get("text", "") for p in parts if isinstance(p, dict))
        return {
            "provider": "gemini",
            "model": model,
            "content": text_out,
            "tool_calls": [],
            "usage": data.get("usageMetadata") or {},
            "latency_ms": lat,
        }

    async def chat_completion(
        self,
        messages: List[Dict[str, Any]],
        *,
        tools: Optional[List[Dict[str, Any]]] = None,
        json_mode: bool = False,
        preferred_provider: Optional[str] = None,
        model_override: Optional[str] = None,
        temperature: float = 0.15,
        max_tokens: int = 2048,
        db: Optional[AsyncSession] = None,
        strict_provider: bool = False,
    ) -> Dict[str, Any]:
        """
        Routes chat completion across configured providers with resilient failover.
        When `strict_provider=True`, only the specified `preferred_provider` is tested (no silent fallback).
        """
        cfg = await self.get_routing_config(db)
        order = (
            [preferred_provider.lower()]
            if strict_provider and preferred_provider
            else self._ordered_providers(cfg, preferred_provider)
        )
        attempts: List[Dict[str, Any]] = []

        for prov in order:
            try:
                if prov == "groq":
                    key = cfg.get("groq_api_key")
                    if not key:
                        attempts.append({"provider": "groq", "error": "GROQ_API_KEY not configured"})
                        continue
                    mdl = model_override if (preferred_provider == "groq" and model_override) else cfg["groq_model"]
                    res = await self._call_openai_compat(
                        provider="groq",
                        base_url=cfg["groq_base_url"],
                        api_key=key,
                        model=mdl,
                        messages=messages,
                        tools=tools,
                        json_mode=json_mode,
                        temperature=temperature,
                        max_tokens=max_tokens,
                    )
                    res["attempts"] = attempts
                    return res

                if prov == "openrouter":
                    key = cfg.get("openrouter_api_key")
                    if not key:
                        attempts.append({"provider": "openrouter", "error": "OPENROUTER_API_KEY not configured"})
                        continue
                    mdl = model_override if (preferred_provider == "openrouter" and model_override) else cfg["openrouter_model"]
                    res = await self._call_openai_compat(
                        provider="openrouter",
                        base_url=cfg["openrouter_base_url"],
                        api_key=key,
                        model=mdl,
                        messages=messages,
                        tools=tools,
                        json_mode=json_mode,
                        temperature=temperature,
                        max_tokens=max_tokens,
                        extra_headers={"HTTP-Referer": "https://kavachsecurity.me", "X-Title": "Kavach Security"},
                    )
                    res["attempts"] = attempts
                    return res

                if prov == "gemini":
                    key = cfg.get("gemini_api_key")
                    if not key or key.startswith("dummy"):
                        attempts.append({"provider": "gemini", "error": "GEMINI_API_KEY not configured"})
                        continue
                    mdl = model_override if (preferred_provider == "gemini" and model_override) else cfg["gemini_model"]
                    res = await self._call_gemini(
                        api_key=key,
                        model=mdl,
                        messages=messages,
                        json_mode=json_mode,
                        temperature=temperature,
                        max_tokens=max_tokens,
                    )
                    res["attempts"] = attempts
                    return res

                if prov == "ollama":
                    t0 = time.perf_counter()
                    async with httpx.AsyncClient(timeout=15.0) as client:
                        r = await client.post(
                            f"{cfg['ollama_base_url']}/api/chat",
                            json={"model": cfg["ollama_model"], "messages": messages, "stream": False},
                        )
                    if r.status_code != 200:
                        raise RuntimeError(f"ollama HTTP {r.status_code}: {r.text[:160]}")
                    data = r.json()
                    return {
                        "provider": "ollama",
                        "model": cfg["ollama_model"],
                        "content": (data.get("message") or {}).get("content") or "",
                        "tool_calls": [],
                        "usage": {},
                        "latency_ms": round((time.perf_counter() - t0) * 1000.0, 1),
                        "attempts": attempts,
                    }
            except Exception as exc:
                logger.warning(f"LLMGateway attempt failed on '{prov}': {exc}")
                attempts.append({"provider": prov, "error": str(exc)})

        raise RuntimeError(f"All attempted LLM providers failed: {json.dumps(attempts)}")


llm_gateway = LLMGateway()

