"""Validate the actual distribution payloads, including Finder metadata."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile


def run(*args):
    subprocess.run(args, check=True)


def verify(app):
    run("codesign", "--verify", "--deep", "--strict", "--verbose=1", app)


with tempfile.TemporaryDirectory(prefix="RealIDE test ") as folder:
    root = Path(folder)
    volume = root / "disk"
    run("diskutil", "image", "attach", "--readOnly", "--nobrowse",
        "--mountPoint", volume, sys.argv[1])
    try:
        if os.readlink(volume / "Applications") != "/Applications":
            raise ValueError("Invalid Applications shortcut")
        verify(volume / "RealIDE.app")
        run("ditto", volume / "RealIDE.app", root / "DMG copy/RealIDE.app")
    finally:
        run("diskutil", "eject", volume)
    run("ditto", "-x", "-k", sys.argv[2], root / "ZIP")
    for source in ["DMG copy", "ZIP"]:
        app = root / source / "RealIDE.app"
        verify(app)
        run("node", "desktop/check-package.js", app)
