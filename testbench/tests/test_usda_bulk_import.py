"""USDA bulk import: SR Legacy codes nutrients by id (1008 = energy), FNDDS by the older number (208 = energy). Both must land."""
import json
from dataclasses import replace

import pytest

from testbench.config import Settings
from testbench.scripts import usda_import

FOOD = '"fdc_id","data_type","description","food_category_id","publication_date"\n'
NUTR = '"id","fdc_id","nutrient_id","amount"\n'


NUTRIENTS = ('"id","name","unit_name","nutrient_nbr","rank"\n' '"1008","Energy","KCAL","208",""\n' '"1003","Protein","G","203",""\n'
             '"1005","Carbohydrate","G","205",""\n' '"1004","Fat","G","204",""\n' '"1162","Vitamin C","MG","401",""\n')


def write(dir_, rows_food, rows_nutr, nutrients=NUTRIENTS):
    d = dir_ / "inner"            # same depth as the unzipped USDA folders: <zip>/<zip>/food.csv
    d.mkdir(parents=True)
    (d / "nutrient.csv").write_text(nutrients, encoding="utf-8")
    (d / "food.csv").write_text(FOOD + "".join(rows_food), encoding="utf-8")
    (d / "food_nutrient.csv").write_text(NUTR + "".join(rows_nutr), encoding="utf-8")


@pytest.fixture
def raw(tmp_path):
    write(tmp_path / "sr", ['"1","sr_legacy_food","Rice, cooked","",""\n'],
          ['"a","1","1008","130"\n', '"b","1","1003","2.7"\n', '"c","1","1005","28"\n', '"d","1","1004","0.3"\n', '"j","1","1162","1.5"\n'])
    write(tmp_path / "fndds", ['"2","survey_fndds_food","Ramen bowl, NFS","",""\n'],
          ['"e","2","208","127"\n', '"f","2","203","7.1"\n', '"g","2","205","14"\n', '"h","2","204","4.6"\n', '"i","2","301","20"\n'])
    return tmp_path


def test_reads_both_nutrient_codings(raw):
    got = usda_import.read_bulk(raw, {1, 2})
    sr, fn = got[1]["nutrients"], got[2]["nutrients"]
    assert (sr["energy_kcal"], sr["protein_g"], sr["carbs_g"], sr["fat_g"], sr["vit_c_mg"]) == (130, 2.7, 28, 0.3, 1.5)   # by id
    assert (fn["energy_kcal"], fn["protein_g"], fn["carbs_g"], fn["fat_g"], fn["calcium_mg"]) == (127, 7.1, 14, 4.6, 20)  # by number
    assert sr["iron_mg"] is None                                                   # not reported = unknown, never 0
    assert got[2]["data_source"] == "Survey (FNDDS)"


def test_import_is_all_or_nothing(raw, tmp_path, monkeypatch):
    db = tmp_path / "n.sqlite"
    monkeypatch.setattr(usda_import, "Settings", lambda: replace(Settings(), nutrition_db=db))
    curated = tmp_path / "c.json"
    monkeypatch.setattr(usda_import, "CURATED", curated)
    rec = lambda fid, exp: {"fdc_id": fid, "preparation": "cooked", "expect": exp}
    curated.write_text(json.dumps({"mappings": [{"taxonomy": "foodseg103", "label": "rice", "records": [rec(1, "rice, cooked")]},
                                                {"taxonomy": "food101", "label": "ramen", "records": [rec(2, "WRONG NAME")]}]}))
    with pytest.raises(SystemExit, match="Nothing imported"):
        usda_import.cmd_import_bulk(type("A", (), {"raw_dir": str(raw)}))
    assert not db.exists()
    curated.write_text(json.dumps({"mappings": [{"taxonomy": "foodseg103", "label": "rice", "records": [rec(1, "rice, cooked")]},
                                                {"taxonomy": "food101", "label": "ramen", "records": [rec(2, "ramen bowl")]}]}))
    usda_import.cmd_import_bulk(type("A", (), {"raw_dir": str(raw)}))
    from testbench.nutrition import NutritionService
    assert NutritionService(db).lookup("food101", "ramen")["selected"]["per_100g"]["energy_kcal"] == 127


def test_refuses_a_unit_mismatch(tmp_path):
    write(tmp_path / "sr", ['"1","sr_legacy_food","X","",""\n'], [], nutrients='"id","name","unit_name","nutrient_nbr","rank"\n"1162","Vitamin C","UG","401",""\n')
    with pytest.raises(SystemExit, match="refusing to mix units"):
        usda_import.read_bulk(tmp_path, {1})
