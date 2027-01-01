// MeshCore MQTT collector.
// Subscribes to MeshCore observer topics (meshcore/{IATA}/{OBSERVER_PUBKEY}/packets), decodes the
// raw packets, keeps the meshcore_nodes table up to date from signed ADVERT packets, and records direct
// radio links between nodes (meshcore_links) from the relay hashes in packet paths.
// Runs as its own process alongside the Meshtastic collector (mqtt.js).

const mqtt = require("mqtt");
const commandLineArgs = require("command-line-args");
const commandLineUsage = require("command-line-usage");
const MeshCoreUtil = require("./utils/meshcore_util");
const { MeshCoreHashResolver, getLinksFromPacket, MAX_LINK_KM } = require("./utils/meshcore_links");

const { createPrismaClient } = require("./utils/prisma_client");

const optionsList = [
    {
        name: 'help',
        alias: 'h',
        type: Boolean,
        description: 'Display this usage guide.'
    },
    {
        name: "mqtt-broker-url",
        type: String,
        description: "MQTT Broker URL (e.g: wss://mqtt.example.com:443/mqtt)",
    },
    {
        name: "mqtt-username",
        type: String,
        description: "MQTT Username, if the broker needs one",
    },
    {
        name: "mqtt-password",
        type: String,
        description: "MQTT Password, if the broker needs one",
    },
    {
        name: "mqtt-client-id",
        type: String,
        description: "MQTT Client ID (e.g: map.example.com)",
    },
    {
        name: "mqtt-topic",
        type: String,
        multiple: true,
        typeLabel: '<topic> ...',
        description: "MQTT Topic to subscribe to (default: meshcore/+/+/packets and meshcore/+/+/status)",
    },
    {
        name: "purge-interval-seconds",
        type: Number,
        description: "How long to wait between each automatic database purge.",
    },
    {
        name: "purge-meshcore-nodes-unheard-for-seconds",
        type: Number,
        description: "MeshCore nodes without a valid advert in this many seconds are purged (default: 1728000, 20 days). 0 disables it.",
    },
];

const options = commandLineArgs(optionsList);

if(options.help){
    const usage = commandLineUsage([
        {
            header: 'MeshCore MQTT Collector',
            content: 'Collects MeshCore nodes and direct links from MQTT observer feeds.',
        },
        {
            header: 'Options',
            optionList: optionsList,
        },
        {
            header: 'Environment',
            content: 'MQTT_BROKER_URL, MQTT_USERNAME, MQTT_PASSWORD, MQTT_CLIENT_ID and MQTT_TOPIC are used when the matching option is not given.',
        },
    ]);
    console.log(usage);
    return;
}
const prisma = createPrismaClient();

const { mqttBrokerUrl, mqttUsername, mqttPassword, mqttClientId, mqttTopics } =
    require("./utils/meshcore_mqtt_config").resolveMeshCoreMqttConfig(options);
const purgeIntervalSeconds = options["purge-interval-seconds"] ?? 10;
const purgeMeshCoreNodesUnheardForSeconds = options["purge-meshcore-nodes-unheard-for-seconds"] ?? 1728000;

if(!mqttBrokerUrl){
    console.error("ERROR: --mqtt-broker-url or MQTT_BROKER_URL is required (there is no default MeshCore broker).");
    process.exit(1);
}

const client = mqtt.connect(mqttBrokerUrl, {
    username: mqttUsername,
    password: mqttPassword,
    clientId: mqttClientId,
});

const { installShutdown, createWorkTracker } = require("./utils/shutdown");
const work = createWorkTracker();
const timers = [];

if(purgeIntervalSeconds){
    timers.push(setInterval(() => work.run(async () => {
        await purgeUnheardMeshCoreNodes();
    }).catch(error => console.error(error)), purgeIntervalSeconds * 1000));
}

/**
 * Purges all MeshCore nodes that haven't sent a valid advert within the configured timeframe.
 */
