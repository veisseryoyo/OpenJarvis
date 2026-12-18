"""Optional, confirmation-gated control of selected Home Assistant lights."""

from __future__ import annotations

import asyncio
import ipaddress
import json
import os
import re
import secrets
import socket
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from websockets.asyncio.client import connect
from websockets.exceptions import WebSocketException

LAN_RANGES = tuple(
    ipaddress.IPv4Network(cidr)
    for cidr in (
        "10.0.0.0/8",
        "172.16.0.0/12",
        "192.168.0.0/16",
    )
)
LOCAL_HOSTNAME = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.local\Z")
ENTITY = re.compile(r"light\.[a-z0-9_]{1,75}\Z")
TOKEN = re.compile(r"[A-Za-z0-9_.-]{16,2300}\Z")
COMMANDS = (
    (re.compile(r"^(?:please )?(?:turn|switch) on (?:the )?(.{1,95})$"), "on"),
    (re.compile(r"^(?:please )?(?:turn|switch) off (?:the )?(.{1,95})$"), "off"),
    (re.compile(r"^(?:please )?(?:turn|switch) (?:the )?(.{1,95}) on$"), "on"),
    (re.compile(r"^(?:please )?(?:turn|switch) (?:the )?(.{1,95}) off$"), "off"),
    (re.compile(r"^(?:תדליק|הדלק|תדליקי) (?:את )?(.{1,95})$"), "on"),
    (re.compile(r"^(?:תכבה|כבה|תכבי) (?:את )?(.{1,95})$"), "off"),
)


class HomeError(Exception):
    def __init__(self, status: int, message: str) -> None:
        self.status, self.message = status, message


def local_ip(ip: str) -> bool:
    try:
        address = ipaddress.IPv4Address(ip)
    except ipaddress.AddressValueError:
        return False
    return any(address in subnet for subnet in LAN_RANGES)


@dataclass(frozen=True)
class Host:
    scheme: str
    hostname: str
    port: int
    ip: str

    @property
    def url(self) -> str:
        return f"{self.scheme}://{self.hostname}:{self.port}"

    @property
    def pinned_url(self) -> str:
        return f"{self.scheme}://{self.ip}:{self.port}"


async def parse_host(value: str, use_http: bool) -> Host:
    try:
        url = urlsplit(value.strip())
        name = (url.hostname or "").lower()
        if (
            url.scheme not in {"http", "https"}
            or url.username
            or url.password
            or url.query
            or url.fragment
            or url.path not in {"", "/"}
        ):
            raise ValueError
        port = url.port or (443 if url.scheme == "https" else 80)
        if port not in {80, 443, 8123}:
            raise ValueError
        if url.scheme == "http" and not use_http:
            raise HomeError(
                422, "Use HTTPS, or accept the local HTTP warning explicitly."
            )
        if local_ip(name):
            address = name
        elif LOCAL_HOSTNAME.fullmatch(name):
            loop = asyncio.get_running_loop()
            resolved = await asyncio.wait_for(
                loop.getaddrinfo(
                    name, port, family=socket.AF_INET, type=socket.SOCK_STREAM
                ),
                3,
            )
            addresses = {str(row[4][0]) for row in resolved}
            if len(addresses) != 1 or not all(local_ip(ip) for ip in addresses):
                raise ValueError
            address = addresses.pop()
        else:
            raise ValueError
        return Host(url.scheme, name, port, address)
    except (ValueError, OSError, TimeoutError) as exc:
        raise HomeError(
            422,
            "Use the local Home Assistant IPv4 address or a reachable .local name, "
            "on port 80, 443 or 8123.",
        ) from exc


class NoRedirect(connect):
    def process_redirect(self, exc: Exception) -> Exception:
        return exc


