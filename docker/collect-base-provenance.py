#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Resolve installed Alpine origins to exact aports trees, without executing recipes."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=Path)
    parser.add_argument("arch", choices=("amd64", "arm64"))
    args = parser.parse_args()
    dist = args.dist
    origins = {}
    for target in ("application", "migration"):
        inventory = json.loads((dist / f"license-inventory-{target}-{args.arch}.json").read_text())
        for pkg in inventory["apk_packages"]:
            origin, commit = pkg["origin"], pkg["aports_commit"]
            if not re.fullmatch(r"[A-Za-z0-9_.+-]+", origin or "") or origin in (".", ".."):
                raise SystemExit(f"Invalid APK origin: {origin}")
            if not re.fullmatch(r"[0-9a-f]{40}", commit or ""):
                raise SystemExit(f"Missing aports commit: {pkg['name']}")
            key = (origin, commit)
            origins.setdefault(key, []).append({
                "target": target, "package": pkg["name"], "version": pkg["version"],
                "license": pkg["declared_license"], "architecture": pkg["architecture"]})
    if not origins:
        raise SystemExit("Empty source origin inventory")
    out = dist / "aports-recipes"
    out.mkdir(exist_ok=True)
    results = []
    with tempfile.TemporaryDirectory() as tmp:
        repo = Path(tmp)
        git(repo, "init", "-q")
        git(repo, "remote", "add", "origin", "https://github.com/alpinelinux/aports.git")
        git(repo, "config", "remote.origin.promisor", "true")
        git(repo, "config", "remote.origin.partialclonefilter", "blob:none")
        for (origin, commit), packages in sorted(origins.items()):
            git(repo, "fetch", "--no-tags", "--depth=1", "--filter=blob:none", "origin", commit)
            if git(repo, "rev-parse", "FETCH_HEAD").decode().strip() != commit:
                raise SystemExit(f"Unexpected fetched revision: {origin}")
            candidates = []
            for section in ("main", "community", "testing"):
                path = f"{section}/{origin}"
                if git(repo, "ls-tree", "--name-only", commit, f"{path}/APKBUILD").strip():
                    candidates.append(path)
            if len(candidates) != 1:
                raise SystemExit(f"Cannot uniquely locate recipe: {origin}@{commit}: {candidates}")
            path = candidates[0]
            archive = git(repo, "archive", "--format=tar.gz", commit, path)
            name = f"{origin}-{commit}.tar.gz"
            (out / name).write_bytes(archive)
            results.append({
                "origin": origin, "aports_commit": commit, "recipe_path": path,
                "recipe_url": f"https://gitlab.alpinelinux.org/alpine/aports/-/tree/{commit}/{path}",
                "recipe_archive": f"aports-recipes/{name}",
                "recipe_archive_sha256": hashlib.sha256(archive).hexdigest(),
                "installed_packages": packages,
                "source_archive_status": "not-collected",
                "recipe_version_status": "review-required",
            })
            print(f"{origin}: {path}@{commit}")
    (dist / f"aports-provenance-{args.arch}.json").write_text(json.dumps({
        "architecture": args.arch, "status": "review-required",
        "recipe_repository": "https://github.com/alpinelinux/aports.git",
        "origins": results,
    }, indent=2, sort_keys=True) + "\n")


if __name__ == "__main__":
    main()
