"""Read only matching ID pages and the associated GERS first_seen column chunks."""
import bisect
import hashlib
import io
import json
import os
import re
import struct
import tempfile
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date
from pathlib import Path

import pyarrow.parquet as pq
import requests
import thriftpy2
import zstandard
from thriftpy2.protocol.compact import TCompactProtocol
from thriftpy2.transport import TMemoryBuffer

ROOT = "https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/"
UUID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
# Parquet compact Thrift field numbers. PyArrow doesn't expose page offsets.
T = thriftpy2.load_fp(io.StringIO("""
struct Column {4:i64 offset_pos,5:i32 offset_len,6:i64 index_pos,7:i32 index_len}
struct Group {1:list<Column> columns}
struct Footer {4:list<Group> groups}
struct Index {2:list<binary> mins,3:list<binary> maxs}
struct Page {1:i64 offset,2:i32 size,3:i64 row}
struct Offsets {1:list<Page> pages}
struct Data {1:i32 count,2:i32 encoding}
struct Header {1:i32 kind,2:i32 size,3:i32 compressed,5:Data data}
"""), module_name="gers_parquet_thrift")


def _decode(cls, block):
    item = cls()
    item.read(TCompactProtocol(TMemoryBuffer(block)))
    return item


def _version(value):
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}\.\d+", value):
        raise ValueError("Invalid GERS release")
    return date.fromisoformat(value[:10]), int(value[11:])


def _listing():
    response = requests.get(ROOT, params={"list-type": 2, "prefix": "registry/"}, timeout=45)
    response.raise_for_status()
    xml = ET.fromstring(response.content)
    objects = []
    for entry in xml.findall("{*}Contents"):
        key = entry.findtext("{*}Key")
        if key.endswith(".parquet"):
            objects.append((key, entry.findtext("{*}ETag"), int(entry.findtext("{*}Size"))))
    if not objects or xml.findtext("{*}IsTruncated") != "false":
        raise ValueError("Missing or incomplete GERS listing")
    return sorted(objects)


class _Remote(io.RawIOBase):
    def __init__(self, source):
        key, self.etag, self.size = source
        self.url = ROOT + key
        self.session = requests.Session()
        self.session.mount("https://", requests.adapters.HTTPAdapter(max_retries=3))
        self.pos = 0
        self.tail = b""

    def close(self):
        self.session.close()
        super().close()

    def readable(self):
        return True

    def seekable(self):
        return True

    def seek(self, offset, whence=0):
        self.pos = [0, self.pos, self.size][whence] + offset
        return self.pos

    def tell(self):
        return self.pos

    def read(self, size=-1):
        block = self.fetch(self.pos, min(self.size - self.pos, size))
        self.pos += len(block)
        return block

    def fetch(self, start, length):
        if not 0 < length <= 8_000_000 or start < 0 or start + length > self.size:
            raise ValueError("Unexpected GERS range")
        end = start + length - 1
        offset = start - (self.size - len(self.tail))
        if offset >= 0:
            return self.tail[offset:offset + length]
        headers = {"Range": f"bytes={start}-{end}", "If-Match": self.etag}
        with self.session.get(self.url, headers=headers, timeout=60, stream=True) as r:
            if (r.status_code != 206 or r.headers.get("ETag") != self.etag
                    or r.headers.get("Content-Range") != f"bytes {start}-{end}/{self.size}"
                    or len(r.content) != length):
                raise ValueError("Unverified GERS range or changed release")
            return r.content


def _page_ids(remote, page, count, low, high):
    block = remote.fetch(page.offset, page.size)
    header = _decode(T.Header, block)
    if (header.kind != 0 or header.data.encoding != 0 or header.data.count != count
            or not 0 < header.size <= 8_000_000):
        raise ValueError("Unsupported GERS ID page")
    raw = zstandard.ZstdDecompressor().decompress(
        block[-header.compressed:], max_output_size=header.size)
    # PLAIN UUID bytes follow the optional repetition/definition level prefix.
    data = raw[-40 * count:]
    values = [v for n, v in struct.iter_unpack("<I36s", data) if n == 36]
    if len(values) != count or values[0] != low or values[-1] != high:
        raise ValueError("GERS page alignment mismatch")
    return values


