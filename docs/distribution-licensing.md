# Downstream distribution licensing and release policy

## Scope and status

This policy applies to FLMesh production images derived from
[liamcottle/meshtastic-map](https://github.com/liamcottle/meshtastic-map).
It describes downstream distribution requirements, not a relicensing of upstream
software or a legal opinion. Implementation and compliance verification remain
outstanding. No production image publication is authorized by this document.

## Upstream licensing

The root LICENSE and README identify MIT; package.json declares ISC.
Preserve the upstream declarations, lockfile metadata, copyright notices and
license text without alteration. Record the discrepancy in distribution evidence
rather than resolving it on behalf of upstream. Do not represent the entire
container filesystem as MIT-licensed.

## Downstream contributions

Original FLMesh contributions to production packaging, build automation,
validation, security scanning, release engineering and associated documentation
are licensed under the MIT License in [LICENSE.flmesh](../LICENSE.flmesh),
to the extent their contributors have authority to grant those rights.
This declaration does not supersede upstream or third-party licensing or
copyright notices, including those applicable to inherited portions of modified
files. Contributors must have the right to submit their contributions under
the applicable license.

[AUTHORS.flmesh](../AUTHORS.flmesh) acknowledges downstream contributors
without implying copyright assignment or ownership by the FLMesh organization.
Use SPDX-License-Identifier: MIT in original downstream files where supported,
after verifying their licensing scope; do not indiscriminately relabel inherited
or third-party files. Preserve the downstream license notice alongside the
covered material when redistributing it, including applicable release evidence.

## External Meshtastic protobufs

Upstream intentionally excludes GPLv3 Meshtastic schemas from its distribution.
FLMesh will preserve this boundary. Neither distributed image nor its layers
or published image archives may contain the externally acquired Meshtastic
protobuf checkout or generated derivatives of those schemas.

The collector uses its existing --protobufs-path option. Operators obtain the
schemas directly from upstream at the release's tested revision, verify their
integrity, preserve applicable notices, and mount them read-only at runtime.
Infrastructure provisioning owns acquisition, permissions, mount configuration
and coordinated upgrades/rollback. No startup download is required.

The current tested reference is meshtastic/protobufs commit
95c5f8c1c4223bb27faa81417b90560037f8ad31 (v2.8.1-1-g95c5f8c).
Release metadata must record the actual tested commit; this example is not a
permanent second pin. Keep production and regression references synchronized
under Renovate, with automerge disabled.

Native AMD64 and ARM64 tests must acquire schemas independently of the image
build context, mount them read-only, and exercise collector ingestion using
the same images intended for distribution. Validate schema compatibility and
absence of external schema material from every final image layer. Map/API and
migration must operate without the external mount.

This boundary reduces direct redistribution scope; it does not conclusively
resolve whether runtime use of the schemas constitutes a combined or derivative
work. Do not claim that separate delivery automatically establishes compliance.
Any unresolved material legal interpretation must be reviewed before publication.

## Redistribution obligations

Inventory the actual contents of each application and migration image on both
architectures, including base OS packages, Node and bundled components, npm
dependencies, Prisma native engines, generated files, vendored browser assets,
fonts, images and other non-package files. Distinguish remotely loaded assets
from redistributed files and copyright licenses from trademark permissions.

For each component record exact identity/version, applicable license expression,
source origin, notices, required source or other redistribution material,
checksums and review outcome. Investigate missing, ambiguous or conflicting
metadata and applicable exceptions. Preserve all required license and copyright
notices and attribution, including notices required to accompany the binaries.
An SBOM or a collection of LICENSE files alone is not compliance evidence.

For copyleft object code (including applicable Alpine packages), determine the
license-specific source-distribution requirements. Provide exact corresponding
source, applicable patches, configuration and build/install scripts as required,
with durable access for recipients for the required period. Do not rely solely
on mutable upstream links or expiring CI artifacts. Record and verify the chosen
source access mechanism before any covered image is distributed, including
public CI artifacts. Apply the requirements of each license version separately.
If obligations cannot be satisfied, do not distribute the affected material.

Produce per-image, per-architecture license inventories and redistribution
bundles. Shared source materials may be deduplicated with explicit integrity
references. Generate distribution notices after inventory review, not before.
Fail closed on unknown or unresolved redistribution obligations. A completed
inventory must be reviewed before enabling publication.

References: [GPLv3](https://www.gnu.org/licenses/gpl-3.0.en.html),
[GPLv2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.en.html),
[GNU GPL FAQ](https://www.gnu.org/licenses/gpl-faq.html).

## Coordinated releases

Use downstream calendar versions YYYY.MM-rN (for example 2026.12-r1), with
positive revisions starting at r1 each calendar month and Git tags prefixed
with v. Both ghcr.io/flmesh/meshtastic-map and
ghcr.io/flmesh/meshtastic-map-migrate share the same version. Preserve the
upstream npm version. Never overwrite a version tag with different content;
do not publish an implicit latest tag. Deploy by immutable OCI index digest.

Build both targets natively on AMD64 and ARM64. Validate, archive, generate
SPDX SBOMs, comprehensive vulnerability reports and blocking fixable
high/critical vulnerability gates for all four variants. Assemble two verified
OCI indexes from the exact tested and scanned archives without rebuilding.
Verify checksums, platform descriptors and digests. Record source commit,
upstream baseline, Node digest, Prisma versions and tested protobuf revision.
Keep Prisma CLI/client and shared input pins synchronized.

Require explicit authorization before registry upload, not merely before
publishing a GitHub release. Use minimal job permissions and digest-pinned
actions. Check both destination tags for collisions before uploading either
image; recover partial publication only when existing digests match exactly.
Verify actual registry digests and attest index provenance and platform SBOMs
against published digests. Provide checksummed release evidence, durable
redistribution materials and both immutable image references. Create a draft
release only after both images and required evidence are verified; require
manual review and approval before publishing the release.

## Implementation order

1. Record this policy without changing upstream files.
2. Separate external protobuf provisioning from production packaging and tests.
3. Implement and review actual component inventories and redistribution materials.
4. Implement coordinated release assembly without registry write access.
5. Implement authorized GHCR publication and draft release automation.

Infrastructure deployment is a separate phase after publication is complete
and explicitly approved.
