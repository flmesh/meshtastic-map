# Coordinated release assembly

The Production images workflow validates the application and migration images
on native AMD64 and ARM64 runners. Pull requests and manual workflow runs
also exercise coordinated release assembly; pushes to main retain the normal
validation and small evidence artifacts only.

Assembly is a dry run, with contents-read permissions only. It does not
create a Git tag, upload to GHCR, attest a published image or create a release.

## Inputs and outputs

The native jobs save OCI archives before scanning and upload those same
archives only after tests, inventories, SBOM generation and vulnerability
gates succeed. The assembly job checks SHA-256 sums, platform and revision
metadata, image manifests and the scan reports before building two local OCI
indexes. Each index must contain precisely the two original native manifest
digests; a rebuild or digest change fails validation.

The coordinated-release-evidence artifact contains both index manifests and
digests, the original native manifest files, SBOMs, scan reports, license
inventories, base image metadata, tested protobuf revision, runtime versions
and a release manifest identifying both intended digest references. These
references are planned, not evidence that anything exists in GHCR.

Native archives expire after one day. Small coordinated evidence expires after
three days. Only manual workflow runs upload the assembled OCI layouts, also
for one day. No OS source archives are collected.

## Next step

A separate authorized publication workflow must implement the shared
YYYY.MM-rN version, tag/main ancestry validation, collision checks, digest-
preserving registry copies, registry verification, attestations and release
evidence publication. Do not treat a PR dry-run digest as a published image
or a stable release version. Use the exact validated archives from the
authorized release run, not a rebuild after scanning.

Before publication, review any specific outstanding redistribution obligations
under the downstream distribution policy. The assembly checks do not
constitute a legal compliance determination.