async function purgeUnheardMeshCoreNodes() {

    if(!purgeMeshCoreNodesUnheardForSeconds){
        return;
    }

    const cutoff = new Date(Date.now() - purgeMeshCoreNodesUnheardForSeconds * 1000);

    try {
        await prisma.meshCoreNode.deleteMany({
            where: {
                last_advert_at: {
                    lt: cutoff,
                },
            },
        });
    } catch(e) {
        // a failed purge is retried on the next interval
    }

    // links age out much sooner than nodes
    const linkCutoff = new Date(Date.now() - MESHCORE_LINK_MAX_AGE_SECONDS * 1000);
    try {
        await prisma.meshCoreLink.deleteMany({
            where: {
                last_heard_at: {
                    lt: linkCutoff,
                },
            },
        });
        await prisma.meshCoreLinkObserver.deleteMany({
            where: {
                last_heard_at: {
                    lt: linkCutoff,
                },
            },
        });
    } catch(e) {
        // a failed purge is retried on the next interval
    }

}

// a link not heard for this long is purged; the links api only returns links within the same window
const MESHCORE_LINK_MAX_AGE_SECONDS = 5 * 24 * 60 * 60;

// relay hash -> node lookup and node positions (for the distance check), rebuilt from the database every minute
const hashResolver = new MeshCoreHashResolver();
const HASH_RESOLVER_REFRESH_MILLIS = 60 * 1000;

async function refreshHashResolver() {
    try {
        const nodes = await prisma.meshCoreNode.findMany({
            select: {
                public_key: true,
                node_type: true,
                latitude: true,
                longitude: true,
            },
        });
        hashResolver.setNodes(nodes);
    } catch(e) {
        console.error(`Failed to refresh relay hash lookup: ${e.message}`);
    }
}

work.run(refreshHashResolver);
timers.push(setInterval(() => work.run(refreshHashResolver), HASH_RESOLVER_REFRESH_MILLIS));

// every observer that hears a packet (and every relay of it an observer hears) publishes a copy with the same
// packet hash, so remember which links each packet already counted for a while to count each packet once
const LINK_DEDUPE_MILLIS = 10 * 60 * 1000;
const countedPacketLinks = new Map();

function shouldCountPacketLink(packetHash, from, to) {
    if(!packetHash){
        return true;
    }
    const now = Date.now();
    const dedupeKey = `${packetHash}:${from}:${to}`;
    const countedAt = countedPacketLinks.get(dedupeKey);
    if(countedAt && now - countedAt < LINK_DEDUPE_MILLIS){
        return false;
    }
    countedPacketLinks.set(dedupeKey, now);
    return true;
}

timers.push(setInterval(() => {
    const now = Date.now();
    for(const [dedupeKey, countedAt] of countedPacketLinks){
        if(now - countedAt >= LINK_DEDUPE_MILLIS){
            countedPacketLinks.delete(dedupeKey);
        }
    }
}, LINK_DEDUPE_MILLIS));

// counters for a periodic log line, so it's visible how much of each path could be resolved
const linkStats = { packets: 0, links: 0, short: 0, unknown: 0, ambiguous: 0, far: 0 };
timers.push(setInterval(() => {
    console.log(`Links in the last 10 minutes: ${linkStats.packets} packets, ${linkStats.links} links recorded; skipped `
        + `${linkStats.short} too short, ${linkStats.unknown} unknown and ${linkStats.ambiguous} ambiguous relay hashes, `
        + `${linkStats.far} links over ${MAX_LINK_KM}km`);
    for(const key of Object.keys(linkStats)){
        linkStats[key] = 0;
    }
}, 10 * 60 * 1000));

