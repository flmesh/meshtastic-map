const { PrismaClient } = require("@prisma/client");
const { PrismaMariaDb } = require("@prisma/adapter-mariadb");

function createPrismaClient(databaseUrl = process.env.DATABASE_URL) {
    if (!databaseUrl) {
        throw new Error("DATABASE_URL is required");
    }

    const url = new URL(databaseUrl);

    if (url.protocol !== "mysql:") {
        throw new Error("DATABASE_URL must use the mysql protocol");
    }

    const config = {
        host: url.hostname,
        port: url.port ? Number(url.port) : 3306,
        user: decodeURIComponent(url.username),
        password: decodeURIComponent(url.password),
        database: decodeURIComponent(url.pathname.slice(1)),
    };

    if (url.searchParams.has("connection_limit")) {
        const connectionLimit = Number(
            url.searchParams.get("connection_limit")
        );

        if (!Number.isSafeInteger(connectionLimit) || connectionLimit < 1) {
            throw new Error("Invalid DATABASE_URL connection_limit");
        }

        config.connectionLimit = connectionLimit;
    }

    const adapter = new PrismaMariaDb(config);

    return new PrismaClient({ adapter });
}

async function upsertNode(prisma, args) {
    try {
        return await prisma.node.upsert(args);
    } catch (error) {
        if (error.code !== "P2002") {
            throw error;
        }

        return prisma.node.upsert(args);
    }
}

module.exports = { createPrismaClient, upsertNode };
