function resolveMqttConfig(options, env = process.env) {
    return {
        mqttBrokerUrl: options["mqtt-broker-url"] ?? env.MQTT_BROKER_URL ?? "mqtt://mqtt.meshtastic.org",
        mqttUsername: options["mqtt-username"] ?? env.MQTT_USERNAME ?? "meshdev",
        mqttPassword: options["mqtt-password"] ?? env.MQTT_PASSWORD ?? "large4cats",
        mqttClientId: options["mqtt-client-id"] ?? env.MQTT_CLIENT_ID ?? null,
        mqttTopics: options["mqtt-topic"] ?? (env.MQTT_TOPIC !== undefined ? [env.MQTT_TOPIC] : ["msh/#"]),
    };
}

module.exports = { resolveMqttConfig };