async function recordLinks(packet, senderPublicKey, observerPublicKey, snr, rssi, packetHash) {
    const { links, skipped } = getLinksFromPacket(packet, senderPublicKey, observerPublicKey, hashResolver);
    linkStats.packets++;
    for(const reason of Object.keys(skipped)){
        linkStats[reason] += skipped[reason];
    }

    for(const link of links){

        // only the observer measured its own hop, so only that link gets a signal reading
        const linkSnr = link.observerHop ? snr : null;
        const linkRssi = link.observerHop ? rssi : null;

        // the observer's own hop is always fresh signal data; relay hops repeat for every copy of the packet
        const countPacket = shouldCountPacketLink(packetHash, link.from, link.to);
        if(!countPacket && !link.observerHop){
            continue;
        }

        // a single atomic upsert, so observers relaying copies of the same packet at once can't race each other
        await prisma.$executeRaw`
            INSERT INTO meshcore_links (from_public_key, to_public_key, packet_count, last_snr, last_rssi, last_heard_at, created_at, updated_at)
            VALUES (${link.from}, ${link.to}, 1, ${linkSnr}, ${linkRssi}, NOW(3), NOW(3), NOW(3))
            ON DUPLICATE KEY UPDATE
                packet_count = packet_count + ${countPacket ? 1 : 0},
                last_snr = COALESCE(VALUES(last_snr), last_snr),
                last_rssi = COALESCE(VALUES(last_rssi), last_rssi),
                last_heard_at = NOW(3),
                updated_at = NOW(3)`;

        // record which observers report this link, the api's confidence is based on how many distinct ones do
        if(observerPublicKey){
            await prisma.$executeRaw`
                INSERT INTO meshcore_link_observers (from_public_key, to_public_key, observer_public_key, last_heard_at)
                VALUES (${link.from}, ${link.to}, ${observerPublicKey}, NOW(3))
                ON DUPLICATE KEY UPDATE last_heard_at = NOW(3)`;
        }

        linkStats.links++;
    }
}

// observer topics look like meshcore/{IATA}/{OBSERVER_PUBKEY}/packets
function parseTopic(topic) {
    const parts = topic.split("/");
    if(parts.length < 4){
        return { iata: null, observerPublicKey: null };
    }
    const iata = parts[1] || null;
    const observerPublicKey = /^[0-9a-fA-F]{64}$/.test(parts[2]) ? parts[2].toLowerCase() : null;
    return {
        iata: iata ? iata.slice(0, 16) : null,
        observerPublicKey: observerPublicKey,
    };
}

function toFiniteNumberOrNull(value) {
    if(value === null || value === undefined || value === ""){
        return null;
    }
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}

// observers publish a JSON envelope with the packet as hex in "raw" (plus SNR, RSSI and a packet hash that
// stays the same across copies of the packet, all as strings), but accept a bare hex payload too
function parsePacketMessage(message) {
    const text = message.toString().trim();
    if(text.startsWith("{")){
        try {
            const envelope = JSON.parse(text);
            if(typeof envelope.raw !== "string"){
                return null;
            }
            const rssi = toFiniteNumberOrNull(envelope.RSSI);
            return {
                rawHex: envelope.raw,
                direction: typeof envelope.direction === "string" ? envelope.direction : null,
                snr: toFiniteNumberOrNull(envelope.SNR),
                rssi: rssi === null ? null : Math.round(rssi),
                packetHash: typeof envelope.hash === "string" ? envelope.hash.slice(0, 64) : null,
            };
        } catch(e) {
            return null;
        }
    }
    return /^[0-9a-fA-F]+$/.test(text) ? { rawHex: text, direction: null, snr: null, rssi: null, packetHash: null } : null;
}

// observers publish on topics under their own public key, so any message there means that node is
// connected to mqtt right now. Throttled so a busy observer costs one write a minute, not one per packet
const OBSERVER_SEEN_THROTTLE_MILLIS = 60 * 1000;
const observerLastMarkedAt = new Map();

async function markObserverConnected(observerPublicKey) {
    const now = Date.now();
    const lastMarkedAt = observerLastMarkedAt.get(observerPublicKey);
    if(lastMarkedAt && now - lastMarkedAt < OBSERVER_SEEN_THROTTLE_MILLIS){
        return;
    }
    observerLastMarkedAt.set(observerPublicKey, now);

    // nothing to update until the observer's own advert has been heard and its node row exists
    await prisma.meshCoreNode.updateMany({
        where: {
            public_key: observerPublicKey,
        },
        data: {
            mqtt_connection_state_updated_at: new Date(now),
        },
    });
}

