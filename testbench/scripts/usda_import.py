"""One-time USDA FoodData Central import into the local SQLite cache.

    python -m testbench.scripts.usda_import search "broccoli raw"      # list real FDC records to curate from
    python -m testbench.scripts.usda_import import                     # fetch every record in usda_curated.json and cache it

The API key is read from the USDA_API_KEY environment variable (falls back to the public, rate-limited DEMO_KEY).
It is used only here, on the backend; the HTTP API never sees or returns it. Branded foods are refused because
their nutrients are not per 100 g of a defined food.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

from testbench.config import Settings
from testbench.nutrition import NUTRIENT_FIELDS, PREPARATIONS, TAXONOMIES, connect, norm_label, upsert_food

BASE = "https://api.nal.usda.gov/fdc/v1"
CURATED = Path(__file__).resolve().parent.parent / "usda_curated.json"
# FDC nutrient ids. Foundation foods often lack 1008 and report Atwater-computed energy instead (2047 general / 2048 specific).
PROTEIN, FAT, CARBS, ENERGY, ATWATER_GENERAL, ATWATER_SPECIFIC = 1003, 1004, 1005, 1008, 2047, 2048


def _get(path: str, params: dict) -> dict:
    params = {**params, "api_key": os.environ.get("USDA_API_KEY") or "DEMO_KEY"}
    url = f"{BASE}{path}?{urllib.parse.urlencode(params)}"
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as exc:
            if exc.code == 429 and attempt < 3:
                time.sleep(20)
                continue
            raise SystemExit(f"USDA API error {exc.code} for {path} (key redacted)") from None
    raise SystemExit("USDA API rate limit; set USDA_API_KEY to your own key and retry")


def extract_nutrients(food: dict) -> tuple[dict, str]:
    by_id: dict[int, float] = {}
    for n in food.get("foodNutrients", []):
        nid = (n.get("nutrient") or {}).get("id", n.get("nutrientId"))
        amount = n.get("amount", n.get("value"))
        if nid is not None and amount is not None:
            by_id[int(nid)] = float(amount)
    basis, energy = "reported", by_id.get(ENERGY)
    if energy is None:
        for nid, name in ((ATWATER_GENERAL, "atwater_general"), (ATWATER_SPECIFIC, "atwater_specific")):
            if nid in by_id:
                basis, energy = name, by_id[nid]
                break
    return {"energy_kcal": energy, "protein_g": by_id.get(PROTEIN), "carbs_g": by_id.get(CARBS), "fat_g": by_id.get(FAT)}, basis


def cmd_search(args) -> None:
    for dtype in ("Foundation", "SR Legacy"):
        data = _get("/foods/search", {"query": args.query, "dataType": dtype, "pageSize": args.n})
        for f in data.get("foods", []):
            print(f"{f['fdcId']}\t{dtype}\t{f['description']}")


def cmd_import(args) -> None:
    spec = json.loads(CURATED.read_text(encoding="utf-8"))
    conn = connect(Settings().nutrition_db)
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    cache: dict[int, dict] = {}
    bad = 0
    for entry in spec["mappings"]:
        taxonomy, label = entry["taxonomy"], norm_label(entry["label"])
        if taxonomy not in TAXONOMIES:
            raise SystemExit(f"unknown taxonomy {taxonomy!r}")
        for rec in entry["records"]:
            fdc_id, prep = int(rec["fdc_id"]), rec["preparation"]
            if prep not in PREPARATIONS:
                raise SystemExit(f"fdc {fdc_id}: preparation must be one of {PREPARATIONS}")
            if fdc_id not in cache:
                have = conn.execute("SELECT 1 FROM foods WHERE fdc_id = ?", (fdc_id,)).fetchone()
                if have:   # already cached from USDA: keep it untouched, only add the label mapping
                    conn.execute("INSERT OR REPLACE INTO label_map VALUES (?,?,?)", (taxonomy, label, fdc_id))
                    continue
                food = _get(f"/food/{fdc_id}", {})
                if food.get("dataType") == "Branded":
                    raise SystemExit(f"fdc {fdc_id} is a Branded food; refusing (not per 100 g of a defined food)")
                if rec["expect"].lower() not in food.get("description", "").lower():
                    print(f"SKIPPED fdc {fdc_id}: USDA says {food.get('description')!r}, expected it to contain {rec['expect']!r}", file=sys.stderr)
                    bad += 1
                    continue
                nutrients, basis = extract_nutrients(food)
                cache[fdc_id] = {"description": food["description"], "data_source": food.get("dataType", "unknown"), "nutrients": nutrients, "basis": basis}
                missing = [k for k, v in nutrients.items() if v is None]
                print(f"{fdc_id}\t{food.get('dataType')}\t{food['description']}\t{nutrients}" + (f"  MISSING {missing}" if missing else ""))
                time.sleep(0.3)
            if fdc_id not in cache:
                continue
            c = cache[fdc_id]
            upsert_food(conn, fdc_id, c["description"], c["data_source"], prep, c["nutrients"], c["basis"], now)
            conn.execute("INSERT OR REPLACE INTO label_map VALUES (?,?,?)", (taxonomy, label, fdc_id))
    conn.commit()
    print(f"cached {len(cache)} USDA records -> {Settings().nutrition_db}")
    if bad:
        raise SystemExit(f"{bad} record(s) skipped: fix usda_curated.json (use the `search` command to find the right FDC IDs)")


BULK_URLS = (   # free, public-domain USDA bulk files; unzip both into testbench/data/usda_raw/ (gitignored)
    "https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip",
    "https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_survey_food_csv_2024-10-31.zip",
)
# USDA nutrient number -> our field. SR Legacy's food_nutrient.csv uses nutrient ids and FNDDS uses these numbers,
# so ids are translated through each folder's nutrient.csv. Units match the field suffix (checked against nutrient.csv).
BULK_NUTRIENT_NBR = {
    "208": "energy_kcal", "203": "protein_g", "205": "carbs_g", "204": "fat_g",
    "291": "fiber_g", "269": "sugars_g", "606": "sat_fat_g", "601": "cholesterol_mg",
    "307": "sodium_mg", "306": "potassium_mg", "301": "calcium_mg", "303": "iron_mg", "304": "magnesium_mg", "309": "zinc_mg",
    "320": "vit_a_ug", "401": "vit_c_mg", "328": "vit_d_ug", "323": "vit_e_mg", "430": "vit_k_ug", "418": "vit_b12_ug", "435": "folate_ug",
}
_UNIT = {"kcal": "KCAL", "g": "G", "mg": "MG", "ug": "UG"}
_BULK_SOURCE = {"sr_legacy_food": "SR Legacy", "survey_fndds_food": "Survey (FNDDS)"}


def read_bulk(raw_dir: Path, wanted: set[int]) -> dict[int, dict]:
    """{fdc_id: {description, data_source, nutrients}} for the wanted ids, from the unzipped USDA CSV folders."""
    import csv
    out: dict[int, dict] = {}
    for food_csv in raw_dir.glob("*/*/food.csv"):
        codes = dict(BULK_NUTRIENT_NBR)          # FNDDS rows carry the number itself
        nutrient_csv = food_csv.with_name("nutrient.csv")
        if nutrient_csv.is_file():
            with open(nutrient_csv, encoding="utf-8") as f:
                for r in csv.DictReader(f):
                    field = BULK_NUTRIENT_NBR.get(r["nutrient_nbr"].split(".")[0])
                    if field:
                        if r["unit_name"] != _UNIT[field.rsplit("_", 1)[1]]:
                            raise SystemExit(f"USDA unit for {field} is {r['unit_name']}; refusing to mix units")
                        codes[r["id"]] = field
        with open(food_csv, encoding="utf-8") as f:
            for r in csv.DictReader(f):
                if int(r["fdc_id"]) in wanted and r["data_type"] in _BULK_SOURCE:
                    out[int(r["fdc_id"])] = {"description": r["description"], "data_source": _BULK_SOURCE[r["data_type"]],
                                             "nutrients": dict.fromkeys(NUTRIENT_FIELDS)}
        with open(food_csv.with_name("food_nutrient.csv"), encoding="utf-8") as f:
            for r in csv.DictReader(f):
                fid, field = int(r["fdc_id"]), codes.get(r["nutrient_id"])
                if field and fid in out and r["amount"] != "":
                    out[fid]["nutrients"][field] = float(r["amount"])
    return out


def cmd_import_bulk(args) -> None:
    """Rebuild the label mappings from usda_curated.json using the bulk CSVs (no API key, no rate limit).
    The curated file is the whole truth: label_map is replaced, cached foods are kept (saved meals may reference them)."""
    spec = json.loads(CURATED.read_text(encoding="utf-8"))
    raw = Path(args.raw_dir)
    wanted = {int(r["fdc_id"]) for e in spec["mappings"] for r in e["records"]}
    found = read_bulk(raw, wanted)
    if not found:
        raise SystemExit(f"No USDA CSVs under {raw}. Download and unzip:\n  " + "\n  ".join(BULK_URLS))
    problems = []
    for e in spec["mappings"]:
        if e["taxonomy"] not in TAXONOMIES:
            problems.append(f"{e['label']}: unknown taxonomy {e['taxonomy']!r}")
        for r in e["records"]:
            food = found.get(int(r["fdc_id"]))
            if food is None:
                problems.append(f"{e['label']}: fdc {r['fdc_id']} not in the bulk files")
            elif r["expect"].lower() not in food["description"].lower():
                problems.append(f"{e['label']}: fdc {r['fdc_id']} is {food['description']!r}, expected {r['expect']!r}")
            elif food["nutrients"]["energy_kcal"] is None:
                problems.append(f"{e['label']}: fdc {r['fdc_id']} has no energy value")
            if r["preparation"] not in PREPARATIONS:
                problems.append(f"{e['label']}: preparation must be one of {PREPARATIONS}")
    if problems:   # all or nothing: a half-imported database would silently lose labels
        raise SystemExit("Nothing imported:\n  " + "\n  ".join(problems))
    conn = connect(Settings().nutrition_db)
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with conn:
        conn.execute("DELETE FROM label_map")
        for e in spec["mappings"]:
            for r in e["records"]:
                fid, food = int(r["fdc_id"]), found[int(r["fdc_id"])]
                upsert_food(conn, fid, food["description"], food["data_source"], r["preparation"], food["nutrients"], "reported", now)
                conn.execute("INSERT OR REPLACE INTO label_map VALUES (?,?,?)", (e["taxonomy"], norm_label(e["label"]), fid))
    labels = conn.execute("SELECT taxonomy, COUNT(DISTINCT label) FROM label_map GROUP BY taxonomy").fetchall()
    print(f"mapped labels: {dict((t, n) for t, n in labels)} -> {Settings().nutrition_db}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("search")
    s.add_argument("query")
    s.add_argument("-n", type=int, default=8)
    s.set_defaults(fn=cmd_search)
    sub.add_parser("import").set_defaults(fn=cmd_import)
    b = sub.add_parser("import-bulk", help="rebuild from the USDA bulk CSVs (see BULK_URLS); no API key needed")
    b.add_argument("--raw-dir", default=str(Path(__file__).resolve().parent.parent / "data" / "usda_raw"))
    b.set_defaults(fn=cmd_import_bulk)
    args = ap.parse_args()
    args.fn(args)


if __name__ == "__main__":
    sys.exit(main())
