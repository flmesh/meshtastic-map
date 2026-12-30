const { resolveMqttConfig } = require("./mqtt_config");

test("preserves existing defaults", () => {
    expect(resolveMqttConfig({}, {})).toEqual({
        mqttBrokerUrl: "mqtt://mqtt.meshtastic.org", mqttUsername: "meshdev",
        mqttPassword: "large4cats", mqttClientId: null, mqttTopics: ["msh/#"],
    });
});

test("reads environment configuration without splitting topics or credentials", () => {
    expect(resolveMqttConfig({}, {
        MQTT_BROKER_URL: "mqtts://example.test", MQTT_USERNAME: "user",
        MQTT_PASSWORD: "a b,$", MQTT_CLIENT_ID: "collector", MQTT_TOPIC: "msh/a,b/#",
    })).toEqual({
        mqttBrokerUrl: "mqtts://example.test", mqttUsername: "user",
        mqttPassword: "a b,$", mqttClientId: "collector", mqttTopics: ["msh/a,b/#"],
    });
});

test("explicit CLI values override environment including multiple topics and empty strings", () => {
    expect(resolveMqttConfig({
        "mqtt-broker-url": "mqtt://cli.test", "mqtt-username": "cli",
        "mqtt-password": "", "mqtt-client-id": "cli-id", "mqtt-topic": ["a/#", "b/#"],
    }, {
        MQTT_BROKER_URL: "mqtts://env.test", MQTT_USERNAME: "env",
        MQTT_PASSWORD: "env", MQTT_CLIENT_ID: "env", MQTT_TOPIC: "env/#",
    })).toEqual({
        mqttBrokerUrl: "mqtt://cli.test", mqttUsername: "cli",
        mqttPassword: "", mqttClientId: "cli-id", mqttTopics: ["a/#", "b/#"],
    });
});
