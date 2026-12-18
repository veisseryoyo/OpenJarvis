import asyncio
import json
import stat

import httpx
import pytest
from fastapi.testclient import TestClient
from websockets.asyncio.server import serve

from openjarvis.server.umbrel_groq import create_app
from openjarvis.server.umbrel_home import HomeBridge, HomeError, Host, verify_non_admin

ORIGIN = "https://umbrel.local:8198"
HEADERS = {"Origin": ORIGIN, "X-OpenJarvis-Settings": "1"}
TOKEN = "mock_home_assistant_token_for_tests_only"
BASE = "/api/home/"
LAMP = "light.kitchen_lamp"
OTHER = "light.porch"


def light(id_, name, state="off"):
    return {"entity_id": id_, "state": state, "attributes": {"friendly_name": name}}


def setup(client, url="http://10.13.14.15:8123", allow_http=True, token=TOKEN):
    return client.put(
        BASE + "settings",
        headers=HEADERS,
        json={"url": url, "token": token, "accept_http": allow_http},
    )


def fake_instance(root, *, status_confirms=True):
    writes, seen, verifies = [], [], []
    state = {
        LAMP: light(LAMP, "Kitchen lamp"),
        OTHER: light(OTHER, "Porch light"),
        "lock.front": light("lock.front", "Front door"),
    }

    async def verify(host, token):
        verifies.append((host.ip, token))
        if token != TOKEN:
            raise HomeError(403, "Use a dedicated non-admin Home Assistant user.")

    def transport(request):
        seen.append(request)
        assert request.url.host == "10.13.14.15"
        assert request.headers["authorization"] == "Bearer " + TOKEN
        route = request.url.path
        if route == "/api/states":
            return httpx.Response(200, json=list(state.values()))
        if route.startswith("/api/states/"):
            return httpx.Response(200, json=state[route.split("/")[-1]])
        assert route in {"/api/services/light/turn_on", "/api/services/light/turn_off"}
        data = json.loads(request.content)
        assert data == {"entity_id": LAMP}
        writes.append(route)
        if status_confirms:
            state[LAMP]["state"] = route.rsplit("_", 1)[1]
        return httpx.Response(200, json=[])

    bridge = HomeBridge(root, httpx.MockTransport(transport), verify)
    return (
        TestClient(create_app(root, home=bridge), base_url=ORIGIN),
        writes,
        seen,
        verifies,
        bridge,
    )


def propose(client, text="Please turn on Kitchen lamp"):
    return client.post(BASE + "prepare", headers=HEADERS, json={"text": text}).json()


def test_settings_verify_filter_and_persist_only_server_side(tmp_path):
    client, writes, seen, verifies, bridge = fake_instance(tmp_path)
    with client:
        assert client.get(BASE + "settings").json()["connected"] is False
        assert setup(client, allow_http=False).status_code == 422
        assert setup(client, url="http://127.0.0.1:8123").status_code == 422
        assert setup(client, url="http://169.254.169.254:8123").status_code == 422
        assert setup(client, url="https://example.com:443").status_code == 422
        assert setup(client, url="http://10.13.14.15:8123/api").status_code == 422
        assert setup(client, url="http://someone@10.13.14.15:8123").status_code == 422
        assert not verifies and not seen
        assert setup(client, token="mock_admin_token_not_accepted").status_code == 403
        assert not bridge.path.exists() and not seen
        result = setup(client)
        assert result.status_code == 200
        assert [d["id"] for d in result.json()["lights"]] == [LAMP, OTHER]
        assert TOKEN not in result.text
        assert TOKEN not in client.get(BASE + "settings").text
        assert "lock.front" not in result.text
        assert not writes
    assert stat.S_IMODE(bridge.path.stat().st_mode) == 0o600
    restarted, _, _, _, _ = fake_instance(tmp_path)
    with restarted:
        assert restarted.get(BASE + "settings").json()["connected"] is True
        assert (
            restarted.delete(BASE + "settings", headers=HEADERS).json()["connected"]
            is False
        )
    assert not bridge.path.exists()


def test_exact_approved_light_and_confirmation_only_once(tmp_path):
    client, writes, _, verifies, _ = fake_instance(tmp_path)
    with client:
        assert setup(client).status_code == 200
        assert (
            client.put(
                BASE + "allowlist", headers=HEADERS, json={"ids": ["lock.front"]}
            ).status_code
            == 422
        )
        assert (
            client.put(
                BASE + "allowlist", headers=HEADERS, json={"ids": [LAMP]}
            ).status_code
            == 200
        )
        assert not writes
        assert propose(client, "What is Home Assistant?")["matched"] is False
        assert "error" in propose(client, "turn on Porch light")
        assert "error" in propose(client, "turn on Kitchen lamp and Porch light")
        assert "error" in propose(client, "turn on all lights")
        proposal = propose(client)["proposal"]
        assert proposal["name"] == "Kitchen lamp" and proposal["direction"] == "on"
        assert not writes
        assert (
            client.post(BASE + "confirm", json={"id": proposal["id"]}).status_code
            == 403
        )
        result = client.post(
            BASE + "confirm", headers=HEADERS, json={"id": proposal["id"]}
        )
        assert result.json() == {"confirmed": True, "message": "Kitchen lamp is on."}
        assert len(writes) == 1 and len(verifies) == 3
        assert (
            client.post(
                BASE + "confirm", headers=HEADERS, json={"id": proposal["id"]}
            ).status_code
            == 409
        )
        assert len(writes) == 1
        off = propose(client, "תכבה את kitchen lamp")["proposal"]
        assert off["direction"] == "off"
        assert (
            client.put(
                BASE + "allowlist", headers=HEADERS, json={"ids": []}
            ).status_code
            == 200
        )
        assert (
            client.post(
                BASE + "confirm", headers=HEADERS, json={"id": off["id"]}
            ).status_code
            == 409
        )
        assert len(writes) == 1


def test_does_not_claim_success_when_state_is_not_confirmed(tmp_path):
    client, writes, _, _, _ = fake_instance(tmp_path, status_confirms=False)
    with client:
        assert setup(client).status_code == 200
        assert (
            client.put(
                BASE + "allowlist", headers=HEADERS, json={"ids": [LAMP]}
            ).status_code
            == 200
        )
        proposal = propose(client)["proposal"]
        response = client.post(
            BASE + "confirm", headers=HEADERS, json={"id": proposal["id"]}
        )
        assert response.json()["confirmed"] is False and len(writes) == 1


def test_actual_websocket_identity_handshake_blocks_admin():
    async def check():
        async def fake_socket(ws):
            await ws.send(json.dumps({"type": "auth_required"}))
            auth = json.loads(await ws.recv())
            await ws.send(json.dumps({"type": "auth_ok"}))
            assert json.loads(await ws.recv()) == {"id": 1, "type": "auth/current_user"}
            admin = auth["access_token"] != TOKEN
            await ws.send(
                json.dumps(
                    {
                        "id": 1,
                        "type": "result",
                        "success": True,
                        "result": {"is_owner": False, "is_admin": admin},
                    }
                )
            )

        async with serve(fake_socket, "127.0.0.1", 0) as server:
            port = server.sockets[0].getsockname()[1]
            host = Host("http", "localhost", port, "127.0.0.1")
            await verify_non_admin(host, TOKEN)
            with pytest.raises(HomeError, match="Admin and owner tokens"):
                await verify_non_admin(host, "admin_mock")

    asyncio.run(check())
