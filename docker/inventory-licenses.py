#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Collect review evidence from a saved production image's merged filesystem.

Metadata is declarative, not a license determination. No release approval is
implied. Run against a Podman-mounted image, without executing image code.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("target", choices=("application", "migration"))
    parser.add_argument("arch", choices=("amd64", "arm64"))
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    root = args.root.resolve()
    def relative(path):
        return path.relative_to(root).as_posix()

    def files(directory):
        # Do not follow filesystem symlinks out of the image.
        return sorted(p for p in directory.rglob("*")
                      if p.is_file() and not p.is_symlink())

    def record(path):
        return {"path": relative(path), "sha256": digest(path),
                "size": path.stat().st_size}

    apk = []
    for block in (root / "lib/apk/db/installed").read_text().split("\n\n"):
        fields = dict(line.split(":", 1) for line in block.splitlines()
                      if ":" in line)
        if "P" in fields:
            apk.append({"name": fields["P"], "version": fields["V"],
                        "origin": fields.get("o"), "declared_license": fields.get("L"),
                        "aports_commit": fields.get("c"),
                        "architecture": fields.get("A")})
    if not apk:
        raise SystemExit("Empty APK inventory")

    modules = root / "app/node_modules"
    npm = []
    for path in files(modules):
        if path.name != "package.json":
            continue
        # Identify installed package roots, not arbitrary nested manifests.
        parts = path.relative_to(modules).parts
        if len(parts) < 2:
            continue
        parents = parts[:-1]
        start = max((i + 1 for i, part in enumerate(parents)
                     if part == "node_modules"), default=0)
        tail = parents[start:]
        if not (len(tail) == 1 or (len(tail) == 2 and tail[0].startswith("@"))):
            continue
        meta = json.loads(path.read_text())
        npm.append({"path": relative(path.parent), "name": meta.get("name"),
                    "version": meta.get("version"), "declared_license": meta.get("license"),
                    "legacy_licenses": meta.get("licenses"),
                    "repository": meta.get("repository"),
                    "manifest_sha256": digest(path)})
    if not npm:
        raise SystemExit("Empty npm inventory")

    public = files(root / "app/src/public")
    if args.target == "application" and not public:
        raise SystemExit("Missing application public assets")
    if args.target == "migration" and public:
        raise SystemExit("Unexpected migration public assets")

    native = [p for p in files(modules)
              if p.suffix in {".node", ".so", ".wasm"}
              or p.name.startswith(("query-engine", "schema-engine", "migration-engine",
                                    "libquery_engine"))]
    notices = []
    notice_pattern = re.compile(r"^(licen[cs]e|copying|copyright|notice|authors|patents|third[-_ ]?party)([._ -].*)?$", re.I)
    for path in files(root):
        if notice_pattern.match(path.name) or relative(path).startswith("usr/share/licenses/"):
            notices.append(record(path))

    project = [record(root / "app" / name)
               for name in ("LICENSE", "LICENSE.flmesh", "AUTHORS.flmesh")]
    node_license = root / "usr/share/licenses/nodejs/LICENSE"
    node_source = node_license.parent / "SOURCE"
    node_version = node_license.parent / "VERSION"
    node_license_url = node_license.parent / "LICENSE.url"
    for material in (node_license, node_source, node_version, node_license_url):
        if not material.is_file() or material.is_symlink() or material.stat().st_size == 0:
            raise SystemExit(f"Missing Node attribution: {material.name}")
    version = node_version.read_text().strip()
    if not re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+", version):
        raise SystemExit("Invalid Node version reference")
    source_url = node_source.read_text().strip()
    license_url = node_license_url.read_text().strip()
    if source_url != f"https://github.com/nodejs/node/tree/{version}" or license_url != f"https://raw.githubusercontent.com/nodejs/node/{version}/LICENSE":
        raise SystemExit("Invalid Node source or license reference")
    result = {
        "schema_version": 1, "status": "review-required",
        "image_target": args.target, "architecture": args.arch,
        "apk_packages": sorted(apk, key=lambda p: p["name"]),
        "npm_manifests": npm,
        "native_artifacts": [record(p) for p in native],
        "public_assets": [record(p) for p in public],
        "license_notice_candidates": notices,
        "project_notices": project,
        "node_binary": record(root / "usr/local/bin/node"),
        "node_license": record(node_license),
        "node_version": version,
        "node_source_url": source_url,
        "node_license_url": license_url,
        "alpine_source_repository": "https://gitlab.alpinelinux.org/alpine/aports",
        "missing_apk_license_metadata": [p["name"] for p in apk if not p["declared_license"]],
        "missing_npm_license_metadata": [p["path"] for p in npm if not p["declared_license"]],
    }
    args.output.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n")
    print(f"{args.target}/{args.arch}: {len(apk)} APK entries, {len(npm)} npm manifests, "
          f"{len(public)} public assets, {len(native)} native artifacts; review required")


if __name__ == "__main__":
    main()
