const DEFAULT_MESHCORE_TOPICS = ["meshcore/+/+/packets", "meshcore/+/+/status"];

// Empty values count as unset, so Compose can pass optional settings through unconditionally.
function envValue(env, name) {
    const value = env[name];
    return value === undefined || value === "" ? undefined : value;
}

function resolveMeshCoreMqttConfig(options, env = process.env) {
    const topic = envValue(env, "MQTT_TOPIC");
    return {
        mqttBrokerUrl: options["mqtt-broker-url"] ?? envValue(env, "MQTT_BROKER_URL") ?? null,
        mqttUsername: options["mqtt-username"] ?? envValue(env, "MQTT_USERNAME"),
        mqttPassword: options["mqtt-password"] ?? envValue(env, "MQTT_PASSWORD"),
        mqttClientId: options["mqtt-client-id"] ?? envValue(env, "MQTT_CLIENT_ID"),
        mqttTopics: options["mqtt-topic"] ?? (topic !== undefined ? [topic] : DEFAULT_MESHCORE_TOPICS),
    };
}

module.exports = { resolveMeshCoreMqttConfig, DEFAULT_MESHCORE_TOPICS };
