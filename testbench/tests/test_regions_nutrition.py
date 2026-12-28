"""Duplicate-region handling, identity confirmation, USDA mapping/lookup and nutrient maths.
The nutrition DB here holds *test fixture* rows (invented numbers, tmp file); the shipped DB only ever comes from the USDA API."""
import numpy as np
import pytest
from fastapi.testclient import TestClient

from testbench.main import create_app
from testbench.nutrition import NutritionService, connect, serving_nutrition, MACRO_FIELDS, MICRO_FIELDS
from testbench.regions import group_by_mask_overlap, mask_iou
from .conftest import circle_mask, detection, jpeg_bytes, make_pipeline, rect_mask

SHAPE = (200, 300)


# ------------------------------------------------------------------ duplicate grouping
def test_strongly_overlapping_masks_form_one_region_with_highest_confidence_primary():
    a, b = rect_mask(SHAPE, 20, 20, 100, 100), rect_mask(SHAPE, 22, 22, 100, 100)
    groups = group_by_mask_overlap([(1, 0.5, a), (2, 0.9, b)], 0.7)
    assert [[sid for sid, _ in g] for g in groups] == [[2, 1]]


def test_adjacent_portions_with_overlapping_boxes_stay_separate():
    # two diagonal discs: bounding boxes overlap heavily, masks barely touch
    a, b = circle_mask(SHAPE, 60, 60, 40), circle_mask(SHAPE, 120, 120, 40)
    ba, bb = detection(0, a).box_xyxy, detection(1, b).box_xyxy
    assert min(ba[2], bb[2]) > max(ba[0], bb[0]) and min(ba[3], bb[3]) > max(ba[1], bb[1])   # boxes really overlap
    assert mask_iou(a, b) < 0.1
    assert len(group_by_mask_overlap([(1, 0.9, a), (2, 0.8, b)], 0.7)) == 2


def test_small_item_inside_a_large_one_is_not_a_duplicate():
    big, small = rect_mask(SHAPE, 10, 10, 200, 150), rect_mask(SHAPE, 50, 50, 70, 70)
    assert len(group_by_mask_overlap([(1, 0.9, big), (2, 0.8, small)], 0.7)) == 2


def test_chain_of_overlaps_does_not_merge_ends():
    m = [rect_mask(SHAPE, x, 20, x + 100, 120) for x in (0, 40, 80)]
    groups = group_by_mask_overlap([(1, 0.9, m[0]), (2, 0.8, m[1]), (3, 0.7, m[2])], 0.4)
    assert [[sid for sid, _ in g] for g in groups] == [[1, 2], [3]]        # 3 overlaps 2 but not the primary 1


# ------------------------------------------------------------------ fixtures
@pytest.fixture
def nutri(tmp_path):
    db = tmp_path / "n.sqlite"
    conn = connect(db)
    rows = [(1001, "Test rice, raw", "SR Legacy", "raw", 360.0, 7.0, 80.0, 0.6),
            (1002, "Test rice, cooked", "SR Legacy", "cooked", 130.0, 2.7, 28.0, 0.3),
            (2001, "Test apple, raw", "Foundation", "raw", 52.0, 0.3, 14.0, None)]
    for r in rows:
        conn.execute("INSERT INTO foods (fdc_id, description, data_source, preparation, energy_kcal, protein_g, carbs_g, fat_g, energy_basis, imported_at) VALUES (?,?,?,?,?,?,?,?,'reported','2026-01-01')", r)
    for tax, label, fdc in [("foodseg103", "red thing", 1001), ("foodseg103", "red thing", 1002), ("foodseg103", "blue thing", 2001),
                            ("food101", "red", 2001)]:
        conn.execute("INSERT INTO label_map VALUES (?,?,?)", (tax, label, fdc))
    conn.commit()
    return NutritionService(db)


