const test = require("node:test");
const assert = require("node:assert/strict");
const { upsertNode } = require("./prisma_client");

const args = {
    where: { node_id: 123 },
    create: { node_id: 123 },
    update: {},
};

test("node upsert succeeds without retry", async () => {
    const result = { node_id: 123 };
    const upsert = test.mock.fn(async () => result);

    const prisma = { node: { upsert } };

    assert.equal(await upsertNode(prisma, args), result);
    assert.equal(upsert.mock.callCount(), 1);
    assert.deepEqual(upsert.mock.calls[0].arguments, [args]);
});

test("node upsert retries once on P2002", async () => {
    const error = Object.assign(new Error("Unique constraint"), {
        code: "P2002",
    });

    const result = { node_id: 123 };
    const upsert = test.mock.fn(async () => result);

    upsert.mock.mockImplementationOnce(async () => {
        throw error;
    });

    const prisma = { node: { upsert } };

    assert.equal(await upsertNode(prisma, args), result);
    assert.equal(upsert.mock.callCount(), 2);
    assert.deepEqual(upsert.mock.calls[1].arguments, [args]);
});

test("node upsert propagates unrelated errors without retry", async () => {
    const error = Object.assign(new Error("Connection failure"), {
        code: "P1001",
    });

    const upsert = test.mock.fn(async () => {
        throw error;
    });

    const prisma = { node: { upsert } };

    await assert.rejects(
        () => upsertNode(prisma, args),
        error
    );

    assert.equal(upsert.mock.callCount(), 1);
});

test("node upsert propagates P2002 after one retry", async () => {
    const error = Object.assign(new Error("Unique constraint"), {
        code: "P2002",
    });

    const upsert = test.mock.fn(async () => {
        throw error;
    });

    const prisma = { node: { upsert } };

    await assert.rejects(
        () => upsertNode(prisma, args),
        error
    );

    assert.equal(upsert.mock.callCount(), 2);
});
