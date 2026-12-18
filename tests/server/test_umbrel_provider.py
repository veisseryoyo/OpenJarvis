import json

import httpx
from fastapi.testclient import TestClient

from openjarvis.server.umbrel_groq import create_app

ROOT = "https://umbrel.local:8198"
HEADERS = {"Origin": ROOT, "X-OpenJarvis-Settings": "1"}
KEY = "mock_ai_provider_key_fixture"
VOICE = "d" * 32
FISH = "sk-fish-mock_free_voice_key_fixture"
API = "/api/ai/settings"


def model(provider, name, **fields):
    return dict(
        provider=provider, key=KEY, model=name, allow_provider_usage=True, **fields
    )


def chat(name, **add):
    return dict(model=name, messages=[{"role": "user", "content": "Say hello"}], **add)


def test_openrouter_uses_only_free_chat_and_never_paid_voice(tmp_path):
    calls = []

    def mock(request):
        calls.append(request)
        assert request.url.host == "openrouter.ai"
        if request.url.path.endswith("/models"):
            return httpx.Response(
                200,
                json={
                    "data": [
                        {"id": "vendor/free-chat:free"},
                        {"id": "vendor/only-paid"},
                    ]
                },
            )
        assert request.url.path == "/api/v1/chat/completions"
        data = json.loads(request.content)
        assert data["model"] == "openrouter/free"
        assert (
            "models" not in data and "fallbacks" not in data and "provider" not in data
        )
        return httpx.Response(
            200, json={"choices": [{"message": {"content": "Hello"}}]}
        )

    with TestClient(
        create_app(tmp_path, httpx.MockTransport(mock)), base_url=ROOT
    ) as client:
        assert client.get(API).json()["configured"] is False
        assert client.get("/api/ai/openrouter-free").json() == {
            "data": ["openrouter/free", "vendor/free-chat:free"]
        }
        assert "authorization" not in calls[0].headers
        assert (
            client.put(
                API, headers=HEADERS, json=model("openrouter", "vendor/only-paid")
            ).status_code
            == 422
        )
        assert (
            client.put(
                API,
                headers=HEADERS,
                json=model("openrouter", "openrouter/free", stt="vendor/stt:free"),
            ).status_code
            == 422
        )
        assert (
            client.put(
                API, headers=HEADERS, json=model("openrouter", "openrouter/free")
            ).status_code
            == 200
        )
        assert (
            client.post(
                "/v1/chat/completions", headers=HEADERS, json=chat("vendor/only-paid")
            ).status_code
            == 422
        )
        response = client.post(
            "/v1/chat/completions",
            headers=HEADERS,
            json=chat("openrouter/free", models=["vendor/only-paid"], fallback=True),
        )
        assert response.json()["choices"][0]["message"]["content"] == "Hello"
        assert client.post("/api/voice/transcribe", headers=HEADERS).status_code == 409
        assert (
            client.post(
                "/api/voice/speak",
                headers=HEADERS,
                json={"text": "Hello", "language": "en"},
            ).status_code
            == 409
        )
    assert len(calls) == 3


def test_preset_path_key_isolation_and_no_transmission_to_private_custom(tmp_path):
    calls = []

    def mock(request):
        calls.append(request)
        assert request.headers["Authorization"] == f"Bearer {KEY}"
        if request.url.host == "generativelanguage.googleapis.com":
            assert request.url.path.startswith("/v1beta/openai/")
            item = "gemini-example"
        else:
            assert request.url.host == "api.openai.com"
            assert request.url.path.startswith("/v1/")
            item = "gpt-example"
        if request.url.path.endswith("/models"):
            return httpx.Response(200, json={"data": [{"id": item}]})
        if request.url.path.endswith("/audio/transcriptions"):
            assert b"gpt-4o-mini-transcribe" in request.content
            assert b"\r\nen\r\n" in request.content
            return httpx.Response(200, json={"text": "English speech"})
        values = json.loads(request.content)
        assert values["model"] == item
        assert ("max_completion_tokens" in values) == (
            request.url.host == "api.openai.com"
        )
        return httpx.Response(
            200, json={"choices": [{"message": {"content": "Hello"}}]}
        )

    with TestClient(
        create_app(tmp_path, httpx.MockTransport(mock)), base_url=ROOT
    ) as client:
        for base in (
            "https://127.0.0.1/v1",
            "https://example.local/v1",
            "http://example.com/v1",
            "https://openrouter.ai/api/v1",
            "https://example.com/a/../v1",
            "https://user@example.com/v1",
        ):
            assert (
                client.put(
                    API,
                    headers=HEADERS,
                    json=model("custom", "custom-model", base_url=base, trusted=True),
                ).status_code
                == 422
            )
        assert not calls
        assert (
            client.put(
                API,
                headers=HEADERS,
                json={**model("openai", "gpt-example"), "allow_provider_usage": False},
            ).status_code
            == 422
        )
        assert (
            client.put(
                API,
                headers=HEADERS,
                json=model("openai", "gpt-example", stt="gpt-4o-mini-transcribe"),
            ).status_code
            == 200
        )
        speech = client.post(
            "/api/voice/transcribe",
            headers={**HEADERS, "Content-Type": "audio/webm"},
            content=bytes(150),
        )
        assert speech.json()["text"] == "English speech"
        assert (
            client.post(
                "/v1/chat/completions", headers=HEADERS, json=chat("gpt-example")
            ).status_code
            == 200
        )
        assert (
            client.put(
                API,
                headers=HEADERS,
                json={**model("gemini", "gemini-example"), "key": ""},
            ).status_code
            == 422
        )
        result = client.put(
            API, headers=HEADERS, json=model("gemini", "gemini-example")
        )
        assert result.status_code == 200 and KEY not in result.text
        assert (
            client.post(
                "/v1/chat/completions", headers=HEADERS, json=chat("gemini-example")
            ).status_code
            == 200
        )
        assert client.post("/api/voice/transcribe", headers=HEADERS).status_code == 409
    assert len(calls) == 5