async function handleAdvert(advert, iata, observerPublicKey, isRetry = false) {

    // never store adverts whose signature doesn't verify
    if(!advert.signatureValid){
        return;
    }

    // treat 0,0 as no location, as companions without a fix can send it
    const hasLocation = advert.latitude != null
        && advert.longitude != null
        && !(advert.latitude === 0 && advert.longitude === 0);

    const existing = await prisma.meshCoreNode.findUnique({
        where: {
            public_key: advert.publicKey,
        },
    });

    // the same advert arrives once per observer that heard it, and old adverts can be replayed:
    // only newer advert timestamps update the node, as MeshCore firmware itself does
    if(existing && existing.advert_timestamp != null && BigInt(advert.timestamp) <= existing.advert_timestamp){
        return;
    }

    const data = {
        name: advert.name,
        node_type: advert.typeCode,
        advert_timestamp: BigInt(advert.timestamp),
        last_advert_at: new Date(),
        observer_iata: iata,
        observer_public_key: observerPublicKey,
    };

    // keep the last known position if this advert doesn't carry one
    if(hasLocation){
        data.latitude = advert.latitude;
        data.longitude = advert.longitude;
    }

    try {
        await prisma.meshCoreNode.upsert({
            where: {
                public_key: advert.publicKey,
            },
            create: {
                public_key: advert.publicKey,
                ...data,
            },
            update: data,
        });
    } catch(e) {
        // prisma's upsert on mysql is a find then a create, so copies of a new node's advert relayed by
        // several observers at once can race to create it. The loser runs again once, now finding the
        // row, so the advert timestamp check above decides whether it still needs to update anything
        if(e.code === "P2002" && !isRetry){
            return await handleAdvert(advert, iata, observerPublicKey, true);
        }
        throw e;
    }

}

client.on("connect", () => {
    console.log("Connected to MQTT broker");
    for(const mqttTopic of mqttTopics){
        client.subscribe(mqttTopic, (err) => {
            if(err){
                console.error(`Failed to subscribe to ${mqttTopic}: ${err.message}`);
            }
        });
    }
});

client.on("error", (err) => {
    console.error(`MQTT error: ${err.message}`);
});

client.on("message", (topic, message) => work.run(async () => {
    try {

        const { iata, observerPublicKey } = parseTopic(topic);
        if(observerPublicKey){
            await markObserverConnected(observerPublicKey);
        }

        // status messages carry no packet, they only mark the observer as connected
        if(!topic.endsWith("/packets")){
            return;
        }

        const packetMessage = parsePacketMessage(message);
        if(!packetMessage){
            return;
        }

        // adverts update the node itself, and only a signed one can vouch for who sent the packet
        const advert = MeshCoreUtil.decodeAdvertPacket(packetMessage.rawHex);
        if(advert){
            await handleAdvert(advert, iata, observerPublicKey);
        }
        const senderPublicKey = advert && advert.signatureValid ? advert.publicKey : null;

        // every packet type's path shows which relays carried it, except the observer's own transmissions
        // ("tx"), which it never received over the air
        const packet = MeshCoreUtil.decodePacket(MeshCoreUtil.hexToBuffer(packetMessage.rawHex));
        if(packet && packetMessage.direction !== "tx"){
            await recordLinks(packet, senderPublicKey, observerPublicKey, packetMessage.snr, packetMessage.rssi, packetMessage.packetHash);
        }

    } catch(e) {
        console.error(`Failed to process message on ${topic}: ${e.message}`);
    }
}));

installShutdown(async () => {
    timers.forEach(clearInterval);
    const drained = work.drain();
    await Promise.all([client.endAsync(), drained]);
    await prisma.$disconnect();
});
