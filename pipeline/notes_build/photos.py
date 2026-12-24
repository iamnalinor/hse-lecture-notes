"""Teacher photos for the syllabus pages: fetched from hse.ru during the build and served with the site.

A photo is fetched once and then taken from `.cache/pud-photos/`. One that cannot be fetched is only reported:
the page shows the teacher's initials instead, and hse.ru being down must not stop a deploy.
"""

import http.client
import shutil
import sys
import urllib.request
from collections.abc import Iterable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .common import CACHE

DIR = CACHE / "pud-photos"
TIMEOUT_SEC = 10
FORMATS = {b"\xff\xd8\xff": "jpg", b"\x89PNG": "png"}


def fetch(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(request, timeout=TIMEOUT_SEC) as response:
        return response.read()


def _cached(url: str) -> Path | None:
    photo_id = url.rsplit("/", 1)[-1]
    known = next(DIR.glob(f"{photo_id}.*"), None)
    if known is not None:
        return known
    try:
        data = fetch(url)
    except (OSError, http.client.HTTPException) as e:
        print(f"photo skipped: {url}: {e}", file=sys.stderr)
        return None
    suffix = next((ext for magic, ext in FORMATS.items() if data.startswith(magic)), None)
    if suffix is None:
        print(f"photo skipped: {url}: not a JPEG or PNG image", file=sys.stderr)
        return None
    path = DIR / f"{photo_id}.{suffix}"
    path.write_bytes(data)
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
