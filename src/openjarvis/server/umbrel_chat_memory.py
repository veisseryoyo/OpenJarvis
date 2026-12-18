"""Bounded, local-only Umbrel chat archives. No provider is used for storage."""

from __future__ import annotations

import json
import os
import sqlite3
import tempfile
from contextlib import closing, contextmanager
from pathlib import Path
from time import time
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

MAX_ARCHIVES = 100
MAX_ARCHIVE_BYTES = 256 * 1024
TITLE = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
]
PIN = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)
]


class ChatMemoryError(Exception):
    def __init__(self, status: int, message: str) -> None:
        self.status = status
        self.message = message


class SavedMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Literal["user", "assistant"]
    content: Annotated[str, StringConstraints(min_length=1, max_length=40000)]
    timestamp: Annotated[int, Field(ge=0, le=4102444800000)]


class ChatSnapshot(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: TITLE
    pins: Annotated[list[PIN], Field(max_length=10)]
    messages: Annotated[list[SavedMessage], Field(max_length=150)] | None = None
    revision: Annotated[int, Field(ge=0, le=2147483647)]


class ChatMemory:
    def __init__(self, directory: Path) -> None:
        self.path = directory / "chat-memory.sqlite3"

    @contextmanager
    def database(self):
        self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.path.touch(mode=0o600, exist_ok=True)
        with closing(sqlite3.connect(self.path, timeout=3)) as db, db:
            db.execute("PRAGMA secure_delete=ON")
            db.execute(
                """CREATE TABLE IF NOT EXISTS archive (
                    id TEXT PRIMARY KEY, title TEXT NOT NULL, pins TEXT NOT NULL,
                    pin_count INTEGER NOT NULL, transcript TEXT, turns INTEGER NOT NULL,
                    revision INTEGER NOT NULL, updated INTEGER NOT NULL
                )"""
            )
            yield db

    def list(self) -> list[dict]:
        if not self.path.is_file():
            return []
        with self.database() as db:
            return [
                dict(
                    id=key,
                    title=title,
                    pin_count=pins,
                    message_count=turns,
                    saved_history=bool(saved),
                    revision=revision,
                    updated=updated,
                )
                for key, title, pins, turns, saved, revision, updated in db.execute(
                    "SELECT id,title,pin_count,turns,transcript IS NOT NULL,"
                    "revision,updated "
                    "FROM archive ORDER BY updated DESC,id LIMIT ?",
                    (MAX_ARCHIVES,),
                )
            ]

    def read(self, key: str) -> dict | None:
        if not self.path.is_file():
            return None
        with self.database() as db:
            row = db.execute(
                "SELECT title,pins,transcript,revision FROM archive WHERE id=?", (key,)
            ).fetchone()
            if not row:
                return None
            title, pins, transcript, revision = row
            return dict(
                id=key,
                title=title,
                pins=json.loads(pins),
                revision=revision,
                messages=json.loads(transcript) if transcript is not None else None,
            )

    def write(self, key: str, snapshot: ChatSnapshot) -> dict:
        record = snapshot.model_dump(mode="json")
        if not snapshot.pins and snapshot.messages is None:
            raise ChatMemoryError(
                422, "Pin a note or choose to save the transcript first."
            )
        pins = json.dumps(record["pins"], ensure_ascii=False)
        turns = record["messages"]
        transcript = (
            json.dumps(turns, ensure_ascii=False) if turns is not None else None
        )
        if len(pins.encode()) + len((transcript or "").encode()) > MAX_ARCHIVE_BYTES:
            raise ChatMemoryError(
                413, "This chat is too large to save. Start a new chat."
            )
        next_revision = snapshot.revision + 1
        updated = int(time() * 1000)
        with self.database() as db:
            db.execute("BEGIN IMMEDIATE")
            existing = db.execute(
                "SELECT revision FROM archive WHERE id=?", (key,)
            ).fetchone()
            if (
                existing
                and existing[0] != snapshot.revision
                or not existing
                and snapshot.revision
            ):
                raise ChatMemoryError(
                    409, "This saved chat changed. Open it again before saving."
                )
            if (
                not existing
                and db.execute("SELECT COUNT(*) FROM archive").fetchone()[0]
                >= MAX_ARCHIVES
            ):
                raise ChatMemoryError(
                    409, "Saved chats are full. Delete a saved chat first."
                )
            db.execute(
                """INSERT INTO archive VALUES (?,?,?,?,?,?,?,?)
                   ON CONFLICT(id) DO UPDATE SET
                   title=excluded.title,pins=excluded.pins,pin_count=excluded.pin_count,
                   transcript=excluded.transcript,turns=excluded.turns,
                   revision=excluded.revision,updated=excluded.updated""",
                (
                    key,
                    snapshot.title,
                    pins,
                    len(snapshot.pins),
                    transcript,
                    len(turns or []),
                    next_revision,
                    updated,
                ),
            )
        return {"id": key, **record, "revision": next_revision}

    def delete(self, key: str, expected: int) -> None:
        if not self.path.is_file():
            return
        with self.database() as db:
            db.execute("BEGIN IMMEDIATE")
            existing = db.execute(
                "SELECT revision FROM archive WHERE id=?", (key,)
            ).fetchone()
            if not existing:
                return
            if expected != existing[0]:
                raise ChatMemoryError(
                    409, "This saved chat changed. Open it again before deleting."
                )
            db.execute("DELETE FROM archive WHERE id=?", (key,))


class FirebaseConfig(BaseModel):
    """Only public Firebase Web app settings, never a service-account secret."""

    model_config = ConfigDict(extra="forbid")
    projectId: Annotated[
        str, StringConstraints(pattern=r"^[a-z][a-z0-9-]{4,28}[a-z0-9]$")
    ]
    apiKey: Annotated[str, StringConstraints(pattern=r"^AIza[A-Za-z0-9_-]{35}$")]
    appId: Annotated[
        str, StringConstraints(pattern=r"^1:[0-9]{3,20}:web:[a-f0-9]{6,64}$")
    ]


class FirebaseSettings:
    def __init__(self, directory: Path) -> None:
        self.path = directory / "chat-firebase.json"

    def read(self) -> dict | None:
        try:
            return FirebaseConfig.model_validate_json(
                self.path.read_text()
            ).model_dump()
        except FileNotFoundError:
            return None

    def save(self, config: FirebaseConfig) -> dict:
        self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        fd, name = tempfile.mkstemp(prefix=".firebase-", dir=self.path.parent)
        try:
            with os.fdopen(fd, "w") as file:
                file.write(config.model_dump_json())
                file.flush()
                os.fsync(file.fileno())
            os.replace(name, self.path)
        finally:
            Path(name).unlink(missing_ok=True)
        return config.model_dump()
