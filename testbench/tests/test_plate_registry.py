"""Saved plates: matcher outcomes on synthetic plates, and the scale flow register -> recognise -> subtract."""
import pytest

from testbench.plate_analysis import PlateGeometry
from testbench.plate_registry import PlateRegistry
from .synthetic_plate import plate_scene
from .test_camera_api import make

H, W = 480, 640
R = 0.42 * min(H, W)


def geo(r=R):
    return PlateGeometry(W / 2, H / 2, r, W, H)


def scene(rim=(235, 235, 232), r=R, food=True, seed=0):
    return plate_scene(H, W, r=r, rim=rim, food=food, seed=seed)


@pytest.fixture
def reg(tmp_path):
    return PlateRegistry(tmp_path / "plates.sqlite")


def test_registered_plate_is_matched_with_food_on_it(reg):
    p = reg.add(name="White", weight_g=400, diameter_mm=260, camera_id="cam0", rgb=scene(food=False), geo=geo())
    m = reg.match(scene(seed=5), geo(), "cam0", gross_g=650, min_net_g=5)
    assert m["status"] == "matched" and m["plate"]["id"] == p["id"] and m["plate"]["weight_g"] == 400


def test_heavier_than_scale_reading_is_not_a_candidate(reg):
    reg.add(name="White", weight_g=400, diameter_mm=None, camera_id="cam0", rgb=scene(food=False), geo=geo())
    assert reg.match(scene(), geo(), "cam0", gross_g=402, min_net_g=5)["status"] == "none"


def test_different_colour_or_size_is_not_matched(reg):
    reg.add(name="White", weight_g=400, diameter_mm=None, camera_id="cam0", rgb=scene(food=False), geo=geo())
    assert reg.match(scene(rim=(40, 90, 200)), geo(), "cam0", 900, 5)["status"] == "none"
    small = R * 0.7
    assert reg.match(scene(r=small), geo(small), "cam0", 900, 5)["status"] == "none"


def test_look_alike_plates_with_different_weights_are_uncertain(reg):
    reg.add(name="A", weight_g=400, diameter_mm=None, camera_id="cam0", rgb=scene(food=False), geo=geo())
    reg.add(name="B", weight_g=520, diameter_mm=None, camera_id="cam0", rgb=scene(food=False, seed=9), geo=geo())
    m = reg.match(scene(), geo(), "cam0", 900, 5)
    assert m["status"] == "uncertain" and m["plate"] is None and len(m["candidates"]) == 2


def test_other_camera_is_ignored_and_delete_works(reg):
    p = reg.add(name="White", weight_g=400, diameter_mm=None, camera_id="cam1", rgb=scene(food=False), geo=geo())
    assert reg.match(scene(), geo(), "cam0", 900, 5)["status"] == "none"
    assert reg.delete(p["id"]) and reg.list() == []


def test_add_validates(reg):
    with pytest.raises(ValueError):
        reg.add(name=" ", weight_g=400, diameter_mm=None, camera_id=None, rgb=scene(), geo=geo())
    with pytest.raises(ValueError):
        reg.add(name="x", weight_g=0, diameter_mm=None, camera_id=None, rgb=scene(), geo=geo())


@pytest.fixture
def app_client(tmp_path):
    c, _, _ = make(tmp_path)
    yield c
    c.__exit__(None, None, None)


def test_scale_flow_register_then_scan_subtracts_plate(app_client):
    coord = app_client.app.state.scale
    r = app_client.post("/api/plates/registration", json={"name": "Dinner plate", "diameter_mm": 260})
    assert r.status_code == 200 and r.json()["status"] == "waiting"
    coord.handle("stable", 400.0)                     # the empty plate
    coord.join()
    reg = app_client.get("/api/plates/registration").json()["registration"]
    assert reg["status"] == "done", reg
    assert reg["plate"]["weight_g"] == 400.0 and reg["plate"]["diameter_mm"] == 260
    assert len(coord._scans) == 0                     # registering is not a meal scan
    assert [p["name"] for p in app_client.get("/api/plates").json()["plates"]] == ["Dinner plate"]

    coord.handle("empty", None)
    coord.handle("stable", 650.0)                     # same plate, now with food
    coord.join()
    scan = app_client.get("/api/scans/latest").json()["scan"]
    assert scan["status"] == "ready", scan
    assert scan["plate"]["status"] == "matched" and scan["plate"]["plate"]["name"] == "Dinner plate"
    assert scan["net_grams"] == 250.0 and scan["tare_g"] == 400.0
    area = scan["area"]
    assert area["plate_cm2"] == pytest.approx(530.9, abs=0.1)              # 260 mm plate saved at registration
    assert area["slices"][-1]["label"] == "empty"
    assert sum(x["plate_pct"] for x in area["slices"]) == pytest.approx(100, abs=0.5)
    assert all(x["cm2"] is not None for x in area["slices"])


def test_no_saved_plate_keeps_fallback_tare(app_client):
    coord = app_client.app.state.scale
    coord.handle("stable", 300.0)
    coord.join()
    scan = app_client.get("/api/scans/latest").json()["scan"]
    assert scan["plate"]["status"] == "none" and scan["net_grams"] == 300.0


def test_food_over_the_rim_never_picks_the_wrong_plate(reg):
    import cv2
    reg.add(name="White", weight_g=400, diameter_mm=None, camera_id="cam0", rgb=scene(food=False), geo=geo())
    reg.add(name="Blue", weight_g=520, diameter_mm=None, camera_id="cam0", rgb=scene(rim=(40, 90, 200), food=False), geo=geo())
    img = scene()
    cv2.circle(img, (int(W / 2 + 0.9 * R), int(H / 2)), int(0.3 * R), (190, 150, 60), -1)   # food spilling over the white rim
    m = reg.match(img, geo(), "cam0", 900, 5)
    assert m["status"] in ("matched", "uncertain")
    assert not (m["status"] == "matched" and m["plate"]["name"] == "Blue")
    if m["status"] == "matched":
        assert m["plate"]["name"] == "White"


def test_registration_expires_and_the_next_placement_is_a_meal(app_client, monkeypatch):
    import testbench.scale_scan as ss
    coord = app_client.app.state.scale
    monkeypatch.setattr(ss, "REGISTRATION_TIMEOUT_S", -1)
    app_client.post("/api/plates/registration", json={"name": "Late"})
    assert app_client.get("/api/plates/registration").json()["registration"]["status"] == "expired"
    coord.handle("stable", 300.0)
    coord.join()
    assert len(coord._scans) == 1 and app_client.get("/api/plates").json()["plates"] == []
