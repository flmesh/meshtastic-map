# Downstream production packaging

Additive build independent of upstream Dockerfile, Compose and startup scripts.

Targets: application (Map and MQTT collector) and migration (Prisma CLI and migrations). Both inherit Node's entrypoint and CMD and use the unprivileged node user. Build natively for linux/amd64 and linux/arm64. The Node base index is pinned; the test-only MariaDB and Mosquitto tags are provisional compatibility fixtures, not production selections.

The workflow checks out meshtastic/protobufs at known working revision 95c5f8c1c4223bb27faa81417b90560037f8ad31 (v2.8.1-1-g95c5f8c) and copies only protocol files and license. The collector resolves imports from that directory first, then from the installed protobufjs package (PR #12); no duplicate Google descriptor is needed. Renovate tracks master digest updates for review, not automatic merge. npm manifests remain upstream-owned. npm may retain Prisma CLI as an optional peer of Prisma Client even when dev dependencies are omitted; explicitly remove the locked CLI-only dependency closure from the production dependency stage, then copy the generated client from the full build stage. The migration dependency closure is copied from the same npm ci as the generated client; changes to Prisma's CLI dependency graph require reviewing the copy list.

Run commands (with DATABASE_URL supplied by deployment):
- Application: src/index.js
- Application: src/mqtt.js followed by broker and operational arguments
- Migration: /app/node_modules/.bin/prisma migrate deploy

Migration must complete successfully before either application service starts.

## Release boundary

This first change validates images only. No GHCR push, public image archives, production secrets or deployment changes. A subsequent release workflow must assemble the tested native image manifests, verify both indexes, publish coordinated immutable references, record checksums, SBOMs, provenance and attestations, and produce license inventories/materials and a redistribution review. In particular, protobuf definitions are GPLv3 and upstream intentionally does not distribute them; preserve the license and review corresponding-source and combined-work obligations before distributing the image. An SBOM or retaining the license alone does not resolve these obligations. The upstream app LICENSE is MIT despite npm metadata stating ISC.

CI scan policy follows ugns/caddy: retain comprehensive findings and block fixable high/critical findings. Do not modify upstream dependency files just to silence findings; review upstream updates or explicit downstream packaging fixes separately.

## Temporary Node LTS compatibility matrix

Compare Node 22 (existing pinned baseline), 24 and 26 on native AMD64 and ARM64. Candidate official major tags were resolved in run 48992117060 and are pinned to the same OCI index digest for both architectures. Inspect by digest only (Skopeo rejects combined tag and digest references), verify the raw index digest and both platforms, and retain the index and reference with each job's evidence. Run existing Jest tests in a separate build target, then unchanged functional and security gates. No npm manifest or lockfile updates. Collapse the matrix and pin the selected release before publication.
