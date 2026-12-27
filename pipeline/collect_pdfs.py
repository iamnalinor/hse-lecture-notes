"""Collect the PDFs expected by the website from a full notes build."""

import argparse
import shutil
from pathlib import Path

from notes_build.common import discover, find_cheatsheets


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
    previous = list(dest.iterdir())
    for entry in previous:
        if entry.is_symlink() or not entry.is_file() or entry.suffix != ".pdf":
            raise ValueError(f"Expected only regular PDF files in destination, found {entry}")
    for flat, source in targets.items():
        shutil.copyfile(source, dest / flat)
    # A note without a PDF any more, or one that is gone, would be served from the previous copy.
    for stale in previous:
        if stale.name not in targets:
            stale.unlink()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    collect(Path("content"), Path("build/pdf"), parser.parse_args().destination)
