#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Publish the exact indexes from the authorized assembly run.
set -euo pipefail
root=$1
version=$2
revision=$3
[[ "$version" =~ ^[0-9]{4}\.(0[1-9]|1[0-2])-r[1-9][0-9]*$ ]]
[[ "$revision" =~ ^[a-f0-9]{40}$ ]]
[[ "$GITHUB_EVENT_NAME" == workflow_dispatch && "$GITHUB_REF" == "refs/tags/v$version" ]]
[[ "$GITHUB_REPOSITORY" == flmesh/meshtastic-map ]]
(cd "$root/evidence" && sha256sum --strict -c SHA256SUMS)
jq -e --arg rev "$revision" --arg version "$version" '.source_revision == $rev and .version == $version and .publication == "not-authorized"' "$root/evidence/release-manifest.json"
declare -A images=( [application]=ghcr.io/flmesh/meshtastic-map [migration]=ghcr.io/flmesh/meshtastic-map-migrate )
declare -A expected exists
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
for target in application migration; do
    expected[$target]=$(cat "$root/evidence/$target-index-digest.txt")
    [[ "${expected[$target]}" =~ ^sha256:[a-f0-9]{64}$ ]]
    skopeo inspect --raw "oci:$root/$target:release" > "$tmp/$target-local"
    cmp "$tmp/$target-local" "$root/evidence/$target-index.json"
    test "sha256:$(sha256sum "$tmp/$target-local" | cut -d ' ' -f1)" = "${expected[$target]}"
done
# Complete both collision checks before the first write. Unknown errors fail closed.
for target in application migration; do
    dest="docker://${images[$target]}:$version"
    if skopeo inspect --raw "$dest" > "$tmp/remote" 2>"$tmp/error"; then
        test "sha256:$(sha256sum "$tmp/remote" | cut -d ' ' -f1)" = "${expected[$target]}" || {
            echo "::error::Existing release tag has a different digest: $dest"; exit 1;
        }
        exists[$target]=true
    elif grep -qiE 'manifest unknown|name unknown' "$tmp/error"; then
        exists[$target]=false
    else
        cat "$tmp/error" >&2; exit 1
    fi
done
for target in application migration; do
    dest="docker://${images[$target]}:$version"
    if [[ "${exists[$target]}" == false ]]; then
        skopeo copy --all --preserve-digests "oci:$root/$target:release" "$dest"
    fi
    verified=false
    for delay in 0 5 10 20 30 30; do
        sleep "$delay"
        if skopeo inspect --raw "$dest" > "$tmp/remote"; then
            test "sha256:$(sha256sum "$tmp/remote" | cut -d ' ' -f1)" = "${expected[$target]}"
            verified=true
            break
        fi
    done
    [[ "$verified" == true ]]
    printf '%s@%s\n' "${images[$target]}" "${expected[$target]}" > "$root/evidence/$target-image-reference.txt"
    printf '%s=%s\n' "$target" "${expected[$target]}" >> "$GITHUB_OUTPUT"
    for arch in amd64 arm64; do
        digest=$(jq -er --arg arch "$arch" '.manifests[] | select(.platform.os == "linux" and .platform.architecture == $arch) | .digest' "$root/evidence/$target-index.json")
        [[ "$digest" =~ ^sha256:[a-f0-9]{64}$ ]]
        skopeo inspect --raw "docker://${images[$target]}@$digest" > "$tmp/platform"
        cmp "$tmp/platform" "$root/evidence/$arch/$target-manifest.json"
        printf '%s_%s=%s\n' "$target" "$arch" "$digest" >> "$GITHUB_OUTPUT"
    done
done
