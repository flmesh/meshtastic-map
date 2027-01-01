<h2 align="center">Florida Mesh Map</h2>

<p align="center">
<a href="https://discord.gg/floridamesh"><img src="https://img.shields.io/badge/Discord-Florida%20Mesh%20Discord-%237289DA?style=flat&logo=discord" alt="discord"/></a>
<a href="https://areyoumeshingwith.us"><img src="https://img.shields.io/badge/Website-areyoumeshingwith.us-%230A66C2?style=flat&logo=googlechrome&logoColor=white" alt="website"/></a>
</p>

<!--
<a href="https://twitter.com/liamcottle"><img src="https://img.shields.io/badge/Twitter-@liamcottle-%231DA1F2?style=flat&logo=twitter" alt="twitter"/></a>
<br/>
<a href="https://ko-fi.com/liamcottle"><img src="https://img.shields.io/badge/Donate%20a%20Coffee-liamcottle-yellow?style=flat&logo=buy-me-a-coffee" alt="donate on ko-fi"/></a>
<a href="./donate.md"><img src="https://img.shields.io/badge/Donate%20Bitcoin-bc1qy22smke8n4c54evdxmp7lpy9p0e6m9tavtlg2q-%23FF9900?style=flat&logo=bitcoin" alt="donate bitcoin"/></a>
-->

A map of all Meshtastic and MeshCore nodes heard via MQTT in Florida.

Liam's version of the map is available at [Meshtastic Map](https://meshtastic.liamcottle.net) and the [GitHub Repo](https://github.com/liamcottle/meshtastic-map).

<img src="./screenshot.webp" alt="Florida Mesh Map">

## How does it work?

- An [mqtt client](./src/mqtt.js) is persistently connected to `mqtt.areyoumeshingwith.us` and subscribed to the `msh/US/FL/#` topic.
- All messages received are attempted to be decoded as [ServiceEnvelope](https://buf.build/meshtastic/protobufs/docs/main:meshtastic#meshtastic.ServiceEnvelope) packets.
- If a packet is encrypted, it attempts to decrypt it with the default `AQ==` key.
- If a packet can't be decoded as a `ServiceEnvelope`, it is ignored.
- `NODEINFO_APP` packets add a node to the database.
- `POSITION_APP` packets update the position of a node in the database.
- `NEIGHBORINFO_APP` packets log neighbours heard by a node to the database.
- `TELEMETRY_APP` packets update a node's device metrics (battery, voltage, channel utilisation, airtime and uptime), and record environment metrics (temperature, humidity, pressure, IAQ, gas resistance and lightning strikes) and power metrics for the node's charts.
- `TRACEROUTE_APP` packets log all trace routes performed by a node to the database.
- `NEIGHBORINFO_APP` and `TRACEROUTE_APP` packets also record directional SNR "edges" between node pairs, which power the recent-readings history shown in connection popups.
- `MAP_REPORT_APP` packets are stored in the database, but are not widely adopted, so are not used yet.
- A separate [MeshCore collector](./src/meshcore-mqtt.js) subscribes to MeshCore observer topics (`meshcore/{IATA}/{OBSERVER_PUBLIC_KEY}/packets` and `/status`) on the broker given with `--mqtt-broker-url` or `MQTT_BROKER_URL`.
  - Observers publish each packet they hear as hex inside a JSON envelope, along with the SNR and RSSI they heard it at.
  - `ADVERT` packets whose Ed25519 signature verifies add or update a MeshCore node. Older, replayed adverts are ignored.
  - Any message published under an observer's own public key marks that observer as connected to MQTT.
  - Direct radio links are worked out from flood packet paths: a signed advert's sender to its first relay, and the last relay to the observer that heard it (with the observer's SNR). Relay hashes must be at least 2 bytes and match exactly one known repeater or room server, and links between nodes more than 500km apart are dropped. Relay to relay pairs inside a path are not recorded, as both ends would rest on short hashes that can collide.
- The database is a MySQL server, and a nodejs express server is running an API to serve data to the map interface.

## Features

