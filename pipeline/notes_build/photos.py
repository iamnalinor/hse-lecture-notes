"""Teacher photos for the syllabus pages: fetched from hse.ru during the build and served with the site.

A photo is taken from `.cache/pud-photos/` for a month and then fetched again, as people change their photos.
When hse.ru does not answer, the old copy stays; without one the page shows the teacher's initials. Either way it is
only reported: hse.ru being down must not stop a deploy.
"""

import http.client
import shutil
import sys
import time
import urllib.request
from collections.abc import Iterable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .common import CACHE, write_atomic

DIR = CACHE / "pud-photos"
TIMEOUT_SEC = 10
MAX_AGE_SEC = 30 * 24 * 3600
MAX_BYTES = 10 * 1024 * 1024
FORMATS = {b"\xff\xd8\xff": "jpg", b"\x89PNG": "png"}


def fetch(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(request, timeout=TIMEOUT_SEC) as response:
        data = response.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise OSError(f"larger than {MAX_BYTES} bytes")
        # A read with a limit returns what has come when the connection breaks, without an error.
        if response.length:
            raise http.client.IncompleteRead(data, response.length)
        return data


def _cached(url: str) -> Path | None:
    photo_id = url.rsplit("/", 1)[-1]
    known = next(DIR.glob(f"{photo_id}.*"), None)
    if known is not None and time.time() - known.stat().st_mtime < MAX_AGE_SEC:
        return known
    try:
        data = fetch(url)
    except (OSError, http.client.HTTPException) as e:
        print(f"photo not fetched: {url}: {e}", file=sys.stderr)
        return known
    suffix = next((ext for magic, ext in FORMATS.items() if data.startswith(magic)), None)
    if suffix is None:
        print(f"photo not fetched: {url}: not a JPEG or PNG image", file=sys.stderr)
        return known
    path = DIR / f"{photo_id}.{suffix}"
    write_atomic(path, data)
    if known is not None and known != path:
        known.unlink()
    return path


def export(urls: Iterable[str], out: Path) -> dict[str, str]:
    """Copy the photos to `out` and return the file name of every photo that was obtained."""
    wanted = sorted(set(urls))
    if not wanted:
        return {}
    DIR.mkdir(parents=True, exist_ok=True)
    out.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(8) as pool:
        found = dict(zip(wanted, pool.map(_cached, wanted), strict=True))
    names = {url: path.name for url, path in found.items() if path is not None}
    for name in names.values():
        shutil.copyfile(DIR / name, out / name)
    print(f"teacher photos: {len(names)} of {len(wanted)}")
    return names
