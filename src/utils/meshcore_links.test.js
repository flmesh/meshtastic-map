const { MeshCoreHashResolver, getLinksFromPacket } = require("./meshcore_links");

const key = (prefix) => (prefix + "0".repeat(64)).slice(0, 64);

// positions roughly around central florida, ~10-50km apart, plus one far away in texas
const REPEATER_A = key("aa11");
const REPEATER_B = key("bb22");
const REPEATER_B2 = key("bb22cc"); // shares the 2-byte hash "bb22" with REPEATER_B
const ROOM_C = key("cc44");
const COMPANION_D = key("dd55");
const REPEATER_FAR = key("9a9a");
const SENDER = key("ee66");
const OBSERVER = key("ff77");

function resolver() {
    const r = new MeshCoreHashResolver();
    r.setNodes([
        { public_key: REPEATER_A, node_type: 2, latitude: 28.5, longitude: -81.4 },
        { public_key: REPEATER_B, node_type: 2 },
        { public_key: REPEATER_B2, node_type: 2 },
        { public_key: ROOM_C, node_type: 3, latitude: 28.1, longitude: -81.6 },
        { public_key: COMPANION_D, node_type: 1 },
        { public_key: REPEATER_FAR, node_type: 2, latitude: 29.76, longitude: -95.37 },
        { public_key: SENDER, node_type: 1, latitude: 28.6, longitude: -81.3 },
        { public_key: OBSERVER, node_type: 2, latitude: 28.0, longitude: -81.7 },
    ]);
    return r;
}

const flood = (pathHashes) => ({ routeType: 1, pathHashes });
const pairs = (result) => result.links.map((l) => [l.from, l.to, l.observerHop]);

describe("MeshCoreHashResolver", () => {
    test("resolves a unique prefix of at least 2 bytes", () => {
        expect(resolver().resolve("aa11").publicKey).toBe(REPEATER_A);
        expect(resolver().resolve("AA11").publicKey).toBe(REPEATER_A);
    });

    test("never names a node from a 1 byte hash", () => {
        expect(resolver().resolve("aa")).toEqual({ publicKey: null, reason: "short" });
    });

    test("refuses an ambiguous prefix but resolves a longer one", () => {
        expect(resolver().resolve("bb22")).toEqual({ publicKey: null, reason: "ambiguous" });
        expect(resolver().resolve("bb22cc").publicKey).toBe(REPEATER_B2);
    });

    test("ignores companions, which never relay", () => {
        expect(resolver().resolve("dd55")).toEqual({ publicKey: null, reason: "unknown" });
    });

    test("excluded keys (the packet's own sender and observer) can't match", () => {
        expect(resolver().resolve("ff77", [OBSERVER])).toEqual({ publicKey: null, reason: "unknown" });
        expect(resolver().resolve("ff77").publicKey).toBe(OBSERVER);
    });

    test("measures distance only between located nodes", () => {
        expect(resolver().distanceKm(REPEATER_A, ROOM_C)).toBeGreaterThan(40);
        expect(resolver().distanceKm(REPEATER_A, ROOM_C)).toBeLessThan(55);
        expect(resolver().distanceKm(REPEATER_A, REPEATER_B)).toBeNull();
    });
});

describe("getLinksFromPacket", () => {
    test("a relayed signed advert gives only the sender's first hop and the observer's last hop", () => {
        const result = getLinksFromPacket(flood(["aa11", "bb22cc", "cc44"]), SENDER, OBSERVER, resolver());
        expect(pairs(result)).toEqual([
            [SENDER, REPEATER_A, false],
            [ROOM_C, OBSERVER, true],
        ]);
    });

    test("relay to relay pairs inside the path are never recorded", () => {
        const result = getLinksFromPacket(flood(["aa11", "cc44"]), null, null, resolver());
        expect(result.links).toEqual([]);
    });

    test("without a proven sender only the observer's last hop is recorded", () => {
        const result = getLinksFromPacket(flood(["aa11", "cc44"]), null, OBSERVER, resolver());
        expect(pairs(result)).toEqual([[ROOM_C, OBSERVER, true]]);
    });

    test("a one hop path links the relay to both the sender and the observer", () => {
        const result = getLinksFromPacket(flood(["aa11"]), SENDER, OBSERVER, resolver());
        expect(pairs(result)).toEqual([
            [SENDER, REPEATER_A, false],
            [REPEATER_A, OBSERVER, true],
        ]);
    });

    test("unresolvable hops are skipped and counted once each", () => {
        const result = getLinksFromPacket(flood(["aa", "bb22"]), SENDER, OBSERVER, resolver());
        expect(result.links).toEqual([]);
        expect(result.skipped).toEqual({ short: 1, unknown: 0, ambiguous: 1, far: 0 });
    });

    test("links between located nodes more than 500km apart are dropped", () => {
        const result = getLinksFromPacket(flood(["9a9a"]), SENDER, OBSERVER, resolver());
        expect(result.links).toEqual([]);
        expect(result.skipped.far).toBe(2);
    });

    test("a zero hop signed advert links sender to observer, flood or direct", () => {
        expect(pairs(getLinksFromPacket(flood([]), SENDER, OBSERVER, resolver()))).toEqual([[SENDER, OBSERVER, true]]);
        expect(pairs(getLinksFromPacket({ routeType: 2, pathHashes: [] }, SENDER, OBSERVER, resolver()))).toEqual([[SENDER, OBSERVER, true]]);
    });

    test("an empty path without a proven sender says nothing", () => {
        expect(getLinksFromPacket(flood([]), null, OBSERVER, resolver()).links).toEqual([]);
    });

    test("direct routed packets with a remaining path are ignored", () => {
        expect(getLinksFromPacket({ routeType: 2, pathHashes: ["aa11"] }, SENDER, OBSERVER, resolver()).links).toEqual([]);
    });

    test("the observer can't be named as the relay it heard", () => {
        const result = getLinksFromPacket(flood(["ff77"]), SENDER, OBSERVER, resolver());
        expect(result.links).toEqual([]);
        expect(result.skipped.unknown).toBe(1);
    });
});
