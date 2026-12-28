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
    expect(advert).not.toBeNull();
    expect(advert.publicKey).toBe(publicKeyHex);
    expect(advert.type).toBe("repeater");
    expect(advert.name).toBe("TPA-Rptr");
    expect(advert.latitude).toBeCloseTo(27.9506, 6);
    expect(advert.longitude).toBeCloseTo(-82.4572, 6);
    expect(advert.timestamp).toBe(1700000000);
    expect(advert.pathHashes).toEqual(["a1", "b2"]);
    expect(advert.routeType).toBe("FLOOD");
    expect(advert.signatureValid).toBe(true);
});

test('adverts without location have null coordinates', () => {
    const { hex } = buildAdvertPacket({ name: "companion-no-gps", type: 0x01 });
    const advert = MeshCoreUtil.decodeAdvertPacket(hex);
    expect(advert.type).toBe("companion");
    expect(advert.latitude).toBeNull();
    expect(advert.longitude).toBeNull();
    expect(advert.name).toBe("companion-no-gps");
    expect(advert.signatureValid).toBe(true);
});

test('adverts without a name have a null name', () => {
    const { hex } = buildAdvertPacket({ name: null, type: 0x04, location: { lat: 1, lon: 2 } });
    const advert = MeshCoreUtil.decodeAdvertPacket(hex);
    expect(advert.type).toBe("sensor");
    expect(advert.name).toBeNull();
    expect(advert.latitude).toBeCloseTo(1, 6);
});

test('a tampered name fails signature verification', () => {
    const { hex } = buildAdvertPacket({ name: "honest", type: 0x02 });
    // flip the last byte of the name (the name is the final bytes of the packet)
    const buf = Buffer.from(hex, "hex");
    buf[buf.length - 1] ^= 0x01;
    const advert = MeshCoreUtil.decodeAdvertPacket(buf);
    expect(advert).not.toBeNull();
    expect(advert.signatureValid).toBe(false);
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
    expect(advert.latitude).toBeCloseTo(10, 6);
    expect(advert.longitude).toBeCloseTo(20, 6);
    expect(advert.name).toBe("feat");
    expect(advert.signatureValid).toBe(true);
});

test('non-advert packets return null from decodeAdvertPacket', () => {
    // header with payload type 2 (TXT_MSG), route type FLOOD, no path, some payload
    const hex = Buffer.from([(2 << 2) | 1, 0x00, 1, 2, 3]).toString("hex");
    expect(MeshCoreUtil.decodePacket(hex).payloadType).toBe(2);
    expect(MeshCoreUtil.decodeAdvertPacket(hex)).toBeNull();
});

test('transport routes skip the two 2-byte transport codes', () => {
    const { hex } = buildAdvertPacket({ name: "t", type: 0x02, routeType: 0 });
    const buf = Buffer.from(hex, "hex");
    const transport = Buffer.concat([buf.subarray(0, 1), Buffer.from([0x11, 0x22, 0x33, 0x44]), buf.subarray(1)]);
    transport[0] = (transport[0] & ~0x03) | 0; // TRANSPORT_FLOOD
    const advert = MeshCoreUtil.decodeAdvertPacket(transport);
    expect(advert).not.toBeNull();
    expect(advert.name).toBe("t");
    expect(advert.signatureValid).toBe(true);
});

test('malformed or truncated input returns null rather than throwing', () => {
    expect(MeshCoreUtil.decodePacket("")).toBeNull();
    expect(MeshCoreUtil.decodePacket("zz")).toBeNull();
    expect(MeshCoreUtil.decodePacket("abc")).toBeNull();
    expect(MeshCoreUtil.decodeAdvertPacket("0411")).toBeNull();
    expect(MeshCoreUtil.decodeAdvertPacket(null)).toBeNull();
    // flood route claims 5 one-byte path hashes but has none
    expect(MeshCoreUtil.decodePacket("0105")).toBeNull();
});

test('multi-byte path hashes are split by hash size', () => {
    // top two bits 01 -> 2-byte hashes, count 2 -> 4 path bytes
    const hex = "05" + "42" + "0102" + "0304" + "ff";
    const packet = MeshCoreUtil.decodePacket(hex);
    expect(packet.pathHashes).toEqual(["0102", "0304"]);
    expect(packet.payload.toString("hex")).toBe("ff");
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
    expect(advert.type).toBe("room_server");
    expect(advert.latitude).toBeCloseTo(-5.5, 6);
    expect(advert.longitude).toBeCloseTo(120.25, 6);
    expect(advert.name).toBe("two");
    expect(advert.signatureValid).toBe(true);
});

test('reserved 4-byte path hash size is rejected', () => {
    // top two bits 11 -> 4 byte hashes, which the spec marks reserved / invalid
    expect(MeshCoreUtil.decodePacket("05c1" + "01020304" + "ff")).toBeNull();
});

test('paths longer than 64 bytes are rejected', () => {
    // 3-byte hashes x 22 hops = 66 bytes, over MAX_PATH_SIZE
    const pathLen = (2 << 6) | 22;
    const hex = "05" + pathLen.toString(16) + "ab".repeat(66) + "ff";
    expect(MeshCoreUtil.decodePacket(hex)).toBeNull();
});

test('adverts with empty appdata decode as type none', () => {
    const { hex } = buildAdvertPacket({ appdataOverride: Buffer.alloc(0) });
    const advert = MeshCoreUtil.decodeAdvertPacket(hex);
    expect(advert).not.toBeNull();
    expect(advert.type).toBe("none");
    expect(advert.name).toBeNull();
    expect(advert.latitude).toBeNull();
    expect(advert.signatureValid).toBe(true);
});

test('appdata past 32 bytes is ignored, as in firmware', () => {
    // signed over the first 32 bytes only, with junk appended after: firmware truncates and accepts it
    const appdata32 = Buffer.concat([Buffer.from([0x02 | 0x80]), Buffer.from("x".repeat(31), "utf8")]);
    const { hex } = buildAdvertPacket({ appdataOverride: appdata32 });
    const withJunk = hex + "deadbeef";
    const advert = MeshCoreUtil.decodeAdvertPacket(withJunk);
    expect(advert.name).toBe("x".repeat(31));
    expect(advert.signatureValid).toBe(true);
});

test('unknown payload versions are not decoded as adverts', () => {
    const { hex } = buildAdvertPacket({ version: 1 });
    expect(MeshCoreUtil.decodePacket(hex).version).toBe(1);
    expect(MeshCoreUtil.decodeAdvertPacket(hex)).toBeNull();
});

test('a location flag without the 8 location bytes returns null', () => {
    const { hex } = buildAdvertPacket({ appdataOverride: Buffer.from([0x02 | 0x10, 0x01, 0x02]) });
    expect(MeshCoreUtil.decodeAdvertPacket(hex)).toBeNull();
});
