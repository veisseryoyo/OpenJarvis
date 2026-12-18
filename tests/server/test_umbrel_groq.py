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
        assert stat.S_IMODE((tmp_path / "groq.key").stat().st_mode) == 0o600
        assert [item["id"] for item in client.get("/v1/models").json()["data"]] == [
            MODEL
        ]
        assert len(calls) == 1
        denied = save(client, BAD_TOKEN)
        assert denied.status_code == 403
        assert BAD_TOKEN not in denied.text
        assert (tmp_path / "groq.key").read_text() == TOKEN
    restarted, _ = make_client(tmp_path)
    with restarted:
        assert restarted.get("/api/groq/settings").json() == {"configured": True}
        assert restarted.delete("/api/groq/settings", headers=HEADERS).json() == {
            "configured": False
        }
        assert restarted.get("/v1/models").json()["data"] == []
    assert not (tmp_path / "groq.key").exists()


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
