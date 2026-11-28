"""Reproduce the adaptation from the pinned public NSRingo development bundle."""
from hashlib import sha256
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
src = Path(sys.argv[1]).read_bytes()
expected = "74eb02e3eabf9a68b5bd973f100e49f2a08a679742dd76d4ed391c61b24a5ae1"
if sha256(src).hexdigest() != expected:
    raise SystemExit("Wrong upstream bundle digest")
anchor = b"/***************** Processing *****************/\n!(async () => {"
if src.count(anchor) != 1:
    raise SystemExit("Unexpected upstream entry point")
body = src.split(anchor, 1)[0]
needle = b"patch[name] = result;"
if body.count(needle) != 1:
    raise SystemExit("Unexpected WK3 FlatBuffer write-back")
body = body.replace(needle, b"patch[name] = normalizeLocalWK3(name, result, original);")
(HERE / "weatherkit-wk3-local.js").write_bytes(
    body + (HERE / "local-entry.js.txt").read_bytes()
)
