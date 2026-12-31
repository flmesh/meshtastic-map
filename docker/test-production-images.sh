#!/usr/bin/env bash
set -euo pipefail
protobufs=$(realpath -- "${1:?usage: test-production-images.sh PROTOBUFS_DIRECTORY}")
for schema in LICENSE nanopb.proto meshtastic/mqtt.proto; do
    test -r "$protobufs/$schema" || { echo "Missing readable schema input: $schema" >&2; exit 1; }
done
app=localhost/meshtastic-application:ci
migration=localhost/meshtastic-migration:ci
network=map-ci
db=map-ci-db
broker=map-ci-broker
map=map-ci-web
collector=map-ci-mqtt
url='mysql://map:ci-password@map-ci-db:3306/map'
tmp=$(mktemp -d)
cleanup() {
    for name in "$collector" "$map" "$broker" "$db"; do
        echo "=== $name state and logs ==="
        podman inspect --format '{{json .State}}' "$name" 2>/dev/null || true
        podman logs "$name" || true
        podman rm -f "$name" >/dev/null 2>&1 || true
    done
    podman network rm "$network" >/dev/null 2>&1 || true
    rm -rf "$tmp"
}
trap cleanup EXIT
wait_for() {
    for i in {1..60}; do
        for name in "$db" "$broker" "$map" "$collector"; do
            if podman container exists "$name" && [ "$(podman inspect --format '{{.State.Running}}' "$name")" != true ]; then
                echo "Container exited: $name" >&2
                podman inspect --format '{{json .State}}' "$name"
                podman logs "$name" || true
                return 1
            fi
        done
        if "$@"; then return 0; fi
        sleep 2
    done
    echo "Timed out: $1" >&2
    return 1
}
podman run --rm -e DATABASE_URL="$url" "$app" sh -ec '
    test "$(id -u)" -ne 0
    test ! -e node_modules/.bin/prisma
    test ! -d node_modules/prisma
    test ! -d node_modules/jest
    test ! -d node_modules/@prisma/engines
    test ! -d node_modules/@prisma/studio-core
    test ! -d node_modules/mysql2
    test ! -d prisma/migrations
    test ! -e prisma.config.js
    test ! -e src/external/protobufs
    test ! -e /app/protobufs
    test -d node_modules/@prisma/adapter-mariadb
    test -d node_modules/@prisma/debug
    test -d node_modules/.prisma/client
    test -z "$(command -v npm)"
    test -z "$(command -v npx)"
    node -e "require(\"./src/utils/prisma_client\").createPrismaClient().\$disconnect().catch(error => { console.error(error); process.exitCode = 1; })"
'
podman run --rm "$migration" sh -ec '
    test "$(id -u)" -ne 0
    test ! -d src
    test ! -d node_modules/jest
    test ! -d node_modules/@prisma/client
    test ! -d node_modules/@prisma/adapter-mariadb
    test ! -d node_modules/.prisma
    test -d node_modules/@prisma/engines
    test -d prisma/migrations
    test -f prisma.config.js
    test -z "$(command -v npm)"
    test -z "$(command -v npx)"
    ./node_modules/.bin/prisma --version
'
podman run --rm "$app" src/admin.js --help
podman run --rm "$app" src/index.js --help
podman run --rm "$app" src/mqtt.js --help
podman run --rm "$app" src/meshcore-mqtt.js --help
podman network create "$network"
podman run -d --name "$db" --network "$network" \
    -e MARIADB_ROOT_PASSWORD=ci-root-password -e MARIADB_DATABASE=map \
    -e MARIADB_USER=map -e MARIADB_PASSWORD=ci-password \
    docker.io/library/mariadb:11.4
wait_for podman exec "$db" healthcheck.sh --connect --innodb_initialized
for pass in 1 2; do
    podman run --rm --network "$network" -e DATABASE_URL="$url" "$migration"
done
podman run --rm --network "$network" -e DATABASE_URL="$url" "$migration" /app/node_modules/.bin/prisma migrate status
podman run --rm --network "$network" \
    -e DATABASE_URL="$url" "$migration" \
    /app/node_modules/.bin/prisma migrate diff \
    --from-config-datasource \
    --to-schema prisma/schema.prisma \
    --exit-code
printf 'listener 1883\nallow_anonymous true\n' > "$tmp/mosquitto.conf"
chmod 755 "$tmp"
chmod 644 "$tmp/mosquitto.conf"
podman run -d --name "$broker" --network "$network" \
    -v "$tmp/mosquitto.conf:/mosquitto/config/mosquitto.conf:ro" docker.io/library/eclipse-mosquitto:2
