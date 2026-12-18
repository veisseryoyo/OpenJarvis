from fastapi.testclient import TestClient

from openjarvis.server.umbrel_groq import create_app

ORIGIN = "https://umbrel.local:8198"
LOCAL = {"Origin": ORIGIN, "X-OpenJarvis-Settings": "1"}
ROOT = "/api/chat-memory"
CHAT = f"{ROOT}/test-chat-12345"
CONFIG = {
    "projectId": "openjarvis-qa",
    "apiKey": "AIza" + "q" * 35,
    "appId": "1:1234567890:web:abcdef123",
}


def test_pin_only_then_opt_in_history_and_forget(tmp_path):
    with TestClient(create_app(tmp_path), base_url=ORIGIN) as client:
        assert client.post(f"{ROOT}/list").status_code == 403
        assert client.post(f"{ROOT}/list", headers=LOCAL).json() == {"chats": []}
        assert not (tmp_path / "chat-memory.sqlite3").exists()
        pin = dict(title="Project 1", pins=["One detail"], revision=0)
        response = client.put(CHAT, headers=LOCAL, json=pin)
        assert response.status_code == 200 and response.json()["messages"] is None
        assert response.headers["cache-control"] == "no-store"
        assert client.put(CHAT, headers=LOCAL, json=pin).status_code == 409
        pin["revision"] = 1
        saved = dict(
            pin, messages=[dict(role="user", content="Optional history", timestamp=100)]
        )
        assert client.put(CHAT, headers=LOCAL, json=saved).status_code == 200
        assert (tmp_path / "chat-memory.sqlite3").stat().st_mode & 0o777 == 0o600
    with TestClient(create_app(tmp_path), base_url=ORIGIN) as client:
        recovered = client.post(f"{ROOT}/read/test-chat-12345", headers=LOCAL)
        assert recovered.json()["messages"][0]["content"] == "Optional history"
        summary = client.post(f"{ROOT}/list", headers=LOCAL).json()["chats"][0]
        assert summary["title"] == "Project 1" and "Optional history" not in str(
            summary
        )
        assert client.delete(CHAT + "/1", headers=LOCAL).status_code == 409
        assert (
            client.put(CHAT, headers=LOCAL, json=dict(pin, revision=2)).json()[
                "messages"
            ]
            is None
        )
        assert client.delete(CHAT + "/3", headers=LOCAL).status_code == 204
        assert client.put(CHAT, headers=LOCAL, json=saved).status_code == 409
        assert (
            client.post(f"{ROOT}/read/test-chat-12345", headers=LOCAL).status_code
            == 404
        )


def test_firebase_setup_requires_explicit_switch_and_does_not_copy(tmp_path):
    with TestClient(create_app(tmp_path), base_url=ORIGIN) as client:
        backend = f"{ROOT}/backend"
        assert client.get(backend).json() == {"firebase": None}
        assert (
            "firestore.googleapis.com"
            not in client.get(backend).headers["content-security-policy"]
        )
        assert client.put(backend, json=CONFIG).status_code == 403
        assert (
            client.put(
                backend, headers=LOCAL, json={**CONFIG, "private_key": "not allowed"}
            ).status_code
            == 422
        )
        assert client.put(
            CHAT,
            headers=LOCAL,
            json=dict(title="Local pin", pins=["A local-only pin"], revision=0),
        ).is_success
        assert client.put(backend, headers=LOCAL, json=CONFIG).json() == {
            "firebase": CONFIG
        }
        assert (
            "https://firestore.googleapis.com"
            in client.get(backend).headers["content-security-policy"]
        )
        assert client.post(f"{ROOT}/list", headers=LOCAL).status_code == 409
        assert client.delete(backend, headers=LOCAL).status_code == 204
        assert len(client.post(f"{ROOT}/list", headers=LOCAL).json()["chats"]) == 1
