"""Check repository YAML and JSON data against their registered schemas."""

import argparse
import sys
from pathlib import Path

from schemas import registry


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="*", type=Path, help="Defaults to all registered data files.")
    paths = parser.parse_args().files
    if not paths:
        paths = [path for group in registry.data_files().values() for path in group]
    failed = False
    for path in paths:
        kind = registry.kind_for(path)
        errors = registry.errors(path, kind) if kind else ["no schema registered"]
        for error in errors:
            print(f"{path}: {error}", file=sys.stderr)
            failed = True
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
