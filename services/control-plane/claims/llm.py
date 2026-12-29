"""
A thin wrapper around Groq — the reasoning LLM for our agents.

Groq serves open models (Llama and friends) over an OpenAI-style chat API
with very low latency. The API key comes from the environment (GROQ_API_KEY
in .env), never hardcoded. We create the client once (lru_cache) and reuse it.
"""

import os
import time
from functools import lru_cache

from groq import APIConnectionError, APIStatusError, Groq

# Which Groq model to use (configurable via .env).
MODEL = os.environ.get("GROQ_MODEL", "openai/gpt-oss-20b")

# HTTP statuses worth retrying: rate-limit + transient server errors.
_RETRYABLE = {429, 500, 502, 503, 529}


@lru_cache(maxsize=1)
def _client():
    api_key = os.environ.get("GROQ_API_KEY")
    if not api_key:
        raise RuntimeError(
            "GROQ_API_KEY is not set. Add it to your .env file "
            "(get a free key at https://console.groq.com/keys)."
        )
    return Groq(api_key=api_key)


def _call_with_retry(prompt: str, *, json_mode: bool = False, attempts: int = 4) -> str:
    """Call Groq, retrying transient errors (5xx overloaded, 429 rate-limit)
    with exponential backoff: 1s, 2s, 4s... This is a mini 'gateway resilience'
    layer so a temporary blip doesn't fail the whole claim."""
    kwargs = {
        "model": MODEL,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0,  # deterministic — grounded decisions, not creativity
    }
    if json_mode:
        kwargs["response_format"] = {"type": "json_object"}

    last_error = None
    for attempt in range(attempts):
        try:
            resp = _client().chat.completions.create(**kwargs)
            return resp.choices[0].message.content
        except APIConnectionError as exc:  # network blip — always retry
            last_error = exc
        except APIStatusError as exc:  # only rate-limit / 5xx are retryable
            if exc.status_code not in _RETRYABLE:
                raise
            last_error = exc
        time.sleep(2 ** attempt)
    raise last_error


def generate(prompt: str) -> str:
    """Send a prompt to Groq and return the text answer."""
    return _call_with_retry(prompt)


def generate_json(prompt: str) -> str:
    """Like generate(), but tells Groq to reply with strict JSON only.
    Returns the JSON string (caller parses it with json.loads).

    Note: Groq's JSON mode requires the word "json" to appear in the prompt;
    our verifier prompt already asks for a JSON response, so that's satisfied."""
    return _call_with_retry(prompt, json_mode=True)
