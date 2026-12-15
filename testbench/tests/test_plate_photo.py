import numpy as np

from testbench.plate_analysis import PlateGeometry
from testbench.plate_registry import PlateRegistry


def test_auto_diameter_and_photo(tmp_path):
    reg = PlateRegistry(tmp_path / "meals.db")
    rgb = np.full((480, 640, 3), 200, np.uint8)
    add = lambda r, d: reg.add(name="p", weight_g=300, diameter_mm=d, camera_id="c", rgb=rgb, geo=PlateGeometry(320, 240, r, 640, 480))
    assert add(100, None)["diameter_mm"] is None          # no reference yet
    add(200, 260.0)                                       # typed: the reference
    p = add(150, None)
    assert p["diameter_mm"] == 195.0 and p["image_url"] is None
    reg.image_path(p["id"]).parent.mkdir(exist_ok=True)
    reg.image_path(p["id"]).write_bytes(b"png")
    assert reg.get(p["id"])["image_url"] == f"/api/plates/{p['id']}/image"
    assert reg.delete(p["id"]) and not reg.image_path(p["id"]).exists()


def test_scale_survives_deletion_and_rename(tmp_path):
    reg = PlateRegistry(tmp_path / "meals.db")
    rgb = np.full((480, 640, 3), 200, np.uint8)
    add = lambda r, d: reg.add(name="p", weight_g=300, diameter_mm=d, camera_id="c", rgb=rgb, geo=PlateGeometry(320, 240, r, 640, 480))
    ref = add(200, 260.0)
    assert reg.delete(ref["id"])
    p = add(150, None)
    assert p["diameter_mm"] == 195.0
    assert reg.rename(p["id"], " Bowl ")["name"] == "Bowl" and reg.rename("nope", "x") is None
