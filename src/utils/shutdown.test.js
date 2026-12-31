const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("events");
const { installShutdown, createWorkTracker } = require("./shutdown");

test("both signals share a single cleanup and successful exit", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const target = new EventEmitter();
    target.exit = t.mock.fn();
    let finish;
    const cleanup = t.mock.fn(() => new Promise(resolve => { finish = resolve; }));
    const shutdown = installShutdown(cleanup, { target });
    const completion = shutdown();
    target.emit("SIGTERM");
    target.emit("SIGINT");
    assert.strictEqual(cleanup.mock.callCount(), 1);
    finish();
    await completion;
    assert.strictEqual(target.exitCode, 0);
    assert.strictEqual(target.exit.mock.callCount(), 0);
    t.mock.timers.reset();
});

test("cleanup failure exits unsuccessfully", async (t) => {
    const target = new EventEmitter();
    target.exit = t.mock.fn();
    const log = t.mock.method(console, "error", () => {});
    try {
        await installShutdown(async () => { throw new Error("failure"); }, { target })();
        assert.deepStrictEqual(target.exit.mock.calls.map(call => call.arguments), [[1]]);
    } finally { log.mock.restore(); }
});

test("drain waits for accepted work and rejects new work", async (t) => {
    const tracker = createWorkTracker();
    let finish;
    const task = tracker.run(() => new Promise(resolve => { finish = resolve; }));
    await Promise.resolve();
    let done = false;
    const drain = tracker.drain().then(() => { done = true; });
    assert.strictEqual(tracker.run(t.mock.fn()), undefined);
    await Promise.resolve();
    assert.strictEqual(done, false);
    finish();
    await task;
    await drain;
    assert.strictEqual(done, true);
});

test("shutdown deadline exits unsuccessfully", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const target = new EventEmitter();
    target.exit = t.mock.fn();
    const log = t.mock.method(console, "error", () => {});
    try {
        installShutdown(() => new Promise(() => {}), { target, timeoutMs: 50 })();
        t.mock.timers.tick(50);
        assert.deepStrictEqual(target.exit.mock.calls.map(call => call.arguments), [[1]]);
    } finally { t.mock.timers.reset(); log.mock.restore(); }
});
