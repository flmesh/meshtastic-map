#!/bin/sh

echo "Running migrations"
npx prisma migrate dev

echo "Starting meshcore mqtt listener"
exec node src/meshcore-mqtt.js ${MESHCORE_MQTT_OPTS}
