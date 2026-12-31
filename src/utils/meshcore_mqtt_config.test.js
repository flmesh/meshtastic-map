const { test } = require("node:test");
const assert = require("node:assert/strict");
const { resolveMeshCoreMqttConfig, DEFAULT_MESHCORE_TOPICS } = require("./meshcore_mqtt_config");

test("has no default broker and subscribes to observer packets and status", () => {
    assert.deepStrictEqual(resolveMeshCoreMqttConfig({}, {}), {
        mqttBrokerUrl: null, mqttUsername: undefined, mqttPassword: undefined,
        mqttClientId: undefined, mqttTopics: DEFAULT_MESHCORE_TOPICS,
    });
});

test("reads environment configuration without splitting topics or credentials", () => {
    assert.deepStrictEqual(resolveMeshCoreMqttConfig({}, {
        MQTT_BROKER_URL: "mqtts://example.test:8883", MQTT_USERNAME: "user",
        MQTT_PASSWORD: "a b,$", MQTT_CLIENT_ID: "collector", MQTT_TOPIC: "meshcore/a,b/#",
    }), {
        mqttBrokerUrl: "mqtts://example.test:8883", mqttUsername: "user",
        mqttPassword: "a b,$", mqttClientId: "collector", mqttTopics: ["meshcore/a,b/#"],
    });
});

test("treats empty environment values as unset", () => {
    assert.deepStrictEqual(resolveMeshCoreMqttConfig({}, {
        MQTT_BROKER_URL: "", MQTT_USERNAME: "", MQTT_PASSWORD: "", MQTT_CLIENT_ID: "", MQTT_TOPIC: "",
    }), {
        mqttBrokerUrl: null, mqttUsername: undefined, mqttPassword: undefined,
        mqttClientId: undefined, mqttTopics: DEFAULT_MESHCORE_TOPICS,
    });
});

test("explicit CLI values override environment including multiple topics and empty strings", () => {
    assert.deepStrictEqual(resolveMeshCoreMqttConfig({
        "mqtt-broker-url": "mqtt://cli.test", "mqtt-username": "cli",
        "mqtt-password": "", "mqtt-client-id": "cli-id", "mqtt-topic": ["a/#", "b/#"],
    }, {
        MQTT_BROKER_URL: "mqtts://env.test", MQTT_USERNAME: "env",
        MQTT_PASSWORD: "env", MQTT_CLIENT_ID: "env", MQTT_TOPIC: "env/#",
    }), {
        mqttBrokerUrl: "mqtt://cli.test", mqttUsername: "cli",
        mqttPassword: "", mqttClientId: "cli-id", mqttTopics: ["a/#", "b/#"],
    });
});
