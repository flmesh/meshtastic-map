const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const MeshCoreUtil = require("./meshcore_util");

// builds a signed advert payload + packet, so the tests exercise real Ed25519 verification
// featureBytes go after the location and before the name, per MeshCore's payload spec
function buildAdvertPacket({ name = "test-node", type = 0x02, location = null, timestamp = 1700000000, routeType = 1, version = 0, pathHashes = [], flags = null, featureBytes = Buffer.alloc(0), appdataOverride = null } = {}) {
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
    const rawPublicKey = publicKey.export({ format: "der", type: "spki" }).subarray(-32);

    let appFlags = type & 0x0f;
    if (location) appFlags |= 0x10;
    if (name !== null) appFlags |= 0x80;
    if (flags !== null) appFlags = flags;

    const appParts = [Buffer.from([appFlags])];
    if (location) {
        const loc = Buffer.alloc(8);
        loc.writeInt32LE(Math.round(location.lat * 1e6), 0);
        loc.writeInt32LE(Math.round(location.lon * 1e6), 4);
        appParts.push(loc);
    }
    appParts.push(featureBytes);
    if (name !== null) appParts.push(Buffer.from(name, "utf8"));
    const appdata = appdataOverride !== null ? appdataOverride : Buffer.concat(appParts);

    const timestampBytes = Buffer.alloc(4);
    timestampBytes.writeUInt32LE(timestamp, 0);

    const signature = crypto.sign(null, Buffer.concat([rawPublicKey, timestampBytes, appdata]), privateKey);
    const payload = Buffer.concat([rawPublicKey, timestampBytes, signature, appdata]);

    const header = (routeType & 0x03) | (0x04 << 2) | ((version & 0x03) << 6);
    const pathHeader = Buffer.from([pathHashes.length, ...pathHashes.flatMap((h) => [...Buffer.from(h, "hex")])]);
    return {
        hex: Buffer.concat([Buffer.from([header]), pathHeader, payload]).toString("hex"),
        publicKeyHex: rawPublicKey.toString("hex"),
    };
}

test('decodes a valid signed repeater advert with location and name', () => {
    const { hex, publicKeyHex } = buildAdvertPacket({
        name: "TPA-Rptr",
        type: 0x02,
        location: { lat: 27.9506, lon: -82.4572 },
        timestamp: 1700000000,
        pathHashes: ["a1", "b2"],
    });

    const advert = MeshCoreUtil.decodeAdvertPacket(hex);
    assert.notStrictEqual(advert, null);
    assert.strictEqual(advert.publicKey, publicKeyHex);
    assert.strictEqual(advert.type, "repeater");
    assert.strictEqual(advert.name, "TPA-Rptr");
    assert.ok(Math.abs((advert.latitude) - (27.9506)) < 10 ** -6 / 2);
    assert.ok(Math.abs((advert.longitude) - (-82.4572)) < 10 ** -6 / 2);
    assert.strictEqual(advert.timestamp, 1700000000);
    assert.deepStrictEqual(advert.pathHashes, ["a1", "b2"]);
    assert.strictEqual(advert.routeType, "FLOOD");
    assert.strictEqual(advert.signatureValid, true);
});

test('adverts without location have null coordinates', () => {
    const { hex } = buildAdvertPacket({ name: "companion-no-gps", type: 0x01 });
    const advert = MeshCoreUtil.decodeAdvertPacket(hex);
    assert.strictEqual(advert.type, "companion");
    assert.strictEqual(advert.latitude, null);
    assert.strictEqual(advert.longitude, null);
    assert.strictEqual(advert.name, "companion-no-gps");
    assert.strictEqual(advert.signatureValid, true);
});

test('adverts without a name have a null name', () => {
    const { hex } = buildAdvertPacket({ name: null, type: 0x04, location: { lat: 1, lon: 2 } });
    const advert = MeshCoreUtil.decodeAdvertPacket(hex);
    assert.strictEqual(advert.type, "sensor");
    assert.strictEqual(advert.name, null);
    assert.ok(Math.abs((advert.latitude) - (1)) < 10 ** -6 / 2);
});

test('a tampered name fails signature verification', () => {
    const { hex } = buildAdvertPacket({ name: "honest", type: 0x02 });
    // flip the last byte of the name (the name is the final bytes of the packet)
    const buf = Buffer.from(hex, "hex");
    buf[buf.length - 1] ^= 0x01;
    const advert = MeshCoreUtil.decodeAdvertPacket(buf);
    assert.notStrictEqual(advert, null);
    assert.strictEqual(advert.signatureValid, false);
});

test('optional feature bytes after the location are skipped', () => {
    const { hex } = buildAdvertPacket({
        name: "feat",
        type: 0x02,
        location: { lat: 10, lon: 20 },
        flags: 0x02 | 0x10 | 0x20 | 0x80,
        featureBytes: Buffer.from([0xaa, 0xbb]),
    });
    const advert = MeshCoreUtil.decodeAdvertPacket(hex);
    assert.ok(Math.abs((advert.latitude) - (10)) < 10 ** -6 / 2);
    assert.ok(Math.abs((advert.longitude) - (20)) < 10 ** -6 / 2);
    assert.strictEqual(advert.name, "feat");
    assert.strictEqual(advert.signatureValid, true);
});

