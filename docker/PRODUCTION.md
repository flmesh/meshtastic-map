# Downstream production packaging

Additive build independent of upstream Dockerfile, Compose and startup scripts.

Targets: application (Map and MQTT collector) and migration (Prisma CLI and migrations). Both preserve Node's official entrypoint script and explicitly restore its ENTRYPOINT and CMD and use the unprivileged node user. Build natively for linux/amd64 and linux/arm64. The Node base index is pinned; the test-only MariaDB and Mosquitto tags are provisional compatibility fixtures, not production selections.

The workflow checks out meshtastic/protobufs at known working revision 95c5f8c1c4223bb27faa81417b90560037f8ad31 (v2.8.1-1-g95c5f8c) and copies only protocol files and license. The collector resolves imports from that directory first, then from the installed protobufjs package (PR #12); no duplicate Google descriptor is needed. Renovate tracks master digest updates for review, not automatic merge. Application manifests remain unchanged by the targeted security remediation (PRs #16–19). Future dependency changes require review and both native regression and production validation. npm may retain Prisma CLI as an optional peer of Prisma Client even when dev dependencies are omitted; explicitly remove the locked CLI-only dependency closure from the production dependency stage, then copy the generated client from the full build stage. The migration dependency closure is copied from the same npm ci as the generated client; changes to Prisma's CLI dependency graph require reviewing the copy list.

Run commands (with DATABASE_URL supplied by deployment):
- Application: src/index.js
- Application: src/mqtt.js followed by broker and operational arguments
- Migration: /app/node_modules/.bin/prisma migrate deploy

Migration must complete successfully before either application service starts.

## Release boundary

This first change validates images only. No GHCR push, public image archives, production secrets or deployment changes. A subsequent release workflow must assemble the tested native image manifests, verify both indexes, publish coordinated immutable references, record checksums, SBOMs, provenance and attestations, and produce license inventories/materials and a redistribution review. In particular, protobuf definitions are GPLv3 and upstream intentionally does not distribute them; preserve the license and review corresponding-source and combined-work obligations before distributing the image. An SBOM or retaining the license alone does not resolve these obligations. The upstream app LICENSE is MIT despite npm metadata stating ISC.

CI scan policy follows ugns/caddy: retain comprehensive findings and block fixable high/critical findings. Do not modify upstream dependency files just to silence findings; review upstream updates or explicit downstream packaging fixes separately.

## Selected Node LTS runtime

Run 48992605109 validated Node 22.24.0, 24.24.0 and 26.15.0 on both native architectures: all four Jest tests and migration, schema, Map API and MQTT integration checks passed. Node 26 (active LTS since 2026-10-28) was selected for its longer support lifecycle and reduced inherited vulnerability findings. Pin the tested OCI index in the Dockerfile; CI derives the inspected reference from that single source and verifies both platforms and the raw digest. Prisma 5 compatibility is empirical, not a claim of vendor support. Run 48993413059 confirmed the only runtime tar package is npm's bundled tar 7.5.22. Keep npm/npx in build and unit-test stages; remove them in an intermediate runtime-filesystem stage, then copy the cleaned filesystem into scratch so inherited layers are not shipped. Restore PATH, WORKDIR, ENTRYPOINT and CMD; retain the existing node user, Alpine package database, OpenSSL, and Node executable. CI verifies the runtime configuration and checks every archived layer for npm files before SBOM and vulnerability scanning. The final images intentionally do not provide npm or npx; use direct node and Prisma CLI commands. The runtime design does not require security exceptions. Targeted application lockfile updates in PRs #16–19 eliminated the remaining 13 fixable high/critical findings per architecture; run 49008350584 verified all four image gates. Comprehensive reports retain findings outside the blocking policy.

Upstream synchronization (PR #14) removed obsolete tracked `src/protos/` definitions. Production packaging uses only the pinned external protobuf checkout.

## Dependency maintenance

Renovate proposes npm updates separately, with in-range updates preferred, major upgrades subject to dashboard approval, and Prisma CLI/client updates grouped for joint review. No automerge or blanket lockfile maintenance. Review generated lockfile changes and run both native workflows. Transitive security findings may still require targeted lockfile remediation. Node and protobuf pins are intentionally duplicated in the independent regression harness so it can run without production packaging; update corresponding pins together. Production CI rejects a mismatch. Renovate groups the corresponding pin updates; inspect the first generated PRs to verify extraction and grouping.
