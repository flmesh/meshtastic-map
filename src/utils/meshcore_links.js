// Works out direct radio links between MeshCore nodes from packet paths, following CoreScope's approach
// (https://github.com/Kpa-clawbot/CoreScope, cmd/server/neighbor_graph.go and internal/packetpath).
//
// A flood packet's path lists a short hash (the first bytes of the public key) of each repeater that relayed
// it. Only links with one end known for certain are recorded:
//
//   sender -> path[0]            signed adverts only, the only packets whose sender is proven
//   path[n-1] -> observer        any flood packet, the observer heard the last relay itself (with SNR)
//   sender -> observer           a signed advert heard with no relays at all (zero hop)
//
// Relay to relay pairs inside the path are deliberately not recorded: both ends would rest on a short hash
// matched only against the relays we happen to know about, and an unheard relay sharing a prefix with a
// known one would draw a confident but wrong line.
//
// A hash only names a node when it is at least MIN_HASH_BYTES long and matches exactly one known relay
// (repeaters and room servers, as companions and sensors don't forward), never the packet's own sender or
// observer. Links between two located nodes further apart than MAX_LINK_KM are dropped as impossible.

const ROUTE_TYPE_TRANSPORT_FLOOD = 0;
const ROUTE_TYPE_FLOOD = 1;

// advert node types that can relay packets
const RELAY_NODE_TYPES = new Set([2, 3]); // repeater, room server

// CoreScope's DefaultMinHashBytesForMapping: 1 byte hashes collide far too often to name a node
const MIN_HASH_BYTES = 2;

// CoreScope's DefaultMaxEdgeKm geo sanity limit
const MAX_LINK_KM = 500;

class MeshCoreHashResolver {

    constructor() {
        this.relayPublicKeys = [];
        this.positions = new Map();
    }

    // nodes: [{ public_key, node_type, latitude?, longitude? }], all known nodes (positions are used for
    // the distance check on any link end, relays are picked out of them for hash matching)
    setNodes(nodes) {
        this.relayPublicKeys = nodes
            .filter((node) => RELAY_NODE_TYPES.has(node.node_type))
            .map((node) => node.public_key.toLowerCase());
        this.positions = new Map();
        for(const node of nodes){
            if(node.latitude != null && node.longitude != null){
                this.positions.set(node.public_key.toLowerCase(), { latitude: Number(node.latitude), longitude: Number(node.longitude) });
            }
        }
    }

    // returns { publicKey } for a unique match, or { publicKey: null, reason: "short" | "unknown" | "ambiguous" }
    resolve(hashHex, excludePublicKeys = []) {
        const prefix = hashHex.toLowerCase();
        if(prefix.length / 2 < MIN_HASH_BYTES){
            return { publicKey: null, reason: "short" };
        }
        const excluded = new Set(excludePublicKeys.filter(Boolean).map((key) => key.toLowerCase()));
        let match = null;
        for(const publicKey of this.relayPublicKeys){
            if(excluded.has(publicKey) || !publicKey.startsWith(prefix)){
                continue;
            }
            if(match){
                return { publicKey: null, reason: "ambiguous" };
            }
            match = publicKey;
        }
        return match ? { publicKey: match } : { publicKey: null, reason: "unknown" };
    }

    // great circle distance in km between two known positions, or null if either end has none
    distanceKm(publicKeyA, publicKeyB) {
        const a = this.positions.get(publicKeyA);
        const b = this.positions.get(publicKeyB);
        if(!a || !b){
            return null;
        }
        const toRadians = (degrees) => degrees * Math.PI / 180;
        const dLat = toRadians(b.latitude - a.latitude);
        const dLon = toRadians(b.longitude - a.longitude);
        const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(a.latitude)) * Math.cos(toRadians(b.latitude)) * Math.sin(dLon / 2) ** 2;
        return 6371 * 2 * Math.asin(Math.sqrt(h));
    }

}

/**
 * @param packet decoded packet from MeshCoreUtil.decodePacket
 * @param senderPublicKey full key of the sender when proven (signed adverts only), else null
 * @param observerPublicKey full key of the observer that received the packet, else null
 * @param resolver MeshCoreHashResolver
 * @returns {{ links: {from: string, to: string, observerHop: boolean}[], skipped: {short: number, unknown: number, ambiguous: number, far: number} }}
 */
function getLinksFromPacket(packet, senderPublicKey, observerPublicKey, resolver) {
    const result = { links: [], skipped: { short: 0, unknown: 0, ambiguous: 0, far: 0 } };
    if(!packet){
        return result;
    }

    const sender = senderPublicKey ? senderPublicKey.toLowerCase() : null;
    const observer = observerPublicKey ? observerPublicKey.toLowerCase() : null;
    const path = packet.pathHashes;
    const isFlood = packet.routeType === ROUTE_TYPE_FLOOD || packet.routeType === ROUTE_TYPE_TRANSPORT_FLOOD;

    const addLink = (from, to, observerHop) => {
        if(!from || !to || from === to){
            return;
        }
        const distanceKm = resolver.distanceKm(from, to);
        if(distanceKm != null && distanceKm > MAX_LINK_KM){
            result.skipped.far++;
            return;
        }
        result.links.push({ from, to, observerHop });
    };

    // each hop is looked up (and counted as skipped) at most once, even when it is both the first and last hop
    const resolvedHops = new Map();
    const resolveHop = (index) => {
        if(!resolvedHops.has(index)){
            const resolved = resolver.resolve(path[index], [sender, observer]);
            if(!resolved.publicKey){
                result.skipped[resolved.reason]++;
            }
            resolvedHops.set(index, resolved.publicKey);
        }
        return resolvedHops.get(index);
    };

    // zero hop: a signed advert heard straight from its sender. A direct-routed packet's path is the route still
    // to travel rather than the relays it came through, so an empty one only counts when the sender is proven
    if(path.length === 0){
        if(sender && observer){
            addLink(sender, observer, true);
        }
        return result;
    }

    // with relays, only flood paths record who actually relayed it
    if(!isFlood){
        return result;
    }

    if(sender){
        addLink(sender, resolveHop(0), false);
    }
    if(observer){
        addLink(resolveHop(path.length - 1), observer, true);
    }

    return result;
}

module.exports = {
    MeshCoreHashResolver,
    getLinksFromPacket,
    RELAY_NODE_TYPES,
    MIN_HASH_BYTES,
    MAX_LINK_KM,
};
