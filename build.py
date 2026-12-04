#!/usr/bin/env python3
"""Builds the single-file app: src/shell.html + src/core.js + src/app.js + src/logo.svg -> index.html"""
import base64, pathlib, re

root = pathlib.Path(__file__).resolve().parent
src = root / "src"
shell = (src / "shell.html").read_text(encoding="utf-8")
core = (src / "core.js").read_text(encoding="utf-8").replace('if (typeof module !== "undefined") module.exports = RC;', "")
app = (src / "app.js").read_text(encoding="utf-8")
logo = (src / "logo.svg").read_text(encoding="utf-8")
assert "</script" not in core and "</script" not in app

logo_inner = re.sub(r"^<svg[^>]*>|</svg>\s*$", "", logo.strip())
favicon = "data:image/svg+xml;base64," + base64.b64encode(logo.encode("utf-8")).decode("ascii")

out = (shell.replace("/*FAVICON*/", favicon)
            .replace("/*LOGO*/", logo_inner)
            .replace("/*CORE*/", core)
            .replace("/*APP*/", app))
(root / "index.html").write_text(out, encoding="utf-8")
print(f"index.html  {len(out) // 1024} KB")
