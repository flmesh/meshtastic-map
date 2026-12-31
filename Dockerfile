FROM node:lts-alpine

WORKDIR /app

RUN apk add --no-cache openssl

# Install dependencies from the authoritative lockfile.
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

# Copy application source and Prisma configuration.
COPY . .

# Explicitly generate the Prisma client.
RUN ./node_modules/.bin/prisma generate

EXPOSE 8080
