"""
A thin wrapper around Google Gemini — the reasoning LLM for our agents.

The API key comes from the environment (GEMINI_API_KEY in .env), never
hardcoded. We create the client once (lru_cache) and reuse it.
"""

import os
import time
from functools import lru_cache

from google import genai
from google.genai import errors, types

# Which Gemini model to use (configurable via .env).
MODEL = os.environ.get("GEMINI_MODEL", "gemini-3.8-flash")


@lru_cache(maxsize=1)
def _client():
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError(
            "GEMINI_API_KEY is not set. Add it to your .env file "
            "(get a free key at https://aistudio.google.com/apikey)."
        )
    return genai.Client(api_key=api_key)


def _call_with_retry(prompt: str, config=None, attempts: int = 4):
    """Call Gemini, retrying transient errors (503 overloaded, 429 rate-limit)
    with exponential backoff: 1s, 2s, 4s... This is a mini 'gateway resilience'
    layer so a temporary blip doesn't fail the whole claim."""
    last_error = None
    for attempt in range(attempts):
        try:
            return _client().models.generate_content(
                model=MODEL, contents=prompt, config=config
            )
        except errors.ServerError as exc:  # 5xx — always transient, retry
            last_error = exc
        except errors.ClientError as exc:  # only 429 (rate limit) is retryable
            if getattr(exc, "status_code", None) != 429:
                raise
            last_error = exc
        time.sleep(2 ** attempt)
    raise last_error


def generate(prompt: str) -> str:
    """Send a prompt to Gemini and return the text answer."""
    return _call_with_retry(prompt).text


def generate_json(prompt: str) -> str:
    """Like generate(), but tells Gemini to reply with strict JSON only.
    Returns the JSON string (caller parses it with json.loads)."""
    config = types.GenerateContentConfig(response_mime_type="application/json")
    return _call_with_retry(prompt, config=config).text
