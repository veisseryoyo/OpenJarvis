"""One explicit BYOK provider at a time; only OpenAI-compatible API paths."""

from __future__ import annotations

import asyncio
import ipaddress
import json
import os
import re
import socket
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

MODEL = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.+:/-]{0,159}\Z")
KEY = re.compile(r"[!-~]{12,2048}\Z")
HOST = re.compile(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\Z")
PREFIX = re.compile(r"(?:/[A-Za-z0-9][A-Za-z0-9_.-]{0,47}){0,5}/?\Z")
PRESETS = {
    "groq": {"label": "Groq", "url": "https://api.groq.com/openai/v1/", "voice": True},
    "openai": {"label": "OpenAI", "url": "https://api.openai.com/v1/", "voice": True},
    "gemini": {
        "label": "Gemini",
        "url": "https://generativelanguage.googleapis.com/v1beta/openai/",
        "voice": False,
    },
    "openrouter": {
        "label": "OpenRouter",
        "url": "https://openrouter.ai/api/v1/",
        "voice": False,
    },
    "custom": {"label": "Custom provider", "url": "", "voice": True},
}


class ProviderConfigError(ValueError):
    pass


class ProviderStore:
    def __init__(self, root: Path) -> None:
        self.root = root
        self.path = root / "ai-provider.json"
        self.legacy = root / "groq.key"

    def read(self) -> dict | None:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            try:
                key = self.legacy.read_text(encoding="ascii").strip()
            except FileNotFoundError:
                return None
            if not key:
                return None
            return dict(
                provider="groq",
                base_url=PRESETS["groq"]["url"],
                key=key,
                model="",
                stt="whisper-large-v3-turbo",
                tts="canopylabs/orpheus-v1-english",
                voice="troy",
                legacy=True,
            )

    def save(self, config: dict) -> None:
        self.root.mkdir(mode=0o700, parents=True, exist_ok=True)
        fd, name = tempfile.mkstemp(prefix=".provider-", dir=self.root)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as out:
                json.dump(config, out)
                out.flush()
                os.fsync(out.fileno())
            os.replace(name, self.path)
        finally:
            Path(name).unlink(missing_ok=True)
        self.legacy.unlink(missing_ok=True)

    def clear(self) -> None:
        self.path.unlink(missing_ok=True)
        self.legacy.unlink(missing_ok=True)


def normalized_custom(value: object) -> str:
    if not isinstance(value, str) or len(value) > 240 or not value.isascii():
        raise ProviderConfigError("Enter a valid HTTPS base URL.")
    try:
        url = urlsplit(value.strip().rstrip("/") + "/")
        host = url.hostname or ""
        if (
            url.scheme != "https"
            or url.port not in {None, 443}
            or url.netloc not in {host, host + ":443"}
            or not HOST.fullmatch(host)
            or host.endswith((".local", ".localhost", ".internal", ".test", ".invalid"))
            or not PREFIX.fullmatch(url.path)
            or url.query
            or url.fragment
        ):
            raise ValueError
        return f"https://{host}{url.path}"
    except ValueError as exc:
        raise ProviderConfigError(
            "Use a public HTTPS provider hostname and its API path."
        ) from exc


async def public_address(host: str) -> str:
    try:
        loop = asyncio.get_running_loop()
        answers = await asyncio.wait_for(
            loop.getaddrinfo(host, 443, type=socket.SOCK_STREAM), 4
        )
        addresses = {ipaddress.ip_address(entry[4][0]) for entry in answers}
        if not addresses or any(
            not ip.is_global or ip.is_multicast for ip in addresses
        ):
            raise ValueError
        ranked = sorted(addresses, key=lambda ip: (ip.version, int(ip)))
        return str(ranked[0])
    except (OSError, TimeoutError, ValueError) as exc:
        raise ProviderConfigError(
            "The custom provider must resolve only to public addresses."
        ) from exc


async def target(config: dict, path: str) -> tuple[str, dict, dict]:
    base = config["base_url"]
    headers = {"Authorization": "Bearer " + config["key"]}
    extensions = {}
    if config["provider"] == "custom":
        url = urlsplit(normalized_custom(base))
        host = url.hostname or ""
        addr = await public_address(host)
        pinned = f"[{addr}]" if ":" in addr else addr
        base = f"https://{pinned}{url.path}"
        headers.update({"Host": host, "Connection": "close"})
        extensions["sni_hostname"] = host
    return base + path, headers, extensions


def parse_settings(
    details: dict, current: dict | None, *, legacy: bool = False
) -> dict:
    provider = details.get("provider", "groq")
    if not isinstance(provider, str) or provider not in PRESETS:
        raise ProviderConfigError("Choose a supported provider.")
    preset = PRESETS[provider]
    if provider == "custom":
        if details.get("trusted") is not True:
            raise ProviderConfigError(
                "Confirm you trust the custom provider to receive your key and prompts."
            )
        base = normalized_custom(details.get("base_url"))
        hostname = urlsplit(base).hostname or ""
        if hostname == "openrouter.ai" or hostname.endswith(".openrouter.ai"):
            raise ProviderConfigError(
                "Choose the OpenRouter preset to enforce free-only routing."
            )
    else:
        base = preset["url"]
    key = details.get("key", "")
    if (
        key == ""
        and current
        and current["provider"] == provider
        and current["base_url"] == base
    ):
        key = current["key"]
    if (
        not isinstance(key, str)
        or not KEY.fullmatch(key.strip())
        or (provider == "groq" and not key.startswith("gsk_"))
    ):
        raise ProviderConfigError("Enter a valid API key for the selected provider.")
    values = {}
    for name in ("model", "stt", "tts", "voice"):
        value = details.get(name, "")
        if not isinstance(value, str) or (
            value.strip() and not MODEL.fullmatch(value.strip())
        ):
            raise ProviderConfigError(
                "Model and voice identifiers must match the provider catalog."
            )
        values[name] = value.strip()
    if not values["model"] and not legacy:
        raise ProviderConfigError("Enter the exact chat model ID from your provider.")
    if provider == "openrouter" and not free_openrouter(values["model"]):
        raise ProviderConfigError(
            "OpenRouter only allows openrouter/free or a catalog model ending in :free."
        )
    if (
        not legacy
        and provider != "openrouter"
        and details.get("allow_provider_usage") is not True
    ):
        raise ProviderConfigError(
            "Confirm this provider may bill requests made with your key."
        )
    if not preset["voice"] and (values["stt"] or values["tts"] or values["voice"]):
        raise ProviderConfigError("This provider is chat-only in the Umbrel edition.")
    if values["voice"] and not values["tts"]:
        raise ProviderConfigError(
            "Set the text-to-speech model before choosing a voice."
        )
    return {
        "provider": provider,
        "base_url": base,
        "key": key.strip(),
        **values,
        "legacy": legacy,
    }


def free_openrouter(model: str) -> bool:
    return bool(MODEL.fullmatch(model)) and (
        model == "openrouter/free" or ("/" in model and model.endswith(":free"))
    )


def describe(config: dict | None) -> dict:
    fields = {
        "provider": "groq",
        "base_url": PRESETS["groq"]["url"],
        "model": "",
        "stt": "whisper-large-v3-turbo",
        "tts": "canopylabs/orpheus-v1-english",
        "voice": "troy",
    }
    if config:
        fields = {key: config[key] for key in fields}
    return {"configured": config is not None, **fields}


FISH_VOICE = re.compile(r"[0-9a-f]{32}\Z")


class FishStore:
    """Dedicated free speech output; only the account owner supplies the key."""

    def __init__(self, root: Path) -> None:
        self.path = root / "fish.json"

    def read(self) -> dict:
        try:
            return json.loads(self.path.read_text(encoding="ascii"))
        except FileNotFoundError:
            return {"key": "", "voice_id": ""}

    def describe(self) -> dict:
        config = self.read()
        return {"enabled": bool(config["key"]), "voice_id": config["voice_id"]}

    def save(self, key: object, voice: object) -> None:
        current = self.read()
        if key == "":
            key = current["key"]
        if (
            not isinstance(key, str)
            or not key.startswith("sk-fish-")
            or not KEY.fullmatch(key)
        ):
            raise ProviderConfigError(
                "Enter a Fish Audio API key starting with sk-fish-."
            )
        if voice is None:
            voice = current["voice_id"]
        if not isinstance(voice, str) or (voice and not FISH_VOICE.fullmatch(voice)):
            raise ProviderConfigError(
                "Enter a 32-character Fish Audio voice ID or leave it blank."
            )
        self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        fd, name = tempfile.mkstemp(prefix=".fish-", dir=self.path.parent)
        try:
            with os.fdopen(fd, "w", encoding="ascii") as out:
                json.dump({"key": key, "voice_id": voice}, out)
                out.flush()
                os.fsync(out.fileno())
            os.replace(name, self.path)
        finally:
            Path(name).unlink(missing_ok=True)
