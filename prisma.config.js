const { defineConfig } = require("prisma/config");
const { existsSync } = require("node:fs");

if (existsSync(".env")) {
    process.loadEnvFile(".env");
}

module.exports = defineConfig({
    schema: "prisma/schema.prisma",
    migrations: {
        path: "prisma/migrations",
    },
    datasource: {
        url: process.env.DATABASE_URL,
    },
});
