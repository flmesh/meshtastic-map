#!/usr/bin/env bash
set -euo pipefail
network=regression-ci
db=regression-db
broker=regression-broker
tmp=$(mktemp -d)
cleanup() {
    for name in "$broker" "$db"; do
        podman logs "$name" || true
        podman rm -f "$name" >/dev/null 2>&1 || true
    done
    podman network rm "$network" >/dev/null 2>&1 || true
    rm -rf "$tmp"
}
trap cleanup EXIT
podman network create "$network"
podman run -d --name "$db" --network "$network" \
    -e MARIADB_ROOT_PASSWORD=ci-root-password -e MARIADB_DATABASE=map \
    -e MARIADB_USER=map -e MARIADB_PASSWORD=ci-password docker.io/library/mariadb:11.4
printf 'listener 1883\nallow_anonymous true\nlistener 9001\nprotocol websockets\nallow_anonymous true\n' > "$tmp/mosquitto.conf"
chmod 755 "$tmp"
chmod 644 "$tmp/mosquitto.conf"
podman run -d --name "$broker" --network "$network" \
    -v "$tmp/mosquitto.conf:/mosquitto/config/mosquitto.conf:ro" docker.io/library/eclipse-mosquitto:2
wait_for() {
    for i in {1..60}; do
        if "$@"; then return 0; fi
        sleep 2
    done
    return 1
}
wait_for podman exec "$db" healthcheck.sh --connect --innodb_initialized
wait_for podman exec "$broker" mosquitto_pub -h 127.0.0.1 -t ci/ready -m ready -q 1
podman run --rm --network "$network" -v "$PWD:/app:rw" -w /app \
    -e REGRESSION_TEST=1 -e DATABASE_URL=mysql://map:ci-password@regression-db:3306/map \
    docker.io/library/node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 \
    sh -ec 'apk add --no-cache openssl; PRISMA_SKIP_POSTINSTALL_GENERATE=true npm ci --no-audit --no-fund; ./node_modules/.bin/prisma generate; npm test -- --runInBand; ./node_modules/.bin/prisma migrate deploy; node tests/application-regression.js'