@pytest.fixture
def client(nutri):
    img = np.full((200, 300, 3), 128, dtype=np.uint8)
    a, a2, b = rect_mask(SHAPE, 20, 20, 100, 100), rect_mask(SHAPE, 22, 22, 100, 100), circle_mask(SHAPE, 220, 120, 40)
    img[a], img[b] = (255, 0, 0), (0, 0, 255)
    dets = [detection(0, a, class_id=0, name="red-thing", conf=0.9), detection(1, a2, class_id=3, name="egg tart", conf=0.6),
            detection(2, b, class_id=2, name="blue-thing", conf=0.8)]
    pipe, _, _ = make_pipeline(detections=dets)
    with TestClient(create_app(pipeline=pipe, nutrition=nutri)) as c:
        c.img = jpeg_bytes(img, 100)
        r = c.post("/api/inference", files=[("files", ("m.jpg", c.img, "image/jpeg"))])
        c.res = r.json()["items"][0]["result"]
        c.rid = c.res["result_id"]
        yield c


def url(c, region, tail):
    return f"/api/results/{c.rid}/regions/{region}/{tail}"


# ------------------------------------------------------------------ pipeline integration
def test_duplicates_collapse_to_regions_but_originals_are_kept(client):
    res = client.res
    assert len(res["segments"]) == 3 and len(res["regions"]) == 2 and res["num_regions"] == 2
    r1 = res["regions"][0]
    assert r1["primary_segment_id"] == 1 and r1["segment_ids"] == [1, 2] and r1["duplicate_segment_ids"] == [2]
    seg2 = res["segments"][1]
    assert seg2["region_id"] == 1 and seg2["duplicate_of"] == 1 and seg2["mask_iou_with_primary"] > 0.7
    assert {c["label"] for c in r1["candidates"] if c["source"] == "yolo"} == {"red thing", "egg tart"}
    assert any(c["source"] == "mobilenet" for c in r1["candidates"])          # compare mode adds dish suggestions
    # a region is auto-confirmed exactly when the decision rule picked a food; the rest wait for the user
    assert all((r["status"] == "confirmed") == bool(r["decision"]["pick"]) for r in res["regions"])
    assert all(r["identity"] is None for r in res["regions"] if not r["decision"]["pick"])
    # backward compatible fields untouched
    assert {"id", "predictions", "top1", "primary_identity", "yolo_feedback"} <= set(res["segments"][0])


def test_yolo_only_regions_have_no_dish_suggestions(client):
    r = client.post("/api/inference", files=[("files", ("m.jpg", client.img, "image/jpeg"))], data={"mode": "yolo_only"})
    regions = r.json()["items"][0]["result"]["regions"]
    assert len(regions) == 2 and all(c["source"] == "yolo" for reg in regions for c in reg["candidates"])


# ------------------------------------------------------------------ confirmation
def test_confident_region_is_auto_confirmed_then_user_corrects_and_unconfirms(client):
    assert client.get(f"/api/results/{client.rid}").json()["regions"][1]["status"] == "confirmed"      # YOLO 0.8 >= CONFIDENT
    r = client.put(url(client, 2, "identity"), json={"label": "blue-thing", "taxonomy": "foodseg103"})
    assert r.status_code == 200 and r.json()["status"] == "confirmed" and r.json()["identity"]["from_suggestion"] is True
    assert r.json()["nutrition"]["status"] == "ok" and r.json()["nutrition"]["usda_record"]["fdc_id"] == 2001   # single record -> used
    # correction to a custom label: unmapped, not a guess
    r = client.put(url(client, 2, "identity"), json={"label": "family stew", "taxonomy": "custom"})
    assert r.json()["identity"]["from_suggestion"] is False and r.json()["nutrition"]["status"] == "unmapped"
    assert r.json()["nutrition"]["per_100g"] is None
    # un-confirm
    r = client.delete(url(client, 2, "identity"))
    assert r.json()["status"] == "needs_confirmation" and r.json()["nutrition"]["per_100g"] is None


