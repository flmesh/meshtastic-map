#!/bin/sh
set -e

# Pull changes from git
git pull --ff-only

# Install locked node dependencies
npm ci --ignore-scripts

# Generate Prisma client and migrate database
./node_modules/.bin/prisma generate
./node_modules/.bin/prisma migrate deploy

# Restart services
service meshtastic-map restart
service meshtastic-map-mqtt restart