async def verify_non_admin(host: Host, token: str) -> None:
    scheme = "wss" if host.scheme == "https" else "ws"
    address = f"{scheme}://{host.hostname}:{host.port}/api/websocket"
    options = {"server_hostname": host.hostname} if scheme == "wss" else {}
    try:
        async with (
            asyncio.timeout(7),
            NoRedirect(
                address,
                host=host.ip,
                port=host.port,
                proxy=None,
                open_timeout=4,
                close_timeout=1,
                max_size=65536,
                **options,
            ) as ws,
        ):
            hello = json.loads(await ws.recv())
            if hello.get("type") != "auth_required":
                raise HomeError(
                    502, "That address did not respond like Home Assistant."
                )
            await ws.send(json.dumps({"type": "auth", "access_token": token}))
            status = json.loads(await ws.recv())
            if status.get("type") != "auth_ok":
                raise HomeError(403, "Home Assistant did not accept the token.")
            await ws.send(json.dumps({"id": 1, "type": "auth/current_user"}))
            reply = json.loads(await ws.recv())
            user = reply.get("result") or {}
            if (
                reply.get("id") != 1
                or reply.get("success") is not True
                or not isinstance(user, dict)
            ):
                raise HomeError(
                    403,
                    "Could not verify the Home Assistant user. No token was accepted.",
                )
            if user.get("is_admin") is not False or user.get("is_owner") is not False:
                raise HomeError(
                    403,
                    "Use a dedicated non-admin Home Assistant user. "
                    "Admin and owner tokens are not accepted.",
                )
    except (
        WebSocketException,
        OSError,
        TimeoutError,
        ValueError,
        AttributeError,
    ) as exc:
        raise HomeError(
            502,
            "Could not verify Home Assistant. Check the URL and trusted certificate.",
        ) from exc


