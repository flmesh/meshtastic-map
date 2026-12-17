const { EventEmitter } = require("events");
const { installShutdown, createWorkTracker } = require("./shutdown");

test("both signals share a single cleanup and successful exit", async () => {
    jest.useFakeTimers();
    const target = new EventEmitter();
    target.exit = jest.fn();
    let finish;
    const cleanup = jest.fn(() => new Promise(resolve => { finish = resolve; }));
    const shutdown = installShutdown(cleanup, { target });
    const completion = shutdown();
    target.emit("SIGTERM");
    target.emit("SIGINT");
    expect(cleanup).toHaveBeenCalledTimes(1);
    finish();
    await completion;
    expect(target.exitCode).toBe(0);
    expect(target.exit).not.toHaveBeenCalled();
    jest.useRealTimers();
});

test("cleanup failure exits unsuccessfully", async () => {
    const target = new EventEmitter();
    target.exit = jest.fn();
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
        await installShutdown(async () => { throw new Error("failure"); }, { target })();
        expect(target.exit).toHaveBeenCalledWith(1);
    } finally { log.mockRestore(); }
});

test("drain waits for accepted work and rejects new work", async () => {
    const tracker = createWorkTracker();
    let finish;
    const task = tracker.run(() => new Promise(resolve => { finish = resolve; }));
    await Promise.resolve();
    let done = false;
    const drain = tracker.drain().then(() => { done = true; });
    expect(tracker.run(jest.fn())).toBeUndefined();
    await Promise.resolve();
    expect(done).toBe(false);
    finish();
    await task;
    await drain;
    expect(done).toBe(true);
});

test("shutdown deadline exits unsuccessfully", async () => {
    jest.useFakeTimers();
    const target = new EventEmitter();
    target.exit = jest.fn();
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
        installShutdown(() => new Promise(() => {}), { target, timeoutMs: 50 })();
        jest.advanceTimersByTime(50);
        expect(target.exit).toHaveBeenCalledWith(1);
    } finally { jest.useRealTimers(); log.mockRestore(); }
});
