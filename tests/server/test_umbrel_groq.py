import json
import stat

import httpx
from fastapi.testclient import TestClient

from openjarvis.server.umbrel_groq import create_app

HEADERS = {"Origin": "https://umbrel.local:8198", "X-OpenJarvis-Settings": "1"}
TOKEN = "gsk_" + "testonly" * 3
BAD_TOKEN = "gsk_" + "notaccepted" * 3
MODEL = "openai/gpt-oss-20b"
PAYLOAD = {"model": MODEL, "messages": [{"role": "user", "content": "Hi"}]}


def make_client(tmp_path, result=200):
    seen = []

    def groq(request):
        seen.append(request)
        assert request.url.host == "api.groq.com"
        if request.headers["Authorization"] != "Bearer " + TOKEN:
            return httpx.Response(401, json={"error": "must not be forwarded"})
        if request.url.path == "/openai/v1/models":
            return httpx.Response(
                200, json={"data": [{"id": MODEL}, {"id": "whisper"}]}
            )
        assert request.url.path == "/openai/v1/chat/completions"
        body = json.loads(request.content)
        assert body["messages"] == PAYLOAD["messages"]
        assert body["max_completion_tokens"] > 0
        if result != 200:
            return httpx.Response(result, json={"error": TOKEN})
        if body["stream"]:
            return httpx.Response(
                200,
                text=(
                    'data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n'
                ),
            )
        return httpx.Response(200, json={"choices": [{"message": {"content": "hi"}}]})

    app = create_app(tmp_path, httpx.MockTransport(groq))
    return TestClient(app, base_url="https://umbrel.local:8198"), seen


def save(client, key=TOKEN, headers=HEADERS):
    return client.put("/api/groq/settings", headers=headers, json={"key": key})


def test_fresh_install_and_narrow_surface(tmp_path):
    client, calls = make_client(tmp_path)
    with client:
        assert client.get("/health").json() == {"status": "ok"}
        assert client.get("/api/groq/settings").json() == {"configured": False}
        assert client.get("/v1/models").json()["data"] == []
        assert (
            client.post(
                "/v1/chat/completions", headers=HEADERS, json=PAYLOAD
            ).status_code
            == 409
        )
        assert client.get("/v1/agents").status_code == 404
        assert client.post("/api/research", json={}).status_code in (404, 405)
    assert calls == []


def test_credential_lifecycle_and_no_reflection(tmp_path):
    client, calls = make_client(tmp_path)
    with client:
        invalid = save(client, "bad")
        assert invalid.status_code == 422
        assert not calls
        response = save(client)
        assert response.status_code == 200
        assert response.json() == {"configured": True}
        assert response.headers["cache-control"] == "no-store"
        assert TOKEN not in response.text
        assert stat.S_IMODE((tmp_path / "ai-provider.json").stat().st_mode) == 0o600
        assert [item["id"] for item in client.get("/v1/models").json()["data"]] == [
            MODEL
        ]
        assert len(calls) == 1
        denied = save(client, BAD_TOKEN)
        assert denied.status_code == 403
        assert BAD_TOKEN not in denied.text
        assert json.loads((tmp_path / "ai-provider.json").read_text())["key"] == TOKEN
    restarted, _ = make_client(tmp_path)
    with restarted:
        assert restarted.get("/api/groq/settings").json() == {"configured": True}
        assert restarted.delete("/api/groq/settings", headers=HEADERS).json() == {
            "configured": False
        }
        assert restarted.get("/v1/models").json()["data"] == []
    assert not (tmp_path / "ai-provider.json").exists()


def test_reject_insecure_or_cross_site_requests(tmp_path):
    client, calls = make_client(tmp_path)
    with client:
        for headers in (
            {},
            {"Origin": HEADERS["Origin"]},
            {**HEADERS, "Origin": "http://umbrel.local:8198"},
            {**HEADERS, "Origin": "https://example.org"},
            {**HEADERS, "Sec-Fetch-Site": "cross-site"},
        ):
            assert save(client, headers=headers).status_code == 403
            assert (
                client.delete("/api/groq/settings", headers=headers).status_code == 403
            )
            assert (
                client.post(
                    "/v1/chat/completions", headers=headers, json=PAYLOAD
                ).status_code
                == 403
            )
    assert not calls


def test_chat_json_stream_limits_and_semaphore_release(tmp_path):
    client, calls = make_client(tmp_path)
    with client:
        assert save(client).status_code == 200
        for payload in [
            {**PAYLOAD, "model": "elsewhere"},
            {**PAYLOAD, "tools": [{}]},
            {**PAYLOAD, "max_tokens": 10000},
        ]:
            assert (
                client.post(
                    "/v1/chat/completions", headers=HEADERS, json=payload
                ).status_code
                == 422
            )
        too_big = {**PAYLOAD, "messages": [{"role": "user", "content": "a" * 262144}]}
        assert (
            client.post(
                "/v1/chat/completions", headers=HEADERS, json=too_big
            ).status_code
            == 413
        )
        assert len(calls) == 1
        for _ in range(8):
            response = client.post(
                "/v1/chat/completions", headers=HEADERS, json=PAYLOAD
            )
            assert response.json()["choices"][0]["message"]["content"] == "hi"
        response = client.post(
            "/v1/chat/completions", headers=HEADERS, json={**PAYLOAD, "stream": True}
        )
        assert response.headers["content-type"].startswith("text/event-stream")
        assert "data: [DONE]" in response.text
        assert '"content":"hi"' in response.text
        assert TOKEN not in response.text


