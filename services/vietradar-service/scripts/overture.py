"""Build a complete Places snapshot, verifying changelog additions against GERS."""
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from overture_places import MARKETS, extract, latest_release
from overture_registry import lookup, _version
from overture_geography import classify


def assemble(release, rows, ids, seen):
    keys = {r["overture_id"] for r in rows}
    if len(keys) != len(rows) or {r["market"] for r in rows} != {m[0] for m in MARKETS}:
        raise ValueError("Incomplete or duplicate snapshot")
    if set(seen) != ids or not ids <= keys:
        raise ValueError("Unverified additions")
    for row in rows:
        first = seen.get(row["overture_id"])
        if first is not None and _version(first) > _version(release):
            raise ValueError("Future first_seen")
        row["first_seen"] = first[:10] if first else None
    return {"release": release, "jobId": "overture-places-" + release, "rows": rows}


def collect(previous, probe=False, stage=False):
    release = latest_release()
    if previous and _version(previous) >= _version(release):
        return None
    if probe:
        return {"release": release, "source": "overture"}
    with TemporaryDirectory(prefix="vietradar-") as folder:
        path = Path(folder)
        rows, ids, *extra = extract(release, path, full=True, stage=stage)
        seen = lookup(release, ids, path)
        classify(release, rows)
        if latest_release() != release:
            raise ValueError("Source changed during sync")
        batch = assemble(release, rows, ids, seen)
        if stage:
            batch["boxes"] = extra[0]
        return batch


if __name__ == "__main__":
    json.dump(collect(sys.argv[1], sys.argv[2] == "probe", sys.argv[2] == "stage"),
              sys.stdout, allow_nan=False)
