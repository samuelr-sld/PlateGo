"""Saved plates: register a plate once (weight, rim look, size, diameter), then recognise it on later scans so its weight is
subtracted automatically instead of a manual tare.

Recognition uses only the rim ring (food covers the centre) and compares hue/saturation, not brightness, so lighting matters
less. The camera is fixed, so the rim radius in pixels (relative to image width) is a second cue. Weight is a filter only: a
plate heavier than what is on the scale cannot be the one there.

Outcomes mirror plate_localization: "matched" (weight is subtracted), "uncertain" (candidates go to the phone, nothing is
subtracted), "none" (fallback tare; the phone may offer to register the plate). An uncertain match never subtracts.
"""
from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import cv2
import numpy as np

from .plate_analysis import PlateGeometry

# shortcut: thresholds tuned on synthetic plates only; re-tune on real plates under the fixed camera before trusting them.
MATCH_MAX_DIST, MATCH_MAX_SIZE = 0.35, 0.05          # Bhattacharyya distance of rim colour, relative radius difference
NEAR_MAX_DIST, NEAR_MAX_SIZE = 0.55, 0.10            # looser: shown to the user as candidates
MIN_MARGIN = 0.10                                     # best must beat the runner-up by this much to be "matched"
RING = (0.90, 0.98)                                   # rim annulus as fractions of the radius
H_BINS, S_BINS = 30, 16

SCHEMA = """CREATE TABLE IF NOT EXISTS plates (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, weight_g REAL NOT NULL, diameter_mm REAL,
    camera_id TEXT, image_width INTEGER NOT NULL, image_height INTEGER NOT NULL, radius_px REAL NOT NULL,
    rim_signature TEXT NOT NULL, created_at TEXT NOT NULL, diameter_auto INTEGER NOT NULL DEFAULT 0)"""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def rim_signature(rgb: np.ndarray, geo: PlateGeometry) -> list[float]:
    """Normalised hue x saturation histogram of the rim ring, as a flat list (stored as JSON)."""
    h, w = rgb.shape[:2]
    yy, xx = np.ogrid[:h, :w]
    d2 = (xx - geo.center_x) ** 2 + (yy - geo.center_y) ** 2
    ring = ((d2 >= (RING[0] * geo.radius_px) ** 2) & (d2 <= (RING[1] * geo.radius_px) ** 2)).astype(np.uint8)
    if not ring.any():
        raise ValueError("the rim ring lies outside the image")
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
    hist = cv2.calcHist([hsv], [0, 1], ring, [H_BINS, S_BINS], [0, 180, 0, 256]).flatten()
    return (hist / hist.sum()).astype(float).tolist()


def _dist(a: list[float], b: list[float]) -> float:
    return float(cv2.compareHist(np.float32(a), np.float32(b), cv2.HISTCMP_BHATTACHARYYA))


