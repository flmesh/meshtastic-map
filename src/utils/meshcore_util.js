// Decoding helpers for MeshCore packets, as published raw (hex) on MQTT observer topics.
// Pure functions only: no I/O, no database, no broker.
//
// Layout follows MeshCore's own docs (https://docs.meshcore.io/packet_format/ and
// https://docs.meshcore.io/payloads/) and firmware source (src/Packet.cpp, src/Mesh.cpp,
// src/helpers/AdvertDataHelpers.cpp in meshcore-dev/MeshCore). Written from the spec, no code copied.

const crypto = require("crypto");

const ROUTE_TYPES = {
    0: "TRANSPORT_FLOOD",
    1: "FLOOD",
    2: "DIRECT",
    3: "TRANSPORT_DIRECT",
};

const PAYLOAD_TYPE_ADVERT = 0x04;

// only payload version 1 (header bits 6-7 = 0) is defined, later versions may change the layout
const PAYLOAD_VERSION_1 = 0x00;

// firmware limits (MAX_PATH_SIZE and MAX_ADVERT_DATA_SIZE in MeshCore.h)
const MAX_PATH_SIZE = 64;
const MAX_ADVERT_DATA_SIZE = 32;

// low nibble of the appdata flags byte is a node type value, not a set of bit flags
const ADVERT_TYPES = {
    0: "none",
    1: "companion",
    2: "repeater",
    3: "room_server",
    4: "sensor",
};

// advert appdata flag bits
const ADVERT_FLAG_TYPE_MASK = 0x0f;
const ADVERT_FLAG_LOCATION = 0x10;
const ADVERT_FLAG_FEATURE1 = 0x20;
const ADVERT_FLAG_FEATURE2 = 0x40;
const ADVERT_FLAG_NAME = 0x80;

const PUBLIC_KEY_LENGTH = 32;
const TIMESTAMP_LENGTH = 4;
const SIGNATURE_LENGTH = 64;

// DER prefix for a raw 32-byte Ed25519 public key (SubjectPublicKeyInfo)
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

function hexToBuffer(hex) {
    if (typeof hex !== "string" || hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
        return null;
    }
    return Buffer.from(hex, "hex");
}

// Splits a raw MeshCore packet into its header fields, path hashes and payload.
// Returns null if the packet is too short to be well formed.
function decodePacket(input) {
    const buf = Buffer.isBuffer(input) ? input : hexToBuffer(input);
    if (!buf || buf.length < 2) return null;

    const header = buf[0];
    const routeType = header & 0x03;
    const payloadType = (header >> 2) & 0x0f;
    const version = (header >> 6) & 0x03;

    let offset = 1;

    // transport routes carry two 2-byte transport codes before the path
    if (routeType === 0 || routeType === 3) {
        if (buf.length < offset + 4) return null;
        offset += 4;
    }

    if (buf.length < offset + 1) return null;
    const pathLen = buf[offset];
    offset += 1;

    // top two bits give bytes per hash minus one, lower six bits give the hash count.
    // 0b11 (4 byte hashes) is reserved and invalid, and the path is capped at 64 bytes
    const hashSize = (pathLen >> 6) + 1;
    const hashCount = pathLen & 0x3f;
    const pathBytes = hashSize * hashCount;
    if (hashSize > 3 || pathBytes > MAX_PATH_SIZE) return null;
    if (buf.length < offset + pathBytes) return null;

    const pathHashes = [];
    for (let i = 0; i < hashCount; i++) {
        const start = offset + i * hashSize;
        pathHashes.push(buf.subarray(start, start + hashSize).toString("hex"));
    }
    offset += pathBytes;

    return {
        version,
        routeType,
        routeTypeName: ROUTE_TYPES[routeType],
        payloadType,
        pathHashes,
        payload: buf.subarray(offset),
    };
}

// Verifies an advert's Ed25519 signature. The signed message is
// publicKey || timestamp (4 bytes little endian) || appdata.
function verifyAdvertSignature(publicKey, timestampBytes, signature, appdata) {
    try {
        const keyObject = crypto.createPublicKey({
            key: Buffer.concat([ED25519_SPKI_PREFIX, publicKey]),
            format: "der",
            type: "spki",
        });
        const message = Buffer.concat([publicKey, timestampBytes, appdata]);
        return crypto.verify(null, message, keyObject, signature);
    } catch (err) {
        return false;
    }
}

