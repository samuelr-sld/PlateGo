"""POST /api/system/shutdown: only when enabled (the Pi), and only with the pairing token."""
from dataclasses import replace

from fastapi.testclient import TestClient

from testbench import main
from testbench.config import Settings

TOKEN = "t" * 24
URL = "/api/system/shutdown"


def client(tmp_path, monkeypatch, allow, peer="100.64.0.2"):
    monkeypatch.setenv("PLATEGO_AI_TOKEN", TOKEN)
    calls = []
    monkeypatch.setattr(main.threading, "Timer", lambda delay, fn: type("T", (), {"start": lambda self: calls.append(fn)})())
    s = replace(Settings(), host="100.64.0.1", allow_shutdown=allow, meals_db=tmp_path / "m.sqlite", camera_state_file=tmp_path / "c.json")
    return TestClient(main.create_app(settings=s, pipeline=object()), base_url="http://100.64.0.1:8000", client=(peer, 50000)), calls


def test_shutdown_needs_the_token(tmp_path, monkeypatch):
    for peer in ("100.64.0.2", "127.0.0.1"):
        c, calls = client(tmp_path, monkeypatch, allow=True, peer=peer)
        assert c.post(URL).status_code == 401 and calls == []
        assert c.post(URL, headers={"Authorization": f"Bearer {TOKEN}"}).status_code == 202
        assert calls == [main._power_off]


def test_shutdown_is_off_unless_enabled(tmp_path, monkeypatch):
    c, calls = client(tmp_path, monkeypatch, allow=False)
    assert c.post(URL, headers={"Authorization": f"Bearer {TOKEN}"}).status_code in (404, 405) and calls == []
