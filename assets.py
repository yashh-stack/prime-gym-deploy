"""Reproduce the browser bundle on Streamlit without a Node installation."""

import base64
import hashlib
import io
import json
import os
import tarfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
FILES = {
    "@mediapipe/tasks-vision": [
        "vision_bundle.mjs",
        "wasm/vision_wasm_internal.js",
        "wasm/vision_wasm_internal.wasm",
        "wasm/vision_wasm_nosimd_internal.js",
        "wasm/vision_wasm_nosimd_internal.wasm",
    ],
    "sql.js": ["dist/sql-wasm-browser.js", "dist/sql-wasm-browser.wasm"],
}


def get(url):
    with urllib.request.urlopen(url, timeout=90) as response:
        return response.read()


def install(dest):
    dest.mkdir(parents=True, exist_ok=True)
    pkgs = json.loads((ROOT / "package-lock.json").read_text())["packages"]
    for name, files in FILES.items():
        meta = pkgs["node_modules/" + name]
        raw = get(meta["resolved"])
        if (
            "sha512-" + base64.b64encode(hashlib.sha512(raw).digest()).decode()
            != meta["integrity"]
        ):
            raise ValueError("Dependency verification failed")
        with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as t:
            for f in files:
                (dest / Path(f).name).write_bytes(t.extractfile("package/" + f).read())
    model = get(
        "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task"
    )
    if (
        hashlib.sha256(model).hexdigest()
        != "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a"
    ):
        raise ValueError("Model verification failed")
    (dest / "pose.task").write_bytes(model)


if __name__ == "__main__":
    install(Path(os.environ.get("FORM_VENDOR", ROOT / "site/vendor")))
