"""Explicitly saved Jarvis notes. No inference provider is involved in storage."""

from __future__ import annotations

import os
import re
import sqlite3
from contextlib import closing, contextmanager
from pathlib import Path
from time import time
from typing import Iterator

_WORD = re.compile(r"[^\W_]{2,}", re.UNICODE)
_COMMON = frozenset(
    (
        "with from have this that what my your about the remember only "
        "לי שלי מה על איך אם גם את כל זה הוא של אני שיש היה תזכור לגבי"
    ).split()
)


def words(text: str) -> set[str]:
    return set(_WORD.findall(text.casefold())) - _COMMON


class MemoryBank:
    def __init__(self, directory: Path) -> None:
        self.directory = directory
        self.path = directory / "memory.sqlite3"

    @contextmanager
    def database(self) -> Iterator[sqlite3.Connection]:
        self.directory.mkdir(mode=0o700, exist_ok=True, parents=True)
        try:
            fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        except FileExistsError:
            pass
        else:
            os.close(fd)
        with closing(sqlite3.connect(self.path, timeout=3)) as db, db:
            db.execute("PRAGMA secure_delete=ON")
            db.execute("""CREATE TABLE IF NOT EXISTS notes (
                id INTEGER PRIMARY KEY, text TEXT UNIQUE NOT NULL,
                added INTEGER NOT NULL
            )""")
            yield db

    def list(self) -> list[dict]:
        if not self.path.is_file():
            return []
        with self.database() as db:
            return [
                {"id": id_, "text": text, "added": added}
                for id_, text, added in db.execute(
                    "SELECT id, text, added FROM notes ORDER BY added DESC, id DESC"
                )
            ]

    def add(self, text: str) -> dict | None:
        with self.database() as db:
            db.execute("BEGIN IMMEDIATE")
            existing = db.execute(
                "SELECT id, added FROM notes WHERE text = ?", (text,)
            ).fetchone()
            if existing:
                return {"id": existing[0], "text": text, "added": existing[1]}
            if db.execute("SELECT COUNT(*) FROM notes").fetchone()[0] >= 200:
                return None
            added = int(time())
            cursor = db.execute(
                "INSERT INTO notes(text, added) VALUES (?, ?)", (text, added)
            )
            return {"id": cursor.lastrowid, "text": text, "added": added}

    def remove(self, id_: int) -> bool:
        if not self.path.is_file():
            return False
        with self.database() as db:
            return db.execute("DELETE FROM notes WHERE id = ?", (id_,)).rowcount > 0

    def recall(self, prompt: str) -> list[str]:
        query = words(prompt)
        if not query:
            return []
        scored = [(len(query & words(row["text"])), row) for row in self.list()]
        ranked = sorted(scored, key=lambda item: (item[0], item[1]["id"]), reverse=True)
        return [item["text"] for count, item in ranked[:3] if count > 0]