def test_fish_is_separate_fixed_free_output_no_fallback(tmp_path):
    calls = []

    def mock(request):
        calls.append(request)
        if request.url.host == "openrouter.ai":
            assert request.headers["Authorization"] == f"Bearer {KEY}"
            return httpx.Response(200, json={"data": []})
        assert request.url.host == "api.fish.audio" and request.url.path == "/v1/tts"
        assert request.headers["Authorization"] == f"Bearer {FISH}"
        assert request.headers["model"] == "s3-pro-free"
        body = json.loads(request.content)
        assert body == {"text": "Hello friend", "format": "mp3", "reference_id": VOICE}
        return httpx.Response(200, content=b"ID3" + bytes(126))

    with TestClient(
        create_app(tmp_path, httpx.MockTransport(mock)), base_url=ROOT
    ) as client:
        assert (
            client.put(
                API, headers=HEADERS, json=model("openrouter", "openrouter/free")
            ).status_code
            == 200
        )
        assert client.put(
            "/api/voice/fish",
            headers=HEADERS,
            json={"key": FISH, "model": "paid", "voice_id": VOICE},
        ).json() == {"enabled": True, "voice_id": VOICE}
        assert FISH not in client.get("/api/voice/fish").text
        assert len(calls) == 1
        result = client.post(
            "/api/voice/speak",
            headers=HEADERS,
            json={"text": "Hello friend", "language": "en", "model": "paid"},
        )
        assert result.headers["content-type"] == "audio/mpeg"
        assert result.content.startswith(b"ID3")
        assert len(calls) == 2
        client.delete("/api/voice/fish", headers=HEADERS)
        assert (
            client.post(
                "/api/voice/speak",
                headers=HEADERS,
                json={"text": "Hello friend", "language": "en"},
            ).status_code
            == 409
        )
        assert len(calls) == 2


def test_fish_private_voice_can_change_and_stays_text_on_denial(tmp_path):
    calls = []

    def mock(request):
        calls.append(request)
        if request.url.host == "openrouter.ai":
            return httpx.Response(200, json={"data": []})
        assert request.url.host == "api.fish.audio"
        assert request.headers["model"] == "s3-pro-free"
        assert request.headers["authorization"] == f"Bearer {FISH}"
        assert json.loads(request.content)["reference_id"] == VOICE
        return httpx.Response(404, json={"detail": "internal access reason"})

    with TestClient(
        create_app(tmp_path, httpx.MockTransport(mock)), base_url=ROOT
    ) as client:
        fish = "/api/voice/fish"
        assert client.get(fish).json() == {"enabled": False, "voice_id": ""}
        assert client.put(
            API, headers=HEADERS, json=model("openrouter", "openrouter/free")
        ).is_success
        assert (
            client.put(
                fish, headers=HEADERS, json={"key": FISH, "voice_id": "invalid"}
            ).status_code
            == 422
        )
        assert client.put(fish, headers=HEADERS, json={"key": FISH}).is_success
        assert client.put(
            fish, headers=HEADERS, json={"key": "", "voice_id": VOICE}
        ).json() == {"enabled": True, "voice_id": VOICE}
        assert (tmp_path / "fish.json").stat().st_mode & 0o777 == 0o600
        assert FISH not in client.get(fish).text
        assert len(calls) == 1
        result = client.post(
            "/api/voice/speak",
            headers=HEADERS,
            json={"text": "Hello", "language": "en"},
        )
        assert result.status_code == 422 and "saved voice" in result.text
        assert "internal access reason" not in result.text
        assert len(calls) == 2
        assert client.delete(fish, headers=HEADERS).json() == {
            "enabled": False,
            "voice_id": "",
        }
        assert not (tmp_path / "fish.json").exists()


def test_stale_provider_session_stops_old_archive_context_before_network(tmp_path):
    paths = []

    def mock(request):
        paths.append(request.url.path)
        assert request.url.path.endswith("/models")
        return httpx.Response(200, json={"data": []})

    with TestClient(
        create_app(tmp_path, httpx.MockTransport(mock)), base_url=ROOT
    ) as client:
        assert client.put(
            API, headers=HEADERS, json=model("openrouter", "openrouter/free")
        ).is_success
        first = client.get(API).json()["session"]
        assert client.put(
            API,
            headers=HEADERS,
            json={
                **model("openrouter", "openrouter/free"),
                "key": "mock_replacement_credential",
            },
        ).is_success
        assert first != client.get(API).json()["session"]
        for token in (first, "é"):
            blocked = client.post(
                "/v1/chat/completions",
                headers=HEADERS,
                json=chat("openrouter/free", provider_session=token),
            )
            assert blocked.status_code == 409
        assert len(paths) == 2