def test_label_must_belong_to_its_taxonomy(client):
    r = client.put(url(client, 1, "identity"), json={"label": "unobtainium", "taxonomy": "foodseg103"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "unknown_label"
    assert client.put(url(client, 9, "identity"), json={"label": "red-thing"}).status_code == 404


# ------------------------------------------------------------------ USDA selection + nutrient maths
def test_multiple_usda_records_require_an_explicit_choice(client):
    n = client.put(url(client, 1, "identity"), json={"label": "red thing"}).json()["nutrition"]
    assert n["status"] == "needs_usda_selection" and n["per_100g"] is None and n["usda_record"] is None
    assert {c["preparation"] for c in n["usda_candidates"]} == {"raw", "cooked"}
    bad = client.put(url(client, 1, "identity"), json={"label": "red thing", "fdc_id": 2001})
    assert bad.status_code == 422 and bad.json()["error"]["code"] == "invalid_fdc_id"
    n = client.put(url(client, 1, "identity"), json={"label": "red thing", "fdc_id": 1002}).json()["nutrition"]
    assert n["status"] == "ok" and n["usda_record"]["preparation"] == "cooked" and n["per_100g"]["energy_kcal"] == 130.0
    assert n["serving"] is None and "weight" in n["serving_message"]


def test_serving_needs_a_valid_manual_weight(client):
    client.put(url(client, 1, "identity"), json={"label": "red thing", "fdc_id": 1002})
    r = client.put(url(client, 1, "portion"), json={"weight_g": 150})
    serving = r.json()["nutrition"]["serving"]
    assert {k: serving[k] for k in MACRO_FIELDS} == {"energy_kcal": 195.0, "protein_g": 4.05, "carbs_g": 42.0, "fat_g": 0.45}
    assert all(serving[k] is None for k in MICRO_FIELDS)          # not in this fixture = unknown, never 0
    for bad in (0, -5, 10_000):
        assert client.put(url(client, 1, "portion"), json={"weight_g": bad}).status_code == 422
    assert client.put(url(client, 1, "portion"), json={"weight_g": None}).json()["nutrition"]["serving"] is None


def test_missing_nutrient_stays_null_not_zero(nutri):
    assert nutri.food(2001)["per_100g"]["fat_g"] is None
    serving = serving_nutrition(nutri.food(2001)["per_100g"], 200)
    assert {k: serving[k] for k in MACRO_FIELDS} == {"energy_kcal": 104.0, "protein_g": 0.6, "carbs_g": 28.0, "fat_g": None}


def test_unmapped_and_empty_database(tmp_path):
    svc = NutritionService(tmp_path / "empty.sqlite")
    r = svc.lookup("foodseg103", "rice")
    assert r["status"] == "unmapped" and r["selected"] is None and r["candidates"] == []
    assert svc.lookup("custom", "rice")["status"] == "unmapped"


def test_meal_total_counts_each_region_once_and_lists_exclusions(client):
    client.put(url(client, 1, "identity"), json={"label": "red thing", "fdc_id": 1002, "weight_g": 100})
    client.put(url(client, 2, "identity"), json={"label": "blue thing"})        # confirmed, mapped, but no weight
    m = client.get(f"/api/results/{client.rid}/nutrition").json()
    assert m["totals"]["energy_kcal"] == 130.0                                   # duplicate segment 2 of region 1 not added
    assert [i["region_id"] for i in m["included_regions"]] == [1]
    assert m["excluded_regions"] == [{"region_id": 2, "label": "blue thing", "reason": "no portion weight entered"}]


def test_foods_listing(client):
    f = client.get("/api/nutrition/foods").json()
    assert f["foods"] and f["foods"][0].keys() >= {"taxonomy", "label", "num_usda_records"}


def test_contained_mask_merges_into_the_larger_region_when_containment_is_set():
    pizza, pepperoni, other = (np.zeros((20, 20), bool) for _ in range(3))
    pizza[:12, :12] = True; pepperoni[2:5, 2:5] = True; other[15:19, 15:19] = True
    items = [(1, 0.9, pepperoni), (2, 0.6, pizza), (3, 0.8, other)]
    assert len(group_by_mask_overlap(items, 0.7)) == 3                       # off by default: toppings stay separate
    groups = group_by_mask_overlap(items, 0.7, containment=0.8)
    assert [[sid for sid, _ in g] for g in groups] == [[2, 1], [3]]          # pizza stays primary even though pepperoni is more confident


def test_identity_decision_rules():
    from testbench.identity import decide
    assert decide("pizza", 0.3, "pizza", 0.08)["status"] == "agreed"                       # same food: agreement wins even when both are weak
    assert decide("hamburg", 0.5, "hamburger", 0.6)["status"] == "agreed"                  # via the SAME_FOOD map
    d = decide("sausage", 0.93, "waffles", 0.2)                                           # MobileNet drifts off: YOLO wins
    assert (d["status"], d["pick"]["label"]) == ("yolo_confident", "sausage")
    d = decide("cilantro mint", 0.4, "pizza", 0.92)                                       # YOLO drifts off: MobileNet wins
    assert (d["status"], d["pick"]["label"], d["pick"]["taxonomy"]) == ("mobilenet_confident", "pizza", "food101")
    assert decide("sausage", 0.95, "waffles", 0.95)["status"] == "conflict"
    assert decide("sausage", 0.5, "waffles", 0.5)["pick"] is None
    assert decide("sausage", 0.95, None, None)["status"] == "yolo_confident"              # yolo_only mode


def test_same_food_map_uses_real_food101_labels():
    import json
    from testbench.identity import SAME_FOOD
    from testbench.nutrition import norm_label
    names = {norm_label(n) for n in json.load(open("mobilenet_pipeline/models/class_names.json"))}
    assert {d for ds in SAME_FOOD.values() for d in ds} <= names


def test_auto_confirm_prefers_cooked_and_main_dish_needs_exactly_one_food(tmp_path):
    from pathlib import Path
    from testbench.identity import auto_confirm, decide
    from testbench.nutrition import NutritionService
    from testbench.records import InferenceRecord
    from testbench.regions import RegionRecord
    svc = NutritionService(Path(__file__).resolve().parents[1] / "data" / "nutrition.sqlite")
    def rec(*picks):
        r = InferenceRecord.__new__(InferenceRecord); r.segments = []
        r.regions = [RegionRecord(i, i, [i]) for i, _ in enumerate(picks, 1)]
        for g, p in zip(r.regions, picks):
            g.decision = decide(p, 0.95, None, None)
        return r
    one = rec("rice"); auto_confirm(one, svc)
    g = one.regions[0]
    assert g.status == "confirmed" and g.usda_fdc_id == 168878 and g.usda_auto_selected          # cooked rice, not raw
    assert one.main_region_id() == 1 and one.meal_type() == "single_dish"
    meal = rec("sausage", "egg", "rice")
    assert meal.main_region_id() is None and meal.meal_type() == "complete_meal"


def test_topping_in_a_hole_of_the_host_mask_still_merges_but_a_similar_sized_neighbour_does_not():
    slice_, pep, egg, bacon = (np.zeros((60, 60), bool) for _ in range(4))
    slice_[5:55, 5:55] = True; slice_[20:30, 20:30] = False; pep[20:30, 20:30] = True     # pepperoni = hole in the slice mask
    bacon[5:40, 5:25] = True; egg[10:40, 20:38] = True                                    # overlapping neighbours of similar size
    g = group_by_mask_overlap([(1, 0.9, pep), (2, 0.6, slice_)], 0.7, containment=0.8)
    assert [[sid for sid, _ in x] for x in g] == [[2, 1]]
    assert len(group_by_mask_overlap([(1, 0.9, egg), (2, 0.8, bacon)], 0.7, containment=0.8)) == 2


def test_rice_and_fried_rice_are_different_foods():
    from testbench.identity import decide
    d = decide("rice", 0.76, "fried rice", 0.76)                                   # no longer "agreed": both below CONFIDENT -> uncertain
    assert d["status"] == "uncertain" and d["pick"] is None
    d = decide("rice", 0.9, "fried rice", 0.9)
    assert d["status"] == "conflict"

