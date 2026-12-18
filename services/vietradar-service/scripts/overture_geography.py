"""Classify the six-market Overture snapshot against same-release country areas."""
import math

import duckdb
import shapely

if __package__:
    from .overture_places import _files, _validate
else:
    from overture_places import _files, _validate


def _borders(release):
    files = _files(f"release/{release}/theme=divisions/type=division_area/")
    with duckdb.connect(config={"threads": 4}) as db:
        db.execute("LOAD httpfs")
        db.execute("LOAD spatial")
        # Intersect the combined market envelope before fetching large geometry columns.
        return db.execute("""
            SELECT country, is_land, is_territorial, ST_AsWKB(geometry)
            FROM read_parquet(?)
            WHERE subtype='country' AND country IN ('VN', 'KH')
              AND bbox.xmin <= 108.5 AND bbox.xmax >= 103.5
              AND bbox.ymin <= 22.5 AND bbox.ymax >= 9.8
        """, [files]).fetchall()


def classify(release, rows):
    """Mutate only after complete, valid coverage and all point checks succeed."""
    _validate(release)
    if not rows:
        raise ValueError("Missing Places snapshot")
    xs = [r["longitude"] for r in rows]
    ys = [r["latitude"] for r in rows]
    if not all(math.isfinite(x) and -180 <= x <= 180 and math.isfinite(y) and -90 <= y <= 90
               for x, y in zip(xs, ys)):
        raise ValueError("Invalid Places coordinates")
    masks = {}
    for country, land, territory, data in _borders(release):
        if (land, territory) not in ((True, False), (False, True)):
            raise ValueError("Ambiguous border flags")
        area = shapely.from_wkb(data)
        if (not shapely.is_valid(area) or area.geom_type not in ("Polygon", "MultiPolygon")
                or area.is_empty):
            raise ValueError("Invalid country area")
        shapely.prepare(area)
        key = (country, land)
        masks[key] = masks.get(key, False) | shapely.intersects_xy(area, xs, ys)
    if set(masks) != {(c, land) for c in ("VN", "KH") for land in (True, False)}:
        raise ValueError("Incomplete country areas")
    inside = masks["VN", False] & ~(masks["KH", True] | masks["KH", False])
    for row, vn, land in zip(rows, inside, masks["VN", True], strict=True):
        row["geo_status"] = "OUT" if not vn else "LAND" if land else "COAST"
