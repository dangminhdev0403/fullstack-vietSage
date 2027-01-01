"""Pin official GERS dates for the exact IDs returned by the BigQuery catalog job."""
import json
import sys
from pathlib import Path
from overture_registry import lookup

source = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
target = Path(sys.argv[2])
seen = lookup(source["release"], {row["overture_id"] for row in source["rows"]}, target.parent / "registry-cache")
records = [{"overture_id": key, "first_seen": value[:10]} for key, value in sorted(seen.items())]
payload = json.dumps({"release": source["release"], "records": records}, ensure_ascii=False)
with target.open("x", encoding="utf-8") as output:
    output.write(payload)
print("GERS_VERIFIED", len(records))