def _scan(source, release, wanted):
    with _Remote(source) as remote:
        remote.tail = remote.fetch(remote.size - 262144, 262144)
        parquet = pq.ParquetFile(remote)
        meta = parquet.metadata
        col = parquet.schema.names.index("id")
        latest = parquet.schema.names.index("last_seen")
        if any(meta.row_group(j).column(latest).statistics.max != release
               for j in range(meta.num_row_groups)):
            raise ValueError("GERS registry does not match Places release")
        stats = [meta.row_group(j).column(col).statistics for j in range(meta.num_row_groups)]
        keys = wanted[bisect.bisect_left(wanted, stats[0].min):
                      bisect.bisect_right(wanted, stats[-1].max)]
        if not keys:
            return {}
        length = struct.unpack("<I", remote.tail[-8:-4])[0]
        footer = _decode(T.Footer, remote.fetch(remote.size - 8 - length, length))
        result = {}
        for j, bounds in enumerate(stats):
            targets = [k for k in keys if bounds.min <= k <= bounds.max]
            if not targets:
                continue
            chunk = footer.groups[j].columns[col]
            index = _decode(T.Index, remote.fetch(chunk.index_pos, chunk.index_len))
            pages = _decode(T.Offsets, remote.fetch(chunk.offset_pos, chunk.offset_len)).pages
            # Let Arrow parallelize decompression for the selected first_seen
            # column.  The registry lookup is already constrained by the ID
            # page index; serial decompression here made each remote partition
            # take many minutes without changing the exact result.
            seen = parquet.read_row_group(j, columns=["first_seen"], use_threads=True).column(0)
            previous = None
            for key in targets:
                k = bisect.bisect_left(index.maxs, key.encode())
                page = pages[k]
                if previous != k:
                    stop = pages[k + 1].row if k + 1 < len(pages) else len(seen)
                    values = _page_ids(remote, page, stop - page.row, index.mins[k], index.maxs[k])
                    previous = k
                result[key] = seen[page.row + values.index(key.encode())].as_py()
        if len(result) != len(keys):
            raise ValueError("GERS ID missing in registry partition")
        return result


def lookup(release, ids, workdir: Path):
    cutoff = _version(release)
    wanted = sorted(set(ids))
    if not wanted:
        return {}
    if any(not UUID.fullmatch(k) for k in wanted):
        raise ValueError("Invalid GERS ID")
    workers = int(os.environ.get("RADAR_GERS_WORKERS", "8"))
    if not 1 <= workers <= 32:
        raise ValueError("Invalid GERS worker count")
    sources = _listing()
    folder = Path(workdir) / "gers" / release
    folder.mkdir(exist_ok=True, parents=True)

    def partition(source):
        fingerprint = hashlib.sha256(json.dumps([source, wanted]).encode()).hexdigest()
        path = folder / (fingerprint + ".json")
        if path.exists():
            cached = json.loads(path.read_bytes())
            rows = cached["rows"]
            if cached["sha256"] != hashlib.sha256(json.dumps(rows).encode()).hexdigest():
                raise ValueError("Corrupt GERS cache")
            return rows
        rows = _scan(source, release, wanted)
        digest = hashlib.sha256(json.dumps(rows).encode()).hexdigest()
        with tempfile.NamedTemporaryFile("w", dir=folder, delete=False) as tmp:
            json.dump({"rows": rows, "sha256": digest}, tmp)
        Path(tmp.name).replace(path)
        return rows

    result = {}
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [pool.submit(partition, source) for source in sources]
        for completed, future in enumerate(as_completed(futures), 1):
            rows = future.result()
            if result.keys() & rows.keys():
                raise ValueError("Duplicate GERS ID")
            result.update(rows)
            if completed % 4 == 0 or completed == len(sources):
                print("GERS_PARTITIONS_READY", completed, len(sources), flush=True)
    if set(result) != set(wanted) or any(_version(v) > cutoff for v in result.values()):
        raise ValueError("Incomplete GERS result or future date")
    return result
