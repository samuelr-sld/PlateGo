"""Decide a region's food from YOLO (FoodSeg103) and MobileNet (Food-101).

1. Both name the same food        -> "agreed" (the main-food evidence; label is YOLO's, MobileNet's dish is kept alongside).
2. They disagree, one is >= CONFIDENT -> that model wins ("yolo_confident" / "mobilenet_confident").
3. They disagree and both >= CONFIDENT -> "conflict" (needs the user). Neither confident -> "uncertain".
The result is a suggestion: the user still confirms a region before any nutrition is looked up.
"""
from __future__ import annotations

from typing import Optional

from .nutrition import norm_label

CONFIDENT = 0.8
# YOLO class -> Food-101 dishes that count as "the same food". Exact name matches (pizza, steak, french fries, ice cream) need no entry.
SAME_FOOD: dict[str, set[str]] = {
    "hamburg": {"hamburger"},
    "cake": {"chocolate cake", "carrot cake", "red velvet cake", "cheesecake", "cup cakes", "strawberry shortcake"},
    "pie": {"apple pie"}, "salad": {"caesar salad", "greek salad", "caprese salad", "beet salad", "seaweed salad"},
    "soup": {"french onion soup", "hot and sour soup", "miso soup"},
    "pasta": {"spaghetti bolognese", "spaghetti carbonara", "macaroni and cheese", "ravioli"},
    "noodles": {"ramen", "pad thai", "pho"}, "wonton dumplings": {"dumplings", "gyoza"},
    "bread": {"garlic bread"}, "pork": {"pork chop", "pulled pork sandwich"}, "shellfish": {"mussels", "oysters", "scallops"},
    "crab": {"crab cakes"}, "egg": {"deviled eggs"}, "chicken duck": {"chicken wings", "chicken curry", "peking duck"},
    "steak": {"filet mignon", "prime rib", "beef carpaccio"}, "fried meat": {"chicken wings"}, "pudding": {"bread pudding"},
}


def auto_confirm(record, svc) -> None:
    """Confirm every decided region with the model's pick and pick its USDA record, so nutrition needs no clicks.
    Several USDA records for a label: prefer cooked/prepared over raw, then the lowest fdc_id; `usda_auto_selected` flags the guess so
    a UI can offer the others. Undecided regions (conflict/uncertain) stay unconfirmed for the user."""
    for r in record.regions:
        pick = r.decision and r.decision["pick"]
        if not pick or r.status == "confirmed" or r.source != "detected":
            continue
        cands = svc.candidates(pick["taxonomy"], pick["label"])
        fdc = min(cands, key=lambda c: (c["preparation"] == "raw", c["fdc_id"]))["fdc_id"] if cands else None
        r.confirm(pick["label"], pick["taxonomy"], True, fdc)
        r.usda_auto_selected = len(cands) > 1


def same_food(yolo_name: str, dish: str) -> bool:
    y, d = norm_label(yolo_name), norm_label(dish)
    return y == d or d in SAME_FOOD.get(y, ())


def decide(yolo_name: str, yolo_conf: float, dish: Optional[str], dish_conf: Optional[float]) -> dict:
    """dish/dish_conf: MobileNet's top-1 for the region's parent crop, or None when MobileNet did not run (yolo_only)."""
    yolo = {"taxonomy": "foodseg103", "label": norm_label(yolo_name), "confidence": yolo_conf}
    mob = None if dish is None else {"taxonomy": "food101", "label": norm_label(dish), "confidence": dish_conf}
    if mob and same_food(yolo_name, dish):
        status, pick = "agreed", yolo
    else:
        y_ok, m_ok = yolo_conf >= CONFIDENT, bool(mob) and dish_conf >= CONFIDENT
        if y_ok and m_ok:
            status, pick = "conflict", None
        elif y_ok:
            status, pick = "yolo_confident", yolo
        elif m_ok:
            status, pick = "mobilenet_confident", mob
        else:
            status, pick = "uncertain", None
    return {"status": status, "pick": pick, "yolo": yolo, "mobilenet": mob}