- [x] Connects to `mqtt.areyoumeshingwith.us` to collect nodes and metrics.
- [x] Shows nodes on the map if they have reported a valid position.
- [x] Search bar to find Meshtastic nodes by ID, Hex ID, Short Name and Long Name, and MeshCore nodes by name or public key.
- [x] Hover over nodes on the map to see basic information and a preview image.
- [x] Click nodes on the map to show a sidebar with more info such as telemetry graphs and traceroutes.
- [x] Ability to share a direct link to a node (`?node_id=` for Meshtastic, `?meshcore=<public key>` for MeshCore). The map will auto navigate to it.
- [x] Device list. To see which hardware models are most popular (this is Meshtastic only since MeshCore doesn't share the hardware type).
- [x] Mobile optimised layout.
- [x] Settings available to hide nodes from the map if they haven't been updated in a while.
- [x] Real-Time message UI to view `TEXT_MESSAGE_APP` packets as they come in.
- [x] View position history of a node between a selectable time range.
- [x] "Neighbors" map layer, under Meshtastic Nodes. Shows connection lines between nodes that heard the other node.
  - This information is taken from the `NEIGHBORINFO_APP`.
  - Some neighbour lines are clearly wrong.
  - Meshtastic firmware older than [v2.3.2](https://github.com/meshtastic/firmware/releases/tag/v2.3.2.63df972) reports MQTT nodes as Neighbors.
  - This was fixed in [meshtastic/firmware/#3457](https://github.com/meshtastic/firmware/pull/3457), but adoption will likely be slow...
  - A node's neighbour claims are ignored once it hasn't sent a fresh `NEIGHBORINFO_APP` in 7 days, to cut down on stale/misleading lines.
  - Connection lines (and their traceroute counterparts) are colour-coded by SNR: green at 0dB or above, yellow/poor down to -7.5dB, red below that. Click a line to see the last few SNR readings recorded for that link.
- [x] "Infrastructure Sites" node layer. Filters the map down to router-family nodes (`ROUTER`, `ROUTER_LATE`, `REPEATER`, `ROUTER_CLIENT`) to help spot the backbone of the mesh.
  - A dedicated "Infra Connections" overlay draws neighbour lines only where both ends are infrastructure sites, separately from the general "Neighbors" layer.
- [x] MeshCore nodes, drawn as squares in the same colours as Meshtastic markers: green when the node is itself an MQTT observer and has published recently, blue otherwise, and red within 3 days of being purged (after 20 days without an advert).
  - Click a MeshCore node for a details panel with its role, public key, node clock, expiry, position and the observer that last heard it.
- [x] "Neighbors" map layer, under MeshCore Nodes. Shows direct links between MeshCore nodes heard in the last 5 days, in at least 3 packets.
  - Lines are dashed deep blue, drawn stronger the more packets have shown the link, fading with a 7 day half-life.
  - Click a line for who heard whom, the SNR where the observer measured it, packet counts in each direction, how many observers reported it, and a terrain profile.
- [x] Layer control grouped by protocol: Meshtastic Nodes with its Neighbors, Infra Connections and Waypoints, and MeshCore Nodes with its Neighbors. The legend lists only the node layers that are shown.
- [x] Weather radar overlays. Toggle a global precipitation composite ([RainViewer](https://www.rainviewer.com/)) or a higher-resolution US-only radar ([NEXRAD](https://mesonet.agron.iastate.edu/docs/nexrad_mosaic/) via the Iowa Environmental Mesonet) on the map.
- [x] Light, dark or system theme, switched from the header button. Dark mode also restyles map popups, tooltips and the layer control.

## TODO

- use vuejs build process to make managing code easier
- don't use cdn hosted javascript deps so we can run fully offline
- offline map tiles?
- Regionscope Boundaries for MeshCore
- Meshtastic freq modes visual split

## Install

Clone the project repo.

```
git clone https://github.com/flmesh/meshtastic-map
cd meshtastic-map
```

Install locked Node.js dependencies and explicitly generate the Prisma v7 client.

```sh
npm ci --ignore-scripts
./node_modules/.bin/prisma generate
```

Create a `.env` environment file.

```
touch .env
```

Add a MySQL/MariaDB database connection string to the `.env` file. Prisma CLI
configuration is in `prisma.config.js`; the application uses the Prisma v7
MariaDB driver adapter.

```
DATABASE_URL="mysql://root@localhost:3306/meshtastic-map?connection_limit=100"
```

> Note: Some queries are MySQL specific. Other db providers have not been tested.
> The application accepts a `mysql://` URL with host, port, credentials,
> database and optional positive integer `connection_limit`. Other URL query
> parameters, including TLS options, are not forwarded to the adapter; do not
> rely on them for application connection security.

Apply the existing migrations before starting either application service.
The Prisma CLI loads `.env` from the repository root if present.

```sh
./node_modules/.bin/prisma migrate deploy
```

The application reads `DATABASE_URL` from its process environment. For local
execution, use Node's `--env-file=.env` option as shown below, or supply the
variable through your service or container environment.

Run the MQTT listener, to save packets to database.

```
node --env-file=.env src/mqtt.js
```

Optionally, run the MeshCore collector to save MeshCore nodes and links from a MeshCore observer feed (see [MeshCore Collector](#meshcore-collector)).

```
node --env-file=.env src/meshcore-mqtt.js --mqtt-broker-url mqtts://mqtt.example.com:8883
```

Run the Express Server, to serve the `/api` and Map UI.

```
node --env-file=.env src/index.js
# Server running at http://127.0.0.1:8080
```

> Note: You can also use a custom port with `--port 8123`

The Map service optionally accepts `CARTO_BASEMAP_API_KEY` in its process
environment. Export it or supply it through the container environment. If unset
or empty, CARTO Voyager and Dark Matter use their unauthenticated HTTPS tile
URLs. The key is intentionally visible to browsers; use a CARTO key restricted
to your map website(s). No key is needed by the MQTT collector or migrations.

All three long-running services handle SIGTERM and SIGINT. The web server stops
accepting requests and drains active requests; the Meshtastic and MeshCore
collectors stop their timers and MQTT connections and drain accepted database
work. All disconnect Prisma before exiting. Cleanup has an eight-second
deadline; failures or timeouts exit unsuccessfully. Allow the container runtime
sufficient stop time.

## Upgrading

Run the following commands from inside the `meshtastic-map` repo.

```
# Update the repository without creating a merge commit.
git pull --ff-only

# Install locked dependencies and regenerate the client.
npm ci --ignore-scripts
./node_modules/.bin/prisma generate

# Apply existing migrations.
./node_modules/.bin/prisma migrate deploy
```

You will now need to restart the `index.js` and `mqtt.js` scripts, and
`meshcore-mqtt.js` if you run it. For Florida Mesh production deployments, use
the separate application and migration images as described in
[downstream production packaging](docker/PRODUCTION.md).

## MQTT Collector

> Please note, due to the Meshtastic protobuf schema files being locked under a GPLv3 license, these are not provided in this MIT licensed project.
You will need to obtain these files yourself to be able to use the MQTT Collector.

By default, the [MQTT Collector](./src/mqtt.js) connects to the public Meshtastic MQTT server.
Alternatively, you may provide the relevant options shown in the help section below to connect to your own MQTT server along with your own decryption keys.

```
node src/mqtt.js --help
```

```
Meshtastic MQTT Collector

  Collects and processes service envelopes from a Meshtastic MQTT server.

Options

  -h, --help                                    Display this usage guide.
  --protobufs-path string                       Path to Protobufs (e.g: ../../protobufs)
  --mqtt-broker-url string                      MQTT Broker URL (e.g: mqtt://mqtt.meshtastic.org)
  --mqtt-username string                        MQTT Username (e.g: meshdev)
  --mqtt-password string                        MQTT Password (e.g: large4cats)
  --mqtt-client-id string                       MQTT Client ID (e.g: map.example.com)
  --mqtt-topic <topic> ...                      MQTT Topic to subscribe to (e.g: msh/#)
  --collect-service-envelopes                   This option will save all received service envelopes to the database.
  --collect-positions                           This option will save all received positions to the database.
  --collect-text-messages                       This option will save all received text messages to the database.
  --ignore-direct-messages                      This option will prevent saving direct messages to the database.
  --collect-waypoints                           This option will save all received waypoints to the database.
  --collect-neighbour-info                      This option will save all received neighbour infos to the database.
  --collect-map-reports                         This option will save all received map reports to the database.
  --decryption-keys <base64DecryptionKey> ...   Decryption keys encoded in base64 to use when decrypting service envelopes.
  --drop-packets-not-ok-to-mqtt                 This option will drop all packets that have 'OK to MQTT' set to false.
  --purge-interval-seconds number               How long to wait between each automatic database purge.
  --purge-nodes-unheard-for-seconds number      Nodes that haven't been heard from in this many seconds will be purged from the database.

```

This lists the common options. Run `--help` for the full list, including per-table purge ages (such as `--purge-positions-after-seconds` and `--purge-text-messages-after-seconds`) and portnum filters.

To connect to your own MQTT server, you could do something like the following;

```
node --env-file=.env src/mqtt.js --mqtt-broker-url mqtt://mqtt.example.com --mqtt-username username --mqtt-password password --decryption-keys 1PG7OiApB1nwvP+rz05pAQ==
```

The collector also accepts `MQTT_BROKER_URL`, `MQTT_USERNAME`, `MQTT_PASSWORD`,
`MQTT_CLIENT_ID` and `MQTT_TOPIC` in its process environment. Explicit CLI
options override environment values, which override the existing defaults.
`MQTT_TOPIC` specifies one literal topic; use the CLI for multiple topics.
Supply credentials through the environment to avoid exposing them in process
arguments. Environment values remain accessible to privileged inspection.
Export these variables or configure them in your container environment; the
collector does not independently load a dotenv file.

## MeshCore Collector

The [MeshCore Collector](./src/meshcore-mqtt.js) reads MeshCore observer feeds, where observer nodes publish the packets they hear to an MQTT broker. There is no default MeshCore broker, so `--mqtt-broker-url` (or `MQTT_BROKER_URL`) is required.

```
node src/meshcore-mqtt.js --help
```

```
MeshCore MQTT Collector

  Collects MeshCore nodes and direct links from MQTT observer feeds.

Options

  -h, --help                                          Display this usage guide.
  --mqtt-broker-url string                            MQTT Broker URL (e.g: wss://mqtt.example.com:443/mqtt)
  --mqtt-username string                              MQTT Username, if the broker needs one
  --mqtt-password string                              MQTT Password, if the broker needs one
  --mqtt-client-id string                             MQTT Client ID (e.g: map.example.com)
  --mqtt-topic <topic> ...                            MQTT Topic to subscribe to (default: meshcore/+/+/packets and meshcore/+/+/status)
  --purge-interval-seconds number                     How long to wait between each automatic database purge.
  --purge-meshcore-nodes-unheard-for-seconds number   MeshCore nodes without a valid advert in this many seconds are purged (default: 1728000, 20 days). 0 disables it.

Environment

  MQTT_BROKER_URL, MQTT_USERNAME, MQTT_PASSWORD, MQTT_CLIENT_ID and MQTT_TOPIC
  are used when the matching option is not given.
```

For example, to connect to a broker that needs a login;

```
node --env-file=.env src/meshcore-mqtt.js --mqtt-broker-url mqtts://mqtt.example.com:8883 --mqtt-username username --mqtt-password password --mqtt-client-id map.example.com
```

Like the Meshtastic collector, it also accepts `MQTT_BROKER_URL`, `MQTT_USERNAME`, `MQTT_PASSWORD`, `MQTT_CLIENT_ID` and `MQTT_TOPIC` in its process environment, with CLI options taking precedence. Empty values count as unset. In [docker/docker-compose.yml](./docker/docker-compose.yml) the collector is the opt-in `meshcore-mqtt` service: set `COMPOSE_PROFILES=meshcore` and the `MESHCORE_MQTT_*` stack variables, which default to the Meshtastic `MQTT_*` values.

Links not heard for 5 days are purged on the same schedule as nodes. Give each collector instance its own `--mqtt-client-id` if more than one connects with the same login, as brokers disconnect a client when another connects with the same id.

## MQTT Connection Status

Marker colours show whether a node is itself uplinking to MQTT, as a Meshtastic gateway or a MeshCore observer.

- `Green`: The node uplinked to MQTT within the "Nodes Disconnected Age" setting (30 minutes by default).
- `Blue`: Every other node. Most nodes never connect to MQTT themselves and are only heard over radio through another node's gateway, so they are always blue. A gateway or observer turns blue once it hasn't uplinked within the setting.
- `Red`: For Meshtastic, a node not heard at all within the "Nodes Offline Age" setting (off by default). For MeshCore, a node with no advert for 17 days, which is removed from the map at 20 days.

For Meshtastic, each packet received from the broker records the time on the gateway node that uplinked it. For MeshCore, any message an observer publishes under its own public key records the same time on that observer's node.

Because this comes from packets actually arriving, it also works for nodes using the `MQTT Client Proxy` feature, where the node's phone connects to MQTT on its behalf.

## Docker Compose

A [docker-compose.yml](./docker-compose.yml) is available. You can run the following command to launch everything;

```
docker compose up
```

This will:

- Start a MariaDB database server.
- Run the database migrations.
- Start the MQTT collector.
- Start the Map UI.
- Expose the map on port 8080.

This root compose file runs the Meshtastic collector only. The Florida Mesh deployment uses [docker/docker-compose.yml](./docker/docker-compose.yml), which adds an opt-in MeshCore collector (`COMPOSE_PROFILES=meshcore`, see [MeshCore Collector](#meshcore-collector)). For local builds of the production images, see [Local development Compose](docker/PRODUCTION.md#local-development-compose).

## Testing

To execute unit tests, run the following;

```
npm run test
```

## Contributing

If you have a feature request, or find a bug, please [open an issue](https://github.com/flmesh/meshtastic-map/issues) here on GitHub.

## License

MIT

## Legal

This project is not affiliated with or endorsed by the Meshtastic project.

The Meshtastic logo is the trademark of Meshtastic LLC.

This project is not affiliated with or endorsed by the MeshCore project.

MeshCore and the MeshCore logo are trademarks of their respective owners.

## References

- https://meshtastic.org/docs/software/integrations/mqtt/
- https://buf.build/meshtastic/protobufs/docs/main:meshtastic
- https://github.com/liamcottle/meshtastic-map
