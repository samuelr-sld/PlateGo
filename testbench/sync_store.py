"""Meal backup for the phone, replacing Firestore: the phone's SQLite diary stays the source of truth and this keeps a copy.

Same rules the Firestore transaction in DietaryApp/data/sync.js used:
- a retry of an edit that already landed returns its rev (the ack was lost);
- an edit based on an older rev is refused with 409 + the stored meal, unless the newer rev is one of the phone's own sent edits;
- a meal we have never seen is created at rev 1 whatever base the phone sends (old outbox rows carry Firestore revs).
Pull pages by `seq`, a counter bumped on every write, so equal timestamps can never skip a row. Nothing is ever deleted:
`deletedAt` tombstones come back through pull like any other edit.
"""
from __future__ import annotations

import json
import re
import sqlite3
import threading
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

SCHEMA = """CREATE TABLE IF NOT EXISTS synced_meals (
    owner_uid TEXT NOT NULL, meal_id TEXT NOT NULL, seq INTEGER NOT NULL, rev INTEGER NOT NULL,
    last_edit_id TEXT NOT NULL, meal_json TEXT NOT NULL, PRIMARY KEY (owner_uid, meal_id))"""
MAX_MEAL_BYTES = 1_000_000
ID = dict(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_.:-]+$")


class SyncStore:
    def __init__(self, db_path: Path):
        self.path = Path(db_path)  # nothing touches disk until the first push or pull
        self._lock = threading.Lock()

    def _conn(self) -> sqlite3.Connection:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        c = sqlite3.connect(self.path, isolation_level=None)
        c.row_factory = sqlite3.Row
        c.execute(SCHEMA)
        c.execute("CREATE INDEX IF NOT EXISTS synced_meals_seq ON synced_meals (owner_uid, seq)")
        return c

    @staticmethod
    def _doc(r) -> dict:
        return {**json.loads(r["meal_json"]), "rev": r["rev"], "lastEditId": r["last_edit_id"]}

    def push(self, uid: str, meal_id: str, meal: dict, edit_id: str, base_rev: Optional[int], sent_edit_ids: list[str]) -> tuple[str, object]:
        """Returns ("ok", rev) or ("conflict", stored meal)."""
        body = {**meal, "id": meal_id, "ownerUid": uid}
        body.pop("rev", None), body.pop("lastEditId", None)
        with self._lock:
            c = self._conn()
            try:
                c.execute("BEGIN IMMEDIATE")
                r = c.execute("SELECT * FROM synced_meals WHERE owner_uid=? AND meal_id=?", (uid, meal_id)).fetchone()
                if r and r["last_edit_id"] == edit_id:
                    c.execute("COMMIT")
                    return "ok", r["rev"]
                if r and r["rev"] != base_rev and r["last_edit_id"] not in sent_edit_ids:
                    c.execute("COMMIT")
                    return "conflict", self._doc(r)
                rev = r["rev"] + 1 if r else 1
                seq = c.execute("SELECT COALESCE(MAX(seq), 0) + 1 FROM synced_meals").fetchone()[0]
                c.execute("INSERT OR REPLACE INTO synced_meals VALUES (?,?,?,?,?,?)",
                          (uid, meal_id, seq, rev, edit_id, json.dumps(body)))
                c.execute("COMMIT")
                return "ok", rev
            except BaseException:
                c.execute("ROLLBACK")
                raise
            finally:
                c.close()

    def pull(self, uid: str, after: int, limit: int) -> dict:
        if not self.path.exists():
            return {"meals": [], "cursor": None}
        with self._lock:
            c = self._conn()
            try:
                rows = c.execute("SELECT * FROM synced_meals WHERE owner_uid=? AND seq>? ORDER BY seq LIMIT ?", (uid, after, limit)).fetchall()
            finally:
                c.close()
        return {"meals": [self._doc(r) for r in rows], "cursor": rows[-1]["seq"] if rows else None}


class PushIn(BaseModel):
    meal: dict
    editId: str = Field(**ID)
    baseRemoteRev: Optional[int] = None
    sentEditIds: list[str] = Field(default_factory=list, max_length=1000)


def build_router(store: SyncStore) -> APIRouter:
    r = APIRouter(prefix="/api/sync")

    def check(value: str, what: str):
        if not (1 <= len(value) <= 128 and re.fullmatch(ID["pattern"], value)):
            raise HTTPException(422, f"invalid {what}")

    @r.post("/{uid}/meals/{meal_id}")
    def push(uid: str, meal_id: str, body: PushIn):
        check(uid, "uid"), check(meal_id, "meal id")
        if len(json.dumps(body.meal)) > MAX_MEAL_BYTES:
            raise HTTPException(413, "meal too large")
        if body.meal.get("id", meal_id) != meal_id:
            raise HTTPException(422, "meal.id does not match the URL")
        status, value = store.push(uid, meal_id, body.meal, body.editId, body.baseRemoteRev, body.sentEditIds)
        if status == "conflict":
            return JSONResponse({"error": "conflict", "remote": value}, status_code=409)
        return {"rev": value}

    @r.get("/{uid}/meals")
    def pull(uid: str, after: int = 0, limit: int = 100):
        check(uid, "uid")
        return store.pull(uid, max(after, 0), min(max(limit, 1), 500))

    return r