class PlateRegistry:
    def __init__(self, db_path: Path):
        self.path = Path(db_path)                   # nothing touches disk until a plate is saved or read
        self._lock = threading.Lock()

    def _conn(self) -> sqlite3.Connection:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        c = sqlite3.connect(self.path)
        c.row_factory = sqlite3.Row
        c.execute(SCHEMA)
        c.execute("CREATE TABLE IF NOT EXISTS plate_scale (camera_id TEXT PRIMARY KEY, mm_per_width REAL NOT NULL)")   # px-to-mm, survives plate deletion
        if "diameter_auto" not in [r[1] for r in c.execute("PRAGMA table_info(plates)")]:   # older database
            c.execute("ALTER TABLE plates ADD COLUMN diameter_auto INTEGER NOT NULL DEFAULT 0")
        return c

    def _rows(self) -> list[dict]:
        if not self.path.exists():
            return []
        with self._conn() as c:
            return [dict(r) for r in c.execute("SELECT * FROM plates ORDER BY created_at")]

    def add(self, *, name: str, weight_g: float, diameter_mm: Optional[float], camera_id: Optional[str], rgb: np.ndarray,
            geo: PlateGeometry) -> dict:
        if not name.strip():
            raise ValueError("name is required")
        if not (weight_g > 0):
            raise ValueError("weight_g must be greater than 0")
        if diameter_mm is not None and not (diameter_mm > 0):
            raise ValueError("diameter_mm must be greater than 0")
        auto = diameter_mm is None
        if auto:
            diameter_mm = self._estimate_diameter(camera_id, geo)
        row = {"diameter_auto": int(auto and diameter_mm is not None), "id": uuid.uuid4().hex[:12], "name": name.strip(), "weight_g": round(float(weight_g), 1), "diameter_mm": diameter_mm,
               "camera_id": camera_id, "image_width": geo.image_width, "image_height": geo.image_height,
               "radius_px": float(geo.radius_px), "rim_signature": json.dumps(rim_signature(rgb, geo)), "created_at": _now()}
        with self._lock, self._conn() as c:
            c.execute(f"INSERT INTO plates ({', '.join(row)}) VALUES ({', '.join('?' * len(row))})", list(row.values()))
            if not auto:
                c.execute("INSERT OR REPLACE INTO plate_scale VALUES (?, ?)", (camera_id or "", diameter_mm * geo.image_width / geo.radius_px))
        return self._public(row)

    def _estimate_diameter(self, camera_id: Optional[str], geo: PlateGeometry) -> Optional[float]:
        """Scale from the newest plate on this camera whose diameter was TYPED (the camera is fixed). None without one."""
        if self.path.exists():
            with self._conn() as c:
                row = c.execute("SELECT mm_per_width FROM plate_scale WHERE camera_id = ?", (camera_id or "",)).fetchone()
            if row:
                return round(row[0] * geo.radius_px / geo.image_width, 1)
        for r in reversed(self._rows()):
            if r["diameter_mm"] and not r["diameter_auto"] and r["camera_id"] == camera_id:
                ref_rel = r["radius_px"] / r["image_width"]
                return round(r["diameter_mm"] * (geo.radius_px / geo.image_width) / ref_rel, 1)
        return None

    def image_path(self, plate_id: str) -> Path:
        return self.path.parent / "plate_images" / f"{plate_id}.png"

    def get(self, plate_id: str) -> Optional[dict]:
        return next((p for p in self.list() if p["id"] == plate_id), None)

    def list(self) -> list[dict]:
        return [self._public(r) for r in self._rows()]

    def rename(self, plate_id: str, name: str) -> Optional[dict]:
        if not name.strip():
            raise ValueError("name is required")
        if self.get(plate_id) is None:
            return None
        with self._lock, self._conn() as c:
            c.execute("UPDATE plates SET name = ? WHERE id = ?", (name.strip(), plate_id))
        return self.get(plate_id)

    def delete(self, plate_id: str) -> bool:
        if not self.path.exists():
            return False
        with self._lock, self._conn() as c:
            found = c.execute("DELETE FROM plates WHERE id = ?", (plate_id,)).rowcount > 0
        if found:
            self.image_path(plate_id).unlink(missing_ok=True)
        return found

    def _public(self, row: dict) -> dict:
        out = {k: row[k] for k in ("id", "name", "weight_g", "diameter_mm", "camera_id", "created_at")}
        out["image_url"] = f"/api/plates/{row['id']}/image" if self.image_path(row["id"]).is_file() else None
        return out

    def match(self, rgb: np.ndarray, geo: PlateGeometry, camera_id: Optional[str], gross_g: float, min_net_g: float) -> dict:
        """{"status": matched|uncertain|none, "plate": public row or None, "candidates": [public row + scores]}."""
        sig = rim_signature(rgb, geo)
        rel_r = geo.radius_px / geo.image_width
        rows = self._rows()
        scored = []
        for r in rows:
            if r["weight_g"] > gross_g - min_net_g:            # heavier than plate + a minimal meal: not this plate
                continue
            if camera_id is not None and r["camera_id"] is not None and r["camera_id"] != camera_id:
                continue                                       # radius is only comparable under the same fixed camera
            size = abs(rel_r - r["radius_px"] / r["image_width"]) / (r["radius_px"] / r["image_width"])
            scored.append({**self._public(r), "colour_distance": round(_dist(sig, json.loads(r["rim_signature"])), 3),
                           "size_difference": round(size, 3)})
        near = sorted((s for s in scored if s["colour_distance"] <= NEAR_MAX_DIST and s["size_difference"] <= NEAR_MAX_SIZE),
                      key=lambda s: s["colour_distance"] + s["size_difference"])
        if not near:
            return {"status": "none", "plate": None, "candidates": []}
        best = near[0]
        strong = best["colour_distance"] <= MATCH_MAX_DIST and best["size_difference"] <= MATCH_MAX_SIZE
        # Two plates with the same weight are interchangeable for subtraction, so they do not make the match ambiguous.
        rivals = [s for s in near[1:] if s["weight_g"] != best["weight_g"]]
        clear = not rivals or (rivals[0]["colour_distance"] + rivals[0]["size_difference"]) - \
            (best["colour_distance"] + best["size_difference"]) >= MIN_MARGIN
        if strong and clear:
            return {"status": "matched", "plate": self._public(best), "candidates": near[:3]}
        return {"status": "uncertain", "plate": None, "candidates": near[:3]}