wait_for podman exec "$broker" mosquitto_pub -h 127.0.0.1 -t ci/ready -m ready -q 1
echo "=== Start Map ==="
podman run -d --name "$map" --network "$network" -e DATABASE_URL="$url" "$app" src/index.js
echo "=== Start MQTT collector ==="
podman run -d --name "$collector" --network "$network" -e DATABASE_URL="$url" \
    -e MQTT_BROKER_URL="mqtt://$broker:1883" -e MQTT_CLIENT_ID=ci-collector \
    -e MQTT_TOPIC=ci/test -e MQTT_USERNAME=ci -e MQTT_PASSWORD=ci-password \
    -v "$protobufs:/app/protobufs:ro" "$app" src/mqtt.js \
    --protobufs-path /app/protobufs --collect-service-envelopes
podman inspect --format '{{range .Mounts}}{{if eq .Destination "/app/protobufs"}}{{.RW}}{{end}}{{end}}' "$collector" | grep -Fx false
podman exec "$collector" node -e '
    const fs = require("node:fs");
    const assert = require("node:assert/strict");
    const base = "/app/protobufs";
    for (const schema of ["LICENSE", "nanopb.proto", "meshtastic/mqtt.proto"]) {
        fs.accessSync(base + "/" + schema, fs.constants.R_OK);
    }
    // Permission checks may reject access before the read-only mount does.
    function requireWriteDenied(file, flags, message) {
        let fd;
        try {
            fd = fs.openSync(file, flags);
        } catch (error) {
            assert.ok(["EROFS", "EACCES"].includes(error.code), message + ": " + error);
            return;
        }
        try {
            fs.closeSync(fd);
        } finally {
            if (flags === "wx") fs.unlinkSync(file);
        }
        assert.fail(message);
    }
    requireWriteDenied(base + "/meshtastic/mqtt.proto", "r+", "Schema must reject write access");
    // Exclusive creation avoids overwriting any existing fixture.
    const probe = base + "/.ci-write-probe-" + require("node:crypto").randomUUID();
    requireWriteDenied(probe, "wx", "Directory must reject entry creation");
    console.log("Read-only protobuf mount verified");
'
podman exec "$map" sh -ec 'test ! -e /app/protobufs; test ! -e /app/src/external/protobufs'
wait_for podman exec "$map" node -e 'fetch("http://127.0.0.1:8080/api/v1/nodes").then(async r=>{if(!r.ok || !Array.isArray((await r.json()).nodes))process.exit(1)}).catch(()=>process.exit(1))'
# Repeat until subscription is active and the synthetic envelope is persisted.
ingest() {
    podman exec "$collector" node -e '
        const p=require("protobufjs"), path=require("path");
        const root=new p.Root();
        const base="/app/protobufs",pkg=path.dirname(require.resolve("protobufjs")),fs=require("fs");root.resolvePath=(_,target)=>{const first=path.join(base,target),second=path.join(pkg,target);return fs.existsSync(first)?first:fs.existsSync(second)?second:first;};
        root.loadSync("meshtastic/mqtt.proto");
        const type=root.lookupType("ServiceEnvelope");
        const payload=type.encode(type.create({channelId:"ci",gatewayId:"!00000001",packet:{from:1,to:4294967295,id:1}})).finish();
        const c=require("mqtt").connect("mqtt://map-ci-broker:1883",{reconnectPeriod:0});
        const timer=setTimeout(()=>process.exit(1),5000);
        c.on("error",()=>process.exit(1));
        c.on("connect",()=>c.publish("ci/test",payload,{qos:1},e=>c.end(false,()=>{clearTimeout(timer);process.exit(e?1:0)})));
    ' &&
    podman exec "$map" node -e '
        const p=require("./src/utils/prisma_client").createPrismaClient();
        (async()=>{try{if(await p.serviceEnvelope.count({where:{mqtt_topic:"ci/test"}})<1)process.exitCode=1;}finally{await p.$disconnect();}})().catch(()=>process.exit(1));
    '
}
wait_for ingest
for name in "$collector" "$map"; do
    podman stop --time 10 "$name"
    test "$(podman inspect --format '{{.State.ExitCode}}' "$name")" = 0
done
echo "Production images passed migration, map, MQTT ingestion and graceful stop tests."
