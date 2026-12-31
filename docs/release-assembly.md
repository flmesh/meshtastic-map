# Coordinated release assembly

The Production images workflow validates the application and migration images
on native AMD64 and ARM64 runners. Pull requests and manual workflow runs
also exercise coordinated release assembly; pushes to main retain the normal
validation and small evidence artifacts only.

Assembly has contents-read permissions only. Publication is a separate job
that runs only for an explicitly authorized manual dispatch on a release tag.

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

For each image and architecture, the release manifest summarizes installed
Prisma components by package name and version. The application inventory
includes `@prisma/client` and `@prisma/adapter-mariadb`; the migration inventory
includes `prisma` and `@prisma/engines`. The full SBOMs and npm inventories retain
transitive dependencies; the summary is not an exhaustive dependency list.

Native archives expire after one day. Small coordinated evidence expires after
three days. Only manual workflow runs upload the assembled OCI layouts, also
for one day. No OS source archives are collected.

## Authorized publication

Create an annotated Git tag vYYYY.MM-rN on a reviewed, green main commit.
Creating or pushing the tag alone does not publish anything. After explicit
approval, run the Production images workflow on that tag:

```sh
gh workflow run production-images.yml --ref v2026.12-r1 -f publish=true
```

Omit publish or set it to false for a dry run. The workflow validates tag
syntax and main ancestry, builds with the shared version label, and passes the
exact tested images through assembly. The publication job alone receives
package, attestation and release write permissions.

Both GHCR destination tags are checked before either upload. An existing tag
is accepted only when its index digest matches the assembled index. Unknown
registry errors stop publication. Both indexes and all four native manifests
are verified against the registry before attesting index provenance (public
repository) and platform SBOMs. No latest tag is written.

GHCR does not provide an atomic transaction across two packages. If one upload
succeeds and the other fails, do not overwrite the first tag or rebuild to
resume. Re-run only the failed publication job while the original artifacts
remain available, after reviewing the failure. If the original layouts have
expired, investigate recovery or use a new release revision rather than
overwriting a tag. Avoid concurrent out-of-band writes to release tags.

The job creates a draft GitHub release with checksummed evidence, both
immutable image references, and a compact evidence archive. Review registry
visibility, attestations, evidence and any specific outstanding redistribution
obligations before manually publishing the draft. Infrastructure deployment
remains separately authorized.