class HomeBridge:
    def __init__(self, root: Path, transport=None, verify=verify_non_admin):
        self.root = root
        self.path = root / "home-assistant.json"
        self.transport = transport
        self.verify = verify
        self.lock = asyncio.Lock()
        self.pending: dict[str, dict] = {}

    def read(self) -> dict | None:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return None

    def store(self, config: dict) -> None:
        self.root.mkdir(mode=0o700, parents=True, exist_ok=True)
        fd, temp = tempfile.mkstemp(prefix=".home-", dir=self.root)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as out:
                json.dump(config, out, ensure_ascii=False)
                out.flush()
                os.fsync(out.fileno())
            os.replace(temp, self.path)
        finally:
            Path(temp).unlink(missing_ok=True)
        self.pending.clear()

    @staticmethod
    def describe(config: dict | None) -> dict:
        if not config:
            return {"connected": False, "url": "", "approved": []}
        return {"connected": True, "url": config["url"], "approved": config["approved"]}

    def required(self) -> dict:
        config = self.read()
        if not config:
            raise HomeError(409, "Connect Home Assistant in Settings first.")
        return config

    async def request(self, config: dict, method: str, path: str, *, body=None):
        host = Host(**config["host"])
        if not local_ip(host.ip):
            raise HomeError(409, "Reconnect Home Assistant using a local address.")
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(5),
            trust_env=False,
            follow_redirects=False,
            transport=self.transport,
        ) as client:
            try:
                async with client.stream(
                    method,
                    host.pinned_url + path,
                    json=body,
                    headers={
                        "Authorization": "Bearer " + config["token"],
                        "Host": f"{host.hostname}:{host.port}",
                    },
                    extensions={"sni_hostname": host.hostname},
                ) as response:
                    if response.status_code in {401, 403}:
                        raise HomeError(
                            403, "The Home Assistant user cannot access this device."
                        )
                    if not response.is_success:
                        raise HomeError(
                            502, "Home Assistant did not accept the request."
                        )
                    if method == "POST":
                        return None
                    result = bytearray()
                    async for chunk in response.aiter_bytes():
                        if len(result) + len(chunk) > 3 * 1024 * 1024:
                            raise HomeError(
                                502, "Home Assistant returned too much data."
                            )
                        result.extend(chunk)
                    return json.loads(result)
            except (httpx.RequestError, ValueError) as exc:
                raise HomeError(
                    502, "Could not reach Home Assistant or read its reply."
                ) from exc

    @staticmethod
    def light(row) -> dict | None:
        if not isinstance(row, dict):
            return None
        id_ = row.get("entity_id")
        if not isinstance(id_, str) or not ENTITY.fullmatch(id_):
            return None
        attributes = row.get("attributes")
        if isinstance(attributes, dict) and (
            isinstance(attributes.get("entity_id"), (list, tuple))
            or attributes.get("is_group") is True
        ):
            return None
        name = attributes.get("friendly_name") if isinstance(attributes, dict) else None
        if not isinstance(name, str):
            name = id_.split(".")[1].replace("_", " ")
        name = "".join(ch for ch in name if ch.isprintable())[:80].strip() or id_
        return {"id": id_, "name": name}

    async def entities(self, config: dict) -> list[dict]:
        rows = await self.request(config, "GET", "/api/states")
        if not isinstance(rows, list):
            raise HomeError(502, "Home Assistant returned an invalid device list.")
        lights = [device for row in rows if (device := self.light(row))]
        return sorted(lights, key=lambda row: row["name"].casefold())[:300]

    async def setup(self, details: dict) -> dict:
        url, token = details.get("url"), details.get("token")
        if (
            not isinstance(url, str)
            or len(url) > 200
            or not isinstance(token, str)
            or not TOKEN.fullmatch(token.strip())
        ):
            raise HomeError(
                422, "Enter a local Home Assistant URL and a long-lived token."
            )
        host = await parse_host(url, details.get("accept_http") is True)
        async with self.lock:
            await self.verify(host, token.strip())
            config = dict(
                url=host.url, token=token.strip(), approved=[], host=vars(host)
            )
            lights = await self.entities(config)
            self.store(config)
        return {**self.describe(config), "lights": lights}

    async def approve(self, ids: list) -> dict:
        if (
            not isinstance(ids, list)
            or len(ids) > 24
            or not all(isinstance(item, str) and ENTITY.fullmatch(item) for item in ids)
        ):
            raise HomeError(422, "Select up to 24 lights available in Home Assistant.")
        async with self.lock:
            config = self.required()
            await self.verify(Host(**config["host"]), config["token"])
            discovered = {item["id"]: item for item in await self.entities(config)}
            if any(id_ not in discovered for id_ in ids):
                raise HomeError(
                    409, "A selected light is no longer available. Reload the list."
                )
            config["approved"] = [discovered[id_] for id_ in sorted(set(ids))]
            self.store(config)
        return self.describe(config)

    @staticmethod
    def normalize(value: str) -> str:
        return " ".join(value.casefold().strip().rstrip(".?!").split())

    def plan(self, utterance: str) -> dict:
        text = self.normalize(utterance)
        found = next(
            (
                (parsed[1], kind)
                for pattern, kind in COMMANDS
                if (parsed := pattern.fullmatch(text))
            ),
            None,
        )
        if found is None:
            return {"matched": False}
        target, direction = found
        config = self.read()
        if config is None:
            return {
                "matched": True,
                "error": "Connect Home Assistant in Settings first.",
            }
        approved = [
            light
            for light in config["approved"]
            if target
            in {
                self.normalize(light["name"]),
                light["id"],
                light["id"].split(".")[1].replace("_", " "),
            }
        ]
        if len(approved) != 1:
            return {
                "matched": True,
                "error": "Name one approved light. Approve lights in Settings first.",
            }
        now = time.monotonic()
        self.pending = {
            id_: item for id_, item in self.pending.items() if item["expires"] > now
        }
        if len(self.pending) >= 64:
            raise HomeError(
                429, "Too many pending confirmations. Try again in a minute."
            )
        light = approved[0]
        id_ = secrets.token_urlsafe(22)
        self.pending[id_] = {
            "expires": now + 60,
            "light": light,
            "direction": direction,
        }
        return {
            "matched": True,
            "proposal": {"id": id_, "name": light["name"], "direction": direction},
        }

    async def execute(self, id_: str) -> dict:
        async with self.lock:
            item = self.pending.pop(id_, None)
            if not item or item["expires"] < time.monotonic():
                raise HomeError(
                    409, "Confirmation expired. Ask again to get a new one."
                )
            config = self.required()
            light, direction = item["light"], item["direction"]
            if light not in config["approved"]:
                raise HomeError(403, "This light is no longer approved.")
            await self.verify(Host(**config["host"]), config["token"])
            path = "/api/states/" + light["id"]
            previous = await self.request(config, "GET", path)
            if self.light(previous) != light or previous.get("state") not in {
                "on",
                "off",
            }:
                raise HomeError(
                    409,
                    "The approved light changed or is unavailable. No action was sent.",
                )
            if previous["state"] == direction:
                return {
                    "confirmed": True,
                    "message": f"{light['name']} was already {direction}.",
                }
            try:
                await self.request(
                    config,
                    "POST",
                    f"/api/services/light/turn_{direction}",
                    body={"entity_id": light["id"]},
                )
            except HomeError as exc:
                if exc.status == 403:
                    raise
                return {
                    "confirmed": False,
                    "message": (
                        "Could not verify whether Home Assistant received the request. "
                        "Check the light before trying again."
                    ),
                }
            for _ in range(3):
                try:
                    current = await self.request(config, "GET", path)
                except HomeError:
                    break
                if isinstance(current, dict) and current.get("state") == direction:
                    return {
                        "confirmed": True,
                        "message": f"{light['name']} is {direction}.",
                    }
                await asyncio.sleep(0.35)
            return {
                "confirmed": False,
                "message": (
                    "Home Assistant accepted the request, "
                    "but the light state was not confirmed."
                ),
            }
