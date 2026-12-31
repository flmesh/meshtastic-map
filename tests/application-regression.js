"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const http = require("node:http");
const mqtt = require("mqtt");
const protobuf = require("protobufjs");
const { createPrismaClient } = require("../src/utils/prisma_client");

// Refuse to run against any non-test database or broker.
assert.equal(process.env.DATABASE_URL, "mysql://map:ci-password@regression-db:3306/map");
assert.equal(process.env.REGRESSION_TEST, "1");
const prisma = createPrismaClient();
const children = [];
const origin = "http://127.0.0.1:18080";
const topic = "ci/regression";
const nodeId = 123456;
const gateway = "!0001e240";
const broadcast = 4294967295;
const latitude = 280000000;
const longitude = -810000000;
const root = new protobuf.Root();
const schemas = path.resolve(__dirname, "../src/external/protobufs");
const library = path.dirname(require.resolve("protobufjs"));
root.resolvePath = (_, target) => {
    const first = path.join(schemas, target);
    return fs.existsSync(first) ? first : path.join(library, target);
};
root.loadSync("meshtastic/mqtt.proto");
const type = name => root.lookupType(name);
function encode(name, value) {
    const schema = type(name);
    assert.equal(schema.verify(value), null, name);
    return schema.encode(schema.create(value)).finish();
}
function start(file, args) {
    const child = spawn(process.execPath, [file, ...args], { stdio: "inherit" });
    const exited = new Promise(resolve => {
        child.once("error", error => resolve({ error }));
        child.once("close", (code, signal) => resolve({ code, signal }));
    });
    children.push({ child, file, exited });
    return child;
}
async function eventually(label, fn) {
    const deadline = Date.now() + 45000;
    let last;
    while (Date.now() < deadline) {
        for (const { child, file } of children) {
            assert.equal(child.exitCode, null, file + " exited");
            assert.equal(child.signalCode, null, file + " terminated by signal");
        }
        try { return await fn(); } catch (error) { last = error; }
        await delay(250);
    }
    throw new Error(label, { cause: last });
}
async function json(route, status = 200) {
    const response = await fetch(origin + route, { signal: AbortSignal.timeout(5000) });
    assert.equal(response.status, status, route);
    return response.json();
}
async function connect(url) {
    const client = mqtt.connect(url, { reconnectPeriod: 0, connectTimeout: 5000 });
    try { await once(client, "connect"); return client; }
    catch (error) { client.end(true); throw error; }
}
function packet(id, portnum, payload, to = broadcast, bitfield = 1) {
    return encode("ServiceEnvelope", { channelId: "ci", gatewayId: gateway,
        packet: { from: nodeId, to, id, channel: 0, decoded: { portnum, payload, bitfield } } });
}
async function publish(client, bytes) {
    await client.publishAsync(topic, bytes, { qos: 1 });
}
async function checkRow(label, query, verify) {
    return eventually(label, async () => {
        const row = await query();
        assert.ok(row, label);
        verify(row);
        return row;
    });
}
async function main() {
    // Golden wire fixture: field 1 = "test", field 3 = role 2.
    const golden = Buffer.from("0a04746573741802", "hex");
    const decoded = type("MapReport").decode(golden);
    assert.equal(decoded.longName, "test");
    assert.equal(decoded.role, 2);
    assert.deepEqual(Buffer.from(encode("MapReport", { longName: "test", role: 2 })), golden);
    for (const [file, option] of [["src/index.js", "--port"], ["src/mqtt.js", "--protobufs-path"]]) {
        const help = spawnSync(process.execPath, [file, "--help"], { encoding: "utf8", timeout: 10000 });
        assert.equal(help.status, 0, help.stderr);
        assert.ok(help.stdout.includes(option));
        const invalid = spawnSync(process.execPath, [file, "--invalid-ci-option"], { encoding: "utf8", timeout: 10000 });
        assert.notEqual(invalid.status, 0);
    }
    start("src/index.js", ["--port", "18080"]);
    start("src/mqtt.js", ["--mqtt-broker-url", "mqtt://regression-broker:1883",
        "--mqtt-client-id", "regression-collector", "--mqtt-topic", topic,
        "--collect-service-envelopes", "--collect-positions", "--collect-text-messages",
        "--ignore-direct-messages", "--collect-waypoints", "--collect-neighbour-info",
        "--collect-map-reports", "--drop-packets-not-ok-to-mqtt"]);
    await eventually("Map ready", async () => assert.deepEqual((await json("/api/v1/nodes")).nodes, []));
    const client = await connect("ws://regression-broker:9001");
    try {
        const report = packet(1, 73, encode("MapReport", { longName: "Regression Node", shortName: "RG",
            hwModel: 43, role: 2, firmwareVersion: "ci", region: 1, modemPreset: 0,
            hasDefaultChannel: true, latitudeI: latitude, longitudeI: longitude, altitude: 10, positionPrecision: 32 }));
        await eventually("collector subscription", async () => {
            await publish(client, report);
            const row = await prisma.node.findUnique({ where: { node_id: nodeId } });
            assert.equal(row?.long_name, "Regression Node");
        });
        await checkRow("map report history", () => prisma.mapReport.findFirst({ where: { node_id: nodeId } }),
            row => assert.equal(row.latitude, latitude));
        const envelope = await prisma.serviceEnvelope.findFirst({ where: { from: nodeId } });
        assert.deepEqual(Buffer.from(envelope.protobuf), Buffer.from(report));
        const cases = [
            [2, 4, "User", { longName: "Regression Updated", shortName: "RU", hwModel: 43, role: 2 },
                () => prisma.node.findUnique({ where: { node_id: nodeId } }), r => assert.equal(r.long_name, "Regression Updated")],
            [3, 3, "Position", { latitudeI: latitude + 100, longitudeI: longitude, altitude: 15, precisionBits: 32 },
                () => prisma.position.findFirst({ where: { packet_id: 3 } }), r => assert.equal(r.latitude, latitude + 100)],
            [4, 67, "Telemetry", { deviceMetrics: { batteryLevel: 75, voltage: 4, channelUtilization: 10, airUtilTx: 2, uptimeSeconds: 60 } },
                () => prisma.deviceMetric.findFirst({ where: { node_id: nodeId } }), r => assert.equal(r.battery_level, 75)],
            [5, 67, "Telemetry", { environmentMetrics: { temperature: 25, relativeHumidity: 50, barometricPressure: 1000, gasResistance: 10, voltage: 4, current: 1, iaq: 20, windDirection: 90, windSpeed: 2, windGust: 3, windLull: 1 } },
                () => prisma.environmentMetric.findFirst({ where: { packet_id: 5 } }), r => assert.equal(Number(r.temperature), 25)],
            [6, 67, "Telemetry", { powerMetrics: { ch1Voltage: 4, ch1Current: 2, ch2Voltage: 3, ch2Current: 1, ch3Voltage: 2, ch3Current: 1 } },
                () => prisma.powerMetric.findFirst({ where: { packet_id: 6 } }), r => assert.equal(Number(r.ch1_voltage), 4)],
            [7, 71, "NeighborInfo", { nodeId, nodeBroadcastIntervalSecs: 60, neighbors: [{ nodeId: 654321, snr: 5 }] },
                () => prisma.neighbourInfo.findFirst({ where: { node_id: nodeId } }), r => assert.deepEqual(r.neighbours, [{ node_id: 654321, snr: 5 }])],
            [8, 8, "Waypoint", { id: 42, latitudeI: latitude, longitudeI: longitude, expire: Math.floor(Date.now()/1000)+3600, name: "CI waypoint" },
                () => prisma.waypoint.findFirst({ where: { packet_id: 8 } }), r => assert.equal(r.name, "CI waypoint")]
        ];
        for (const [id, port, name, value, query, verify] of cases) {
            await publish(client, packet(id, port, encode(name, value)));
            await checkRow(name, query, verify);
        }
        await publish(client, packet(9, 1, Buffer.from("broadcast fixture")));
        await checkRow("broadcast text", () => prisma.textMessage.findFirst({ where: { packet_id: 9 } }), r => assert.equal(r.text, "broadcast fixture"));
        await publish(client, packet(10, 1, Buffer.from("direct fixture"), 654321));
        await publish(client, packet(11, 1, Buffer.from("blocked fixture"), broadcast, 0));
        await publish(client, packet(12, 1, Buffer.from("barrier fixture")));
        await checkRow("barrier text", () => prisma.textMessage.findFirst({ where: { packet_id: 12 } }), r => assert.equal(r.text, "barrier fixture"));
        assert.equal(await prisma.textMessage.count({ where: { packet_id: { in: [10, 11] } } }), 0);
        assert.equal(await prisma.serviceEnvelope.count({ where: { from: nodeId, to: 654321 } }), 1);
        assert.equal(await prisma.serviceEnvelope.count({ where: { from: nodeId, protobuf: Buffer.from(packet(11, 1, Buffer.from("blocked fixture"), broadcast, 0)) } }), 0);
        const node = (await json("/api/v1/nodes/" + nodeId)).node;
        assert.equal(node.node_id, String(nodeId));
        assert.equal(node.hardware_model_name, "HELTEC_V3");
        assert.equal(node.role_name, "ROUTER");
        assert.equal(node.region_name, "US");
        assert.equal(node.modem_preset_name, "LONG_FAST");
        assert.equal((await json("/api/v1/nodes?role=2&hardware_model=43")).nodes.length, 1);
        assert.equal((await json("/api/v1/nodes?hardware_model=999")).nodes.length, 0);
        await json("/api/v1/nodes/999999", 404);
        for (const [route, key] of [["device-metrics", "device_metrics"], ["environment-metrics", "environment_metrics"], ["power-metrics", "power_metrics"], ["mqtt-metrics", "mqtt_metrics"], ["position-history", "position_history"]]) {
            assert.ok((await json("/api/v1/nodes/" + nodeId + "/" + route))[key].length > 0, route);
        }
        assert.equal((await json("/api/v1/nodes/" + nodeId + "/neighbours")).nodes_that_we_heard[0].node_id, 654321);
        assert.ok(Array.isArray((await json("/api/v1/nodes/" + nodeId + "/traceroutes")).traceroutes));
        assert.equal((await json("/api/v1/stats/hardware-models")).hardware_model_stats[0].hardware_model_name, "HELTEC_V3");
        assert.ok((await json("/api/v1/text-messages")).text_messages.some(r => r.text === "broadcast fixture"));
        assert.equal((await json("/api/v1/waypoints")).waypoints[0].name, "CI waypoint");
        const html = await fetch(origin + "/");
        assert.equal(html.status, 200);
        const htmlBody = await html.text();
        assert.match(htmlBody, /<title>Florida Mesh Map<\/title>/);

        const favicon = htmlBody.match(/<link\b[^>]*\brel=["']icon["'][^>]*>/i);
        assert.ok(favicon, "Missing favicon declaration");
        const faviconHref = favicon[0].match(/\bhref=["']([^"']+)["']/i);
        assert.ok(faviconHref, "Missing favicon href");

        const faviconResponse = await fetch(new URL(faviconHref[1], origin));
        assert.equal(faviconResponse.status, 200, faviconHref[1]);
        assert.match(faviconResponse.headers.get("content-type") || "", /^image\//i);

        for (const route of ["/api", "/api/v1/text-messages/embed", "/assets/js/vue@3.4.26/dist/vue.global.js"]) {
            assert.equal((await fetch(origin + route)).status, 200, route);
            const response = await fetch(origin + route, { signal: AbortSignal.timeout(5000) });
            await response.arrayBuffer();
            assert.equal(response.status, 200, route);
        }
        await new Promise((resolve, reject) => {
            const request = http.get(origin + "/", { headers: { "Accept-Encoding": "gzip" } }, response => {
                try { assert.equal(response.statusCode, 200); assert.equal(response.headers["content-encoding"], "gzip"); }
                catch (error) { response.resume(); reject(error); return; }
                response.resume(); response.on("end", resolve); response.on("error", reject);
            });
            request.setTimeout(5000, () => request.destroy(new Error("HTTP timeout")));
            request.on("error", reject);
        });
    } finally { await client.endAsync(true); }
}
async function stop({ child, file, exited }) {
    const alreadyExited = child.exitCode !== null || child.signalCode !== null;
    if (!alreadyExited) child.kill("SIGTERM");
    const controller = new AbortController();
    try {
        const result = await Promise.race([
            exited,
            delay(10000, null, { signal: controller.signal }).then(() => {
                child.kill("SIGKILL");
                throw new Error(file + " exceeded shutdown deadline");
            })
        ]);
        assert.ifError(result.error);
        assert.ok(!alreadyExited, file + " exited before shutdown");
        assert.equal(result.signal, null, file + " terminated by signal");
        assert.equal(result.code, 0, file + " shutdown exit code");
        console.log(file + " stopped successfully");
    } finally {
        controller.abort();
    }
}
async function run() {
    const failures = [];
    try {
        await main();
    } catch (error) {
        failures.push(error);
    }
    const results = await Promise.allSettled(children.map(stop));
    for (const result of results) {
        if (result.status === "rejected") failures.push(result.reason);
    }
    try {
        await prisma.$disconnect();
    } catch (error) {
        failures.push(error);
    }
    if (failures.length === 1) throw failures[0];
    if (failures.length) throw new AggregateError(failures, "Application regression or cleanup failed");
    console.log("Application regression checks passed");
}
run().catch(error => { console.error(error); process.exitCode = 1; });
