// Install one bounded shutdown path for either termination signal.
function installShutdown(cleanup, { timeoutMs = 8000, target = process } = {}) {
    let stopping = false;
    const shutdown = async () => {
        if (stopping) return;
        stopping = true;
        const timeout = setTimeout(() => {
            console.error("Graceful shutdown timed out");
            target.exit(1);
        }, timeoutMs);
        try {
            await cleanup();
            target.exit(0);
        } catch (error) {
            console.error("Graceful shutdown failed", error);
            target.exit(1);
        } finally {
            clearTimeout(timeout);
        }
    };
    target.on("SIGTERM", shutdown);
    target.on("SIGINT", shutdown);
    return shutdown;
}

// Track asynchronous work without serializing unrelated messages.
function createWorkTracker() {
    const pending = new Set();
    let accepting = true;
    return {
        run(work) {
            if (!accepting) return;
            const task = Promise.resolve().then(work);
            pending.add(task);
            task.then(() => pending.delete(task), () => pending.delete(task));
            return task;
        },
        async drain() {
            accepting = false;
            const results = await Promise.allSettled(pending);
            const failed = results.find(result => result.status === "rejected");
            if (failed) throw failed.reason;
        },
    };
}

module.exports = { installShutdown, createWorkTracker };
