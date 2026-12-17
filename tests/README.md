# Application regression tests

Run in native CI on AMD64 and ARM64 independently of production packaging. The harness uses the tested Node 26 image, existing npm lockfile and pinned external Meshtastic schema revision. MariaDB and Mosquitto are disposable test fixtures; no production data or credentials are used.

Coverage: native Node.js unit tests, independent golden MapReport wire bytes, CLI help and invalid options, real MQTT publication via WebSockets to a broker and TCP collector, map report, node info, position, three telemetry variants, neighbors, waypoint, broadcast text, direct-message filtering and OK-to-MQTT filtering, database persistence, populated API responses, node filters and missing nodes, static assets, gzip compression, and FLMesh branding. This is a baseline, not exhaustive coverage. TLS/authentication, reconnect, retention/purging, encrypted payloads, browser execution, and populated traceroute coverage remain follow-up work.

Run only in a disposable checkout on a dedicated test runner with Podman, using sudo bash tests/run-regression.sh after checking out the pinned protobufs. The harness refuses non-test database URLs. The shell creates fixed-name isolated test containers and a network; do not run it on a production host. It installs dependencies into the checkout.