def test_provider_errors_sanitized_and_recover_slots(tmp_path):
    client, _ = make_client(tmp_path, result=429)
    with client:
        save(client)
        for _ in range(8):
            response = client.post(
                "/v1/chat/completions", headers=HEADERS, json=PAYLOAD
            )
            assert response.status_code == 429
            assert "Groq rate limit" in response.text
            assert TOKEN not in response.text


def test_memory_opt_in_scope_and_restart(tmp_path):
    seen = []

    def groq(request):
        if request.url.path.endswith("/models"):
            return httpx.Response(200, json={"data": [{"id": MODEL}]})
        seen.append(json.loads(request.content)["messages"])
        return httpx.Response(
            200, json={"choices": [{"message": {"content": "reply"}}]}
        )

    def client_for(trans):
        return TestClient(
            create_app(tmp_path, httpx.MockTransport(trans)),
            base_url="https://umbrel.local:8198",
        )

    with client_for(groq) as client:
        assert client.get("/api/memory").json() == {"notes": []}
        assert (
            client.post("/api/memory", json={"text": "untrusted access"}).status_code
            == 403
        )
        note = client.post(
            "/api/memory",
            headers=HEADERS,
            json={"text": "I own a Dobsonian telescope."},
        ).json()
        client.post(
            "/api/memory", headers=HEADERS, json={"text": "The door is made of wood."}
        )
        assert save(client).status_code == 200
        request = {
            **PAYLOAD,
            "messages": [{"role": "user", "content": "What telescope do I own?"}],
        }
        assert (
            client.post(
                "/v1/chat/completions", headers=HEADERS, json=request
            ).status_code
            == 200
        )
        response = client.post(
            "/v1/chat/completions",
            headers=HEADERS,
            json={**request, "use_memory": True},
        )
        assert response.status_code == 200
        assert "Dobsonian" not in json.dumps(seen[0])
        assert "Dobsonian" in seen[1][0]["content"]
        assert "untrusted reference data" in seen[1][0]["content"]
        assert "wood" not in json.dumps(seen[1])
    with client_for(groq) as restarted:
        assert len(restarted.get("/api/memory").json()["notes"]) == 2
        assert stat.S_IMODE((tmp_path / "memory.sqlite3").stat().st_mode) == 0o600
        assert (
            restarted.delete(f"/api/memory/{note['id']}", headers=HEADERS).status_code
            == 204
        )
        assert (
            restarted.delete(f"/api/memory/{note['id']}", headers=HEADERS).status_code
            == 404
        )
        assert all(
            row["id"] != note["id"]
            for row in restarted.get("/api/memory").json()["notes"]
        )


def test_voice_routes_fixed_provider_and_safe_limits(tmp_path):
    calls = []
    sample = b"RIFF" + bytes(4) + b"WAVE" + bytes(116)

    def groq(request):
        assert request.url.host == "api.groq.com"
        assert request.headers["Authorization"] == "Bearer " + TOKEN
        if request.url.path.endswith("/models"):
            return httpx.Response(200, json={"data": [{"id": MODEL}]})
        calls.append(request)
        if request.url.path.endswith("/transcriptions"):
            assert b"whisper-large-v3-turbo" in request.content
            assert b'filename="recording.webm"' in request.content
            return httpx.Response(200, json={"text": " test audio "})
        assert request.url.path.endswith("/speech")
        body = json.loads(request.content)
        assert body["response_format"] == "wav"
        assert body["model"] == "canopylabs/orpheus-v1-english"
        return httpx.Response(200, content=sample)

    app = create_app(tmp_path, httpx.MockTransport(groq))
    with TestClient(app, base_url="https://umbrel.local:8198") as client:
        transcribe = "/api/voice/transcribe"
        speak = "/api/voice/speak"
        assert (
            client.post(transcribe, headers=HEADERS, content=bytes(128)).status_code
            == 409
        )
        assert save(client).status_code == 200
        assert (
            client.post(transcribe, headers=HEADERS, content=bytes(128)).status_code
            == 415
        )
        media = {**HEADERS, "Content-Type": "audio/webm"}
        assert (
            client.post(
                transcribe, headers=media, content=bytes(3 * 1024 * 1024 + 1)
            ).status_code
            == 413
        )
        assert (
            client.post(transcribe, headers=media, content=bytes(128)).json()["text"]
            == "test audio"
        )
        response = client.post(
            speak, headers=HEADERS, json={"text": "Ready.", "language": "en"}
        )
        assert response.headers["content-type"] == "audio/wav"
        assert response.content == sample
        assert (
            client.post(
                speak, headers=HEADERS, json={"text": "x" * 201, "language": "en"}
            ).status_code
            == 422
        )
        assert (
            client.post(
                speak, headers=HEADERS, json={"text": "כן", "language": "he"}
            ).status_code
            == 422
        )
        assert b"groq.key" not in response.content
        assert len(calls) == 2