test('non-advert packets return null from decodeAdvertPacket', () => {
    // header with payload type 2 (TXT_MSG), route type FLOOD, no path, some payload
    const hex = Buffer.from([(2 << 2) | 1, 0x00, 1, 2, 3]).toString("hex");
    assert.strictEqual(MeshCoreUtil.decodePacket(hex).payloadType, 2);
    assert.strictEqual(MeshCoreUtil.decodeAdvertPacket(hex), null);
});

test('transport routes skip the two 2-byte transport codes', () => {
    const { hex } = buildAdvertPacket({ name: "t", type: 0x02, routeType: 0 });
    const buf = Buffer.from(hex, "hex");
    const transport = Buffer.concat([buf.subarray(0, 1), Buffer.from([0x11, 0x22, 0x33, 0x44]), buf.subarray(1)]);
    transport[0] = (transport[0] & ~0x03) | 0; // TRANSPORT_FLOOD
    const advert = MeshCoreUtil.decodeAdvertPacket(transport);
    assert.notStrictEqual(advert, null);
    assert.strictEqual(advert.name, "t");
    assert.strictEqual(advert.signatureValid, true);
});

test('malformed or truncated input returns null rather than throwing', () => {
    assert.strictEqual(MeshCoreUtil.decodePacket(""), null);
    assert.strictEqual(MeshCoreUtil.decodePacket("zz"), null);
    assert.strictEqual(MeshCoreUtil.decodePacket("abc"), null);
    assert.strictEqual(MeshCoreUtil.decodeAdvertPacket("0411"), null);
    assert.strictEqual(MeshCoreUtil.decodeAdvertPacket(null), null);
    // flood route claims 5 one-byte path hashes but has none
    assert.strictEqual(MeshCoreUtil.decodePacket("0105"), null);
});

test('multi-byte path hashes are split by hash size', () => {
    // top two bits 01 -> 2-byte hashes, count 2 -> 4 path bytes
    const hex = "05" + "42" + "0102" + "0304" + "ff";
    const packet = MeshCoreUtil.decodePacket(hex);
    assert.deepStrictEqual(packet.pathHashes, ["0102", "0304"]);
    assert.strictEqual(packet.payload.toString("hex"), "ff");
});

test('both feature fields are skipped when set', () => {
    const { hex } = buildAdvertPacket({
        name: "two",
        type: 0x03,
        location: { lat: -5.5, lon: 120.25 },
        flags: 0x03 | 0x10 | 0x20 | 0x40 | 0x80,
        featureBytes: Buffer.from([0x01, 0x00, 0x02, 0x00]),
    });
    const advert = MeshCoreUtil.decodeAdvertPacket(hex);
    assert.strictEqual(advert.type, "room_server");
    assert.ok(Math.abs((advert.latitude) - (-5.5)) < 10 ** -6 / 2);
    assert.ok(Math.abs((advert.longitude) - (120.25)) < 10 ** -6 / 2);
    assert.strictEqual(advert.name, "two");
    assert.strictEqual(advert.signatureValid, true);
});

test('reserved 4-byte path hash size is rejected', () => {
    // top two bits 11 -> 4 byte hashes, which the spec marks reserved / invalid
    assert.strictEqual(MeshCoreUtil.decodePacket("05c1" + "01020304" + "ff"), null);
});

test('paths longer than 64 bytes are rejected', () => {
    // 3-byte hashes x 22 hops = 66 bytes, over MAX_PATH_SIZE
    const pathLen = (2 << 6) | 22;
    const hex = "05" + pathLen.toString(16) + "ab".repeat(66) + "ff";
    assert.strictEqual(MeshCoreUtil.decodePacket(hex), null);
});

test('adverts with empty appdata decode as type none', () => {
    const { hex } = buildAdvertPacket({ appdataOverride: Buffer.alloc(0) });
    const advert = MeshCoreUtil.decodeAdvertPacket(hex);
    assert.notStrictEqual(advert, null);
    assert.strictEqual(advert.type, "none");
    assert.strictEqual(advert.name, null);
    assert.strictEqual(advert.latitude, null);
    assert.strictEqual(advert.signatureValid, true);
});

test('appdata past 32 bytes is ignored, as in firmware', () => {
    // signed over the first 32 bytes only, with junk appended after: firmware truncates and accepts it
    const appdata32 = Buffer.concat([Buffer.from([0x02 | 0x80]), Buffer.from("x".repeat(31), "utf8")]);
    const { hex } = buildAdvertPacket({ appdataOverride: appdata32 });
    const withJunk = hex + "deadbeef";
    const advert = MeshCoreUtil.decodeAdvertPacket(withJunk);
    assert.strictEqual(advert.name, "x".repeat(31));
    assert.strictEqual(advert.signatureValid, true);
});

test('unknown payload versions are not decoded as adverts', () => {
    const { hex } = buildAdvertPacket({ version: 1 });
    assert.strictEqual(MeshCoreUtil.decodePacket(hex).version, 1);
    assert.strictEqual(MeshCoreUtil.decodeAdvertPacket(hex), null);
});

test('a location flag without the 8 location bytes returns null', () => {
    const { hex } = buildAdvertPacket({ appdataOverride: Buffer.from([0x02 | 0x10, 0x01, 0x02]) });
    assert.strictEqual(MeshCoreUtil.decodeAdvertPacket(hex), null);
});