// Decodes an ADVERT payload (the payload returned by decodePacket for payloadType 0x04).
// Returns null if the payload is not a well formed advert.
function decodeAdvertPayload(payload) {
    if (!Buffer.isBuffer(payload)) return null;

    const fixedLength = PUBLIC_KEY_LENGTH + TIMESTAMP_LENGTH + SIGNATURE_LENGTH;
    if (payload.length < fixedLength) return null;

    const publicKey = payload.subarray(0, PUBLIC_KEY_LENGTH);
    const timestampBytes = payload.subarray(PUBLIC_KEY_LENGTH, PUBLIC_KEY_LENGTH + TIMESTAMP_LENGTH);
    const signature = payload.subarray(PUBLIC_KEY_LENGTH + TIMESTAMP_LENGTH, fixedLength);

    // firmware truncates appdata to 32 bytes before verifying and parsing it, so do the same here,
    // otherwise an advert real nodes accept could fail verification here (or the reverse)
    const appdata = payload.subarray(fixedLength, fixedLength + MAX_ADVERT_DATA_SIZE);

    // appdata may be empty, which leaves the type as "none" with no location or name
    const flags = appdata.length > 0 ? appdata[0] : 0;
    const typeCode = flags & ADVERT_FLAG_TYPE_MASK;
    let offset = 1;

    // optional fields, in wire order: lat + lon (int32 LE, degrees x 1e6), feature 1, feature 2
    // (uint16 LE each, reserved), then the name as the rest of appdata (UTF-8, no terminator)
    let latitudeE6 = null;
    let longitudeE6 = null;
    if (flags & ADVERT_FLAG_LOCATION) {
        if (appdata.length < offset + 8) return null;
        latitudeE6 = appdata.readInt32LE(offset);
        longitudeE6 = appdata.readInt32LE(offset + 4);
        offset += 8;
    }
    if (flags & ADVERT_FLAG_FEATURE1) offset += 2;
    if (flags & ADVERT_FLAG_FEATURE2) offset += 2;
    if (appdata.length > 0 && offset > appdata.length) return null;

    let name = null;
    if ((flags & ADVERT_FLAG_NAME) && appdata.length > offset) {
        name = appdata.subarray(offset).toString("utf8").replace(/\0+$/, "");
        if (name.length === 0) name = null;
    }

    return {
        publicKey: publicKey.toString("hex"),
        timestamp: timestampBytes.readUInt32LE(0),
        typeCode,
        type: ADVERT_TYPES[typeCode] || "unknown",
        latitude: latitudeE6 === null ? null : latitudeE6 / 1e6,
        longitude: longitudeE6 === null ? null : longitudeE6 / 1e6,
        name,
        signatureValid: verifyAdvertSignature(publicKey, timestampBytes, signature, appdata),
    };
}

// Convenience: decode a raw hex (or Buffer) MeshCore packet and, if it is an advert,
// return the decoded advert together with the packet header fields.
// Returns null for anything that is not a well formed advert packet.
function decodeAdvertPacket(input) {
    const packet = decodePacket(input);
    if (!packet || packet.payloadType !== PAYLOAD_TYPE_ADVERT) return null;
    if (packet.version !== PAYLOAD_VERSION_1) return null;

    const advert = decodeAdvertPayload(packet.payload);
    if (!advert) return null;

    return {
        routeType: packet.routeTypeName,
        pathHashes: packet.pathHashes,
        ...advert,
    };
}

module.exports = {
    ROUTE_TYPES,
    ADVERT_TYPES,
    PAYLOAD_TYPE_ADVERT,
    PAYLOAD_VERSION_1,
    MAX_PATH_SIZE,
    MAX_ADVERT_DATA_SIZE,
    hexToBuffer,
    decodePacket,
    decodeAdvertPayload,
    decodeAdvertPacket,
    verifyAdvertSignature,
};
