"""Collect the PDFs expected by the website from a full notes build."""

import argparse
import hashlib
import json
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory

from notes_build.common import discover, find_cheatsheets


def _digest(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def collect(src: Path, pdf: Path, dest: Path) -> None:
    targets: dict[str, Path] = {}
    for doc in discover(src):
        names = [doc.out_name] if doc.has_pdf else []
        if doc.kind == "prep":
            names.extend(sheet.out_name for sheet in find_cheatsheets(src, doc.course, doc.week_id))
        for name in names:
            source = pdf / doc.course / f"{name}.pdf"
            flat = f"{doc.course}_{name}.pdf".replace("-", "_")
            if flat in targets:
                raise ValueError(f"PDF collision: {targets[flat]} and {source}")
            if not source.is_file() or not source.stat().st_size:
                raise FileNotFoundError(f"Missing or empty PDF: {source}")
            targets[flat] = source
    if not targets:
        raise ValueError("No PDFs to publish")
    dest.mkdir(parents=True, exist_ok=True)
    manifest = dest / ".collect-pdfs.json"
    if manifest.is_symlink():
        raise ValueError(f"Unexpected symlink: {manifest}")
    owned = {}
    if manifest.exists():
        data = json.loads(manifest.read_text())
        if not isinstance(data, dict) or not isinstance(data.get("sha256"), dict):
            raise ValueError(f"Unrecognized PDF manifest: {manifest}")
        owned = data["sha256"]
    previous = [entry for entry in dest.iterdir() if entry != manifest]
    for entry in previous:
        if (
            entry.is_symlink()
            or not entry.is_file()
            or entry.suffix != ".pdf"
            or owned.get(entry.name) != _digest(entry)
        ):
            raise ValueError(f"Unmanaged file in destination: {entry}")
    # Stage copies before replacing any entries, including files with other hard links.
    with TemporaryDirectory(dir=dest) as directory:
        stage = Path(directory)
        for flat, source in targets.items():
            shutil.copyfile(source, stage / flat)
        hashes = {name: _digest(stage / name) for name in targets}
        (stage / manifest.name).write_text(json.dumps({"sha256": hashes}))
        for flat in targets:
            (stage / flat).replace(dest / flat)
        for stale in previous:
            if stale.name not in targets:
                stale.unlink()
        (stage / manifest.name).replace(manifest)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    collect(Path("content"), Path("build/pdf"), parser.parse_args().destination)
