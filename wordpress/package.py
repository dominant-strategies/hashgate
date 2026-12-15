"""Build the installable plugin from an explicit, reproducible file list."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
import sys

root = Path(__file__).resolve().parents[1]
plugin = root / "wordpress/hashgate"
output = Path(sys.argv[1]) if len(sys.argv) > 1 else root / "dist/hashgate.zip"
output.parent.mkdir(exist_ok=True, parents=True)
files = {name: plugin / name for name in (
    "hashgate.php", "uninstall.php", "assets/forms.js", "assets/hashgate.svg", "readme.txt", "LICENSE"
)}
files.update({
    "assets/solver.wasm": root / "embedded/solver.wasm",
    "source/compile-wasm.mjs": root / "scripts/compile-wasm.mjs",
    "source/NOTICE": root / "LICENSE",
    "source/Apache-2.0.txt": root / "wordpress/Apache-2.0.txt",
})
with ZipFile(output, "w") as archive:
    for name, path in sorted(files.items()):
        info = ZipInfo("hashgate/" + name)
        info.external_attr = 0o100644 << 16
        archive.writestr(info, path.read_bytes(), compress_type=ZIP_DEFLATED)
print(output)
