"""Meal sync API that replaces Firestore: same conflict rules as DietaryApp/data/sync.js, paged pull by seq."""
from dataclasses import replace

from fastapi.testclient import TestClient

from testbench.config import Settings
from testbench.main import create_app

TOKEN = "t" * 24
AUTH = {"Authorization": f"Bearer {TOKEN}"}


def app_client(tmp_path, monkeypatch, peer="127.0.0.1", host="127.0.0.1"):
    monkeypatch.setenv("PLATEGO_AI_TOKEN", TOKEN)
    s = replace(Settings(), host=host, meals_db=tmp_path / "m.sqlite", camera_state_file=tmp_path / "c.json")
    return TestClient(create_app(settings=s, pipeline=object()), base_url="http://192.168.1.8:8000", client=(peer, 50000))


def meal(mid="m1", **kw):
    return {"id": mid, "loggedAt": 1, "dayKey": "2026-12-11", "category": "lunch", "items": [{"name": "rice", "grams": 100}],
            "originalScan": {"boxes": [[1, 2], [3, 4]]}, "deletedAt": None, **kw}


def push(c, mid, edit, base=None, sent=(), uid="u1", **kw):
    return c.post(f"/api/sync/{uid}/meals/{mid}", json={"meal": meal(mid, **kw), "editId": edit, "baseRemoteRev": base, "sentEditIds": list(sent)})


def pull(c, uid="u1", after=0, limit=100):
    return c.get(f"/api/sync/{uid}/meals", params={"after": after, "limit": limit}).json()


def test_create_update_and_lost_ack_retry(tmp_path, monkeypatch):
    c = app_client(tmp_path, monkeypatch)
    assert push(c, "m1", "e1", base=7).json() == {"rev": 1}      # unseen meal: created at rev 1 even with an old Firestore base
    assert push(c, "m1", "e1", base=7).json() == {"rev": 1}      # retry of the same edit: same rev, no new version
    assert push(c, "m1", "e2", base=1).json() == {"rev": 2}
    got = pull(c)["meals"]
    assert len(got) == 1 and got[0]["rev"] == 2 and got[0]["lastEditId"] == "e2" and got[0]["ownerUid"] == "u1"
    assert got[0]["originalScan"] == {"boxes": [[1, 2], [3, 4]]}  # nested arrays survive (Firestore needed a JSON string)


def test_stale_base_conflicts_unless_newer_rev_is_ours(tmp_path, monkeypatch):
    c = app_client(tmp_path, monkeypatch)
    push(c, "m1", "e1")
    push(c, "m1", "e2", base=1, category="dinner")               # another phone moved it to rev 2
    r = push(c, "m1", "e3", base=1)
    assert r.status_code == 409 and r.json()["remote"]["category"] == "dinner" and r.json()["remote"]["rev"] == 2
    assert push(c, "m1", "e4", base=1, sent=["e2"]).json() == {"rev": 3}  # rev 2 was this phone's own unacked edit


def test_pull_pages_by_seq_and_returns_tombstones(tmp_path, monkeypatch):
    c = app_client(tmp_path, monkeypatch)
    for i in range(5):
        push(c, f"m{i}", f"e{i}")
    push(c, "m0", "e9", base=1, deletedAt=99)                     # delete = tombstone edit, moves m0 to the end
    p1 = pull(c, limit=3)
    p2 = pull(c, after=p1["cursor"], limit=3)
    ids = [m["id"] for m in p1["meals"] + p2["meals"]]
    assert ids == ["m1", "m2", "m3", "m4", "m0"]
    assert p2["meals"][-1]["deletedAt"] == 99
    assert pull(c, after=p2["cursor"]) == {"meals": [], "cursor": None}


def test_owners_are_isolated_and_ids_validated(tmp_path, monkeypatch):
    c = app_client(tmp_path, monkeypatch)
    push(c, "m1", "e1", uid="alice")
    assert pull(c, uid="bob")["meals"] == []
    assert push(c, "m1", "e1", uid="bad uid!").status_code == 422
    bad = c.post("/api/sync/u1/meals/m1", json={"meal": meal("other"), "editId": "e1"})
    assert bad.status_code == 422


def test_reachable_over_wifi_only_with_token(tmp_path, monkeypatch):
    c = app_client(tmp_path, monkeypatch, peer="192.168.1.50", host="0.0.0.0")
    assert c.get("/api/sync/u1/meals").status_code == 401
    assert c.get("/api/sync/u1/meals", headers=AUTH).status_code == 200
    assert c.get("/api/plates").status_code == 401                 # saved plates were blocked (403) for the phone before
    assert c.get("/api/plates", headers=AUTH).status_code == 200


def test_app_start_creates_no_db(tmp_path, monkeypatch):
    app_client(tmp_path, monkeypatch)
    assert not (tmp_path / "m.sqlite").exists()
