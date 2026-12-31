#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Assemble tested native image archives without rebuilding or registry writes.
set -euo pipefail
incoming=$1
out=$2
revision=$3
version=$4
[[ "$version" == development || "$version" =~ ^[0-9]{4}\.(0[1-9]|1[0-2])-r[1-9][0-9]*$ ]]
mkdir -p "$out/evidence"
[[ "$revision" =~ ^[0-9a-f]{40}$ ]]
for arch in amd64 arm64; do
    dir="$incoming/release-native-$arch"
    (cd "$dir" && sha256sum --strict -c SHA256SUMS)
    mkdir -p "$out/evidence/$arch"
    cp "$dir"/*.json "$out/evidence/$arch/"
done
for metadata in node-base.json node-index.json protobuf-compatibility.json; do
    cmp "$incoming/release-native-amd64/$metadata" "$incoming/release-native-arm64/$metadata"
done
for target in application migration; do
    manifest="localhost/meshtastic-$target:assembly-$$"
    podman manifest create "$manifest"
    trap 'podman manifest rm "$manifest" >/dev/null 2>&1 || true' EXIT
    for arch in amd64 arm64; do
        dir="$incoming/release-native-$arch"
        archive="oci-archive:$dir/$target.tar"
        skopeo inspect --raw "$archive" | cmp - "$dir/$target-manifest.json"
        skopeo inspect --config "$archive" | python3 -c '
import json, sys
c = json.load(sys.stdin)
assert (c["os"], c["architecture"]) == ("linux", sys.argv[1]), c
assert c["config"]["Labels"]["org.opencontainers.image.revision"] == sys.argv[2], c
assert c["config"]["Labels"]["org.opencontainers.image.version"] == sys.argv[3], c
assert c["config"]["User"] == "node", c
' "$arch" "$revision" "$version"
        jq -e '(.matches | type == "array") and ([.matches[] | select((.vulnerability.severity | ascii_downcase) == "high" or (.vulnerability.severity | ascii_downcase) == "critical")] | length == 0)' "$dir/$target-scan.json"
        jq -e '.matches | type == "array"' "$dir/$target-scan-all.json"
        jq -e '.spdxVersion and (.packages | type == "array")' "$dir/$target.spdx.json"
        jq -e --arg arch "$arch" --arg target "$target" '.architecture == $arch and .image_target == $target and .node_license.sha256' "$dir/license-inventory-$target-$arch.json"
        podman manifest add "$manifest" "$archive"
    done
    podman manifest push --all --format oci "$manifest" "oci:$out/$target:release"
    skopeo inspect --raw "oci:$out/$target:release" > "$out/evidence/$target-index.json"
    python3 - "$out" "$target" <<'PY'
import hashlib
import json
import sys
from pathlib import Path

out, target = Path(sys.argv[1]), sys.argv[2]
evidence = out / "evidence"
raw = (evidence / f"{target}-index.json").read_bytes()
index = json.loads(raw)
assert index["mediaType"] == "application/vnd.oci.image.index.v1+json"
expected = {
    ("linux", arch): "sha256:" + hashlib.sha256(
        (evidence / arch / f"{target}-manifest.json").read_bytes()).hexdigest()
    for arch in ("amd64", "arm64")
}
actual = {(m["platform"]["os"], m["platform"]["architecture"]): m["digest"]
          for m in index["manifests"]}
assert len(index["manifests"]) == 2 and actual == expected, (actual, expected)
(evidence / f"{target}-index-digest.txt").write_text(
    "sha256:" + hashlib.sha256(raw).hexdigest() + "\n")
PY
    podman manifest rm "$manifest"
    trap - EXIT
done
python3 - "$out/evidence" "$revision" "$version" <<'PY'
import json
import sys
from pathlib import Path

root, revision, version = Path(sys.argv[1]), sys.argv[2], sys.argv[3]
data = {"source_revision": revision, "version": version, "publication": "not-authorized",
        "upstream_baseline": "de056aeb9b7e6b238b2c719331b7dee0c63499b9",
        "node_base": json.loads((root / "amd64/node-base.json").read_text()),
        "protobuf_compatibility": json.loads((root / "amd64/protobuf-compatibility.json").read_text()),
        "images": {}}
for target, name in (("application", "meshtastic-map"), ("migration", "meshtastic-map-migrate")):
    digest = (root / f"{target}-index-digest.txt").read_text().strip()
    data["images"][target] = {"index_digest": digest,
        "planned_reference": f"ghcr.io/flmesh/{name}@{digest}", "platforms": {}}
    for arch in ("amd64", "arm64"):
        inv = json.loads((root / arch / f"license-inventory-{target}-{arch}.json").read_text())
        data["images"][target]["platforms"][arch] = {
            "node_version": inv["node_version"],
            "prisma": [{"name": p["name"], "version": p["version"]}
                       for p in inv["npm_manifests"] if p["name"] in (
                           "prisma",
                           "@prisma/client",
                           "@prisma/engines",
                           "@prisma/adapter-mariadb",
                       )]}
(root / "release-manifest.json").write_text(json.dumps(data, indent=2, sort_keys=True) + "\n")
PY
(cd "$out/evidence" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS)
(cd "$out/evidence" && sha256sum --strict -c SHA256SUMS)
chmod -R a+rX "$out"
