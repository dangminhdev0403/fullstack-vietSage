"""Read an official Overture snapshot, flag additions for a separate GERS lookup."""
import json
import re
import xml.etree.ElementTree as ET
from datetime import date
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

import duckdb

STAC = "https://stac.overturemaps.org/catalog.json"
BUCKET = "https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/"
MARKETS = [
    ("Sa Pa", 103.844, 22.337, 7000),
    ("Hà Nội", 105.852, 21.029, 12000),
    ("Đà Nẵng", 108.224, 16.068, 12000),
    ("Hội An", 108.330, 15.881, 10000),
    ("TP.HCM", 106.700, 10.776, 15000),
    ("Phú Quốc", 103.958, 10.232, 33000),
]


def _validate(release):
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}\.\d+", release):
        raise ValueError("Invalid Overture release")
    date.fromisoformat(release[:10])
    return release


def latest_release() -> str:
    with urlopen(STAC, timeout=30) as response:
        links = json.load(response)["links"]
    href, = [link["href"] for link in links
             if link["rel"] == "child" and link.get("latest") is True]
    return _validate(href.removeprefix("https://stac.overturemaps.org/").removesuffix("/catalog.json"))


def _files(prefix):
    params = {"list-type": 2, "prefix": prefix}
    files = []
    while True:
        with urlopen(BUCKET + "?" + urlencode(params), timeout=45) as response:
            page = ET.parse(response)
        files.extend(BUCKET + key.text for key in page.findall(".//{*}Key")
                     if key.text.startswith(prefix) and key.text.endswith(".parquet"))
        if page.findtext("{*}IsTruncated") != "true":
            break
        params["continuation-token"] = page.findtext("{*}NextContinuationToken")
        if not params["continuation-token"]:
            raise ValueError("Incomplete S3 listing")
    if not files:
        raise ValueError(f"No parquet files in {prefix}")
    return files


# Keep a simple constant range predicate on each nested field for Parquet pruning.
# The final Haversine distance uses the actual point, not its rounded bbox.
BOUNDS = "bbox.xmin BETWEEN 103.5 AND 108.5 AND bbox.ymin BETWEEN 9.8 AND 22.5"


def _select(db, full):
    db.execute("CREATE TEMP TABLE markets (market VARCHAR, x DOUBLE, y DOUBLE, radius_m INTEGER)")
    db.executemany("INSERT INTO markets VALUES (?, ?, ?, ?)", MARKETS)
    result = db.execute("""
        WITH distances AS (
          SELECT p.*, m.*,
            12742017.6 * asin(sqrt(sin(radians(latitude-y)/2)^2 +
              cos(radians(latitude))*cos(radians(y))*sin(radians(longitude-x)/2)^2)) AS meters
          FROM places p CROSS JOIN markets m
          WHERE category IN ('hotel','resort','hotel_resort','boutique_hotel','luxury_hotel')
        ), ranked AS (
          SELECT *, EXISTS (SELECT 1 FROM added a WHERE a.id = d.id) AS is_added
          FROM distances d WHERE meters <= radius_m
          QUALIFY row_number() OVER (PARTITION BY id ORDER BY meters, market) = 1
        )
        SELECT market, hotel_name, category, address, phone, website, latitude, longitude,
          hotel_name || ' ' || market AS entity_keyword, id AS overture_id,
          count(*) OVER (PARTITION BY market) AS matching_records, NULL::INTEGER AS room_count, is_added
        FROM ranked WHERE ? OR is_added ORDER BY market, hotel_name, id
    """, [full])
    fields = [col[0] for col in result.description[:-1]]
    rows, added = [], set()
    for values in result.fetchall():
        row = dict(zip(fields, values[:-1], strict=True))
        rows.append(row)
        if values[-1]:
            added.add(row["overture_id"])
    return (rows, added) if full else rows


def extract(release: str, workdir: Path, full=False, stage=False):
    """Return new candidates, or (snapshot, added IDs) if full=True. GERS is authoritative."""
    _validate(release)
    suffix = f"{release}/theme=places/type=place/"
    changes = _files("changelog/" + suffix + "change_type=added/")
    places = _files("release/" + suffix)
    workdir.mkdir(parents=True, exist_ok=True)
    with duckdb.connect(config={"threads": 6, "temp_directory": str(workdir)}) as db:
        db.execute("LOAD httpfs")
        db.execute("LOAD spatial")
        db.execute(f"CREATE TEMP TABLE added AS SELECT id FROM read_parquet(?) WHERE {BOUNDS}", [changes])
        db.execute(f"""
            CREATE TEMP TABLE places AS
            SELECT id, names.primary AS hotel_name, basic_category AS category,
              addresses[1].freeform AS address, phones[1] AS phone, websites[1] AS website,
              ST_X(geometry) AS longitude, ST_Y(geometry) AS latitude
            FROM read_parquet(?) WHERE {BOUNDS}
              AND basic_category IN ('hotel','resort','hotel_resort','boutique_hotel','luxury_hotel')
        """, [places])
        if not stage:
            return _select(db, full)
        rows, ids = _select(db, True)
        # Include the corners outside each circle so BigQuery applies its own radius test.
        boxes = db.execute("""
            SELECT p.id, p.longitude, p.latitude, p.category,
              EXISTS (SELECT 1 FROM added a WHERE a.id=p.id) AS changed
            FROM places p WHERE EXISTS (
              SELECT 1 FROM markets m
              WHERE abs(p.latitude-m.y) <= m.radius_m/109000.0
                AND abs(p.longitude-m.x) <= m.radius_m/99000.0
            ) ORDER BY p.id
        """).fetchall()
        return rows, ids, boxes
