"""Verify BigQuery candidate coordinates against official same-release country areas."""
import json
import pathlib
import sys
from overture_geography import classify

path = pathlib.Path(sys.argv[1])
batch = json.loads(path.read_text(encoding="utf-8"))
classify(batch["release"], batch["rows"])
temporary = path.with_suffix(".geo.tmp")
temporary.write_text(json.dumps(batch, ensure_ascii=False), encoding="utf-8")
temporary.replace(path)
