const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

function fixture(t, manifest, packages) {
    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), "locked-dependencies-")
    );

    t.after(() => {
        fs.rmSync(root, { recursive: true, force: true });
    });

    fs.mkdirSync(path.join(root, "docker"));

    fs.copyFileSync(
        path.join(__dirname, "copy-locked-dependencies.js"),
        path.join(root, "docker", "copy-locked-dependencies.js")
    );

    fs.writeFileSync(
        path.join(root, "package.json"),
        JSON.stringify(manifest)
    );

    fs.writeFileSync(
        path.join(root, "package-lock.json"),
        JSON.stringify({
            lockfileVersion: 3,
            packages: {
                "": manifest,
                ...packages,
            },
        })
    );

    for (const [location, pkg] of Object.entries(packages)) {
        const directory = path.join(root, location);

        fs.mkdirSync(directory, { recursive: true });

        fs.writeFileSync(
            path.join(directory, "package.json"),
            JSON.stringify({
                name: location.split("node_modules/").pop(),
                ...pkg,
            })
        );
    }

    return {
        run(mode) {
            return spawnSync(
                process.execPath,
                [
                    path.join(
                        root,
                        "docker",
                        "copy-locked-dependencies.js"
                    ),
                    mode,
                    path.join(root, mode),
                ],
                { encoding: "utf8" }
            );
        },

        has(mode, location) {
            return fs.existsSync(
                path.join(root, mode, location, "package.json")
            );
        },

        version(mode, location) {
            return JSON.parse(
                fs.readFileSync(
                    path.join(root, mode, location, "package.json"),
                    "utf8"
                )
            ).version;
        },
    };
}

function assertSuccess(result) {
    assert.equal(result.status, 0, result.stderr);
}

test("isolates application and migration dependencies", t => {
    const f = fixture(t, {
        dependencies: { client: "1.0.0" },
        devDependencies: { prisma: "1.0.0" },
    }, {
        "node_modules/client": {
            version: "1.0.0",
            dependencies: { shared: "1.0.0" },
            peerDependencies: { prisma: "*" },
            peerDependenciesMeta: {
                prisma: { optional: true },
            },
        },
        "node_modules/prisma": {
            version: "1.0.0",
            dependencies: {
                shared: "1.0.0",
                engine: "1.0.0",
            },
        },
        "node_modules/shared": { version: "1.0.0" },
        "node_modules/engine": { version: "1.0.0" },
    });

    assertSuccess(f.run("application"));
    assertSuccess(f.run("migration"));

    assert.ok(f.has("application", "node_modules/client"));
    assert.ok(f.has("application", "node_modules/shared"));
    assert.ok(!f.has("application", "node_modules/prisma"));
    assert.ok(!f.has("application", "node_modules/engine"));

    assert.ok(f.has("migration", "node_modules/prisma"));
    assert.ok(f.has("migration", "node_modules/engine"));
    assert.ok(f.has("migration", "node_modules/shared"));
    assert.ok(!f.has("migration", "node_modules/client"));
});

test("preserves nested dependency resolution and versions", t => {
    const f = fixture(t, {
        dependencies: {
            client: "1.0.0",
            shared: "1.0.0",
        },
    }, {
        "node_modules/client": {
            version: "1.0.0",
            dependencies: { shared: "2.0.0" },
        },
        "node_modules/shared": { version: "1.0.0" },
        "node_modules/client/node_modules/shared": {
            version: "2.0.0",
        },
        "node_modules/client/node_modules/unrelated": {
            version: "1.0.0",
        },
    });

    assertSuccess(f.run("application"));

    assert.equal(
        f.version("application", "node_modules/shared"),
        "1.0.0"
    );

    assert.equal(
        f.version(
            "application",
            "node_modules/client/node_modules/shared"
        ),
        "2.0.0"
    );

    assert.ok(!f.has(
        "application",
        "node_modules/client/node_modules/unrelated"
    ));
});

test("includes installed optional dependencies", t => {
    const f = fixture(t, {
        dependencies: { client: "1.0.0" },
    }, {
        "node_modules/client": {
            version: "1.0.0",
            optionalDependencies: { addon: "1.0.0" },
        },
        "node_modules/addon": { version: "1.0.0" },
    });

    assertSuccess(f.run("application"));
    assert.ok(f.has("application", "node_modules/addon"));
});

test("tolerates missing optional dependencies", t => {
    const f = fixture(t, {
        dependencies: { client: "1.0.0" },
    }, {
        "node_modules/client": {
            version: "1.0.0",
            dependencies: { addon: "1.0.0" },
            optionalDependencies: { addon: "1.0.0" },
        },
    });

    assertSuccess(f.run("application"));
    assert.ok(!f.has("application", "node_modules/addon"));
});

test("fails when a required dependency is missing", t => {
    const f = fixture(t, {
        dependencies: { client: "1.0.0" },
    }, {
        "node_modules/client": {
            version: "1.0.0",
            dependencies: { required: "1.0.0" },
        },
    });

    const result = f.run("application");

    assert.equal(result.status, 1);
    assert.match(result.stderr, /Missing dependency required/);
});

test("includes required peer dependencies", t => {
    const f = fixture(t, {
        dependencies: { client: "1.0.0" },
    }, {
        "node_modules/client": {
            version: "1.0.0",
            peerDependencies: { shared: "*" },
        },
        "node_modules/shared": { version: "1.0.0" },
    });

    assertSuccess(f.run("application"));
    assert.ok(f.has("application", "node_modules/shared"));
});

test("preserves locked security override versions", t => {
    const f = fixture(t, {
        devDependencies: { prisma: "7.10.1" },
        overrides: {
            "prisma@7.10.1": {
                mysql2: "3.25.0",
            },
        },
    }, {
        "node_modules/prisma": {
            version: "7.10.1",
            dependencies: { mysql2: "3.24.4" },
        },
        "node_modules/mysql2": {
            version: "3.25.0",
        },
    });

    assertSuccess(f.run("migration"));

    assert.equal(
        f.version("migration", "node_modules/mysql2"),
        "3.25.0"
    );
});

test("rejects an unsupported extraction mode", t => {
    const f = fixture(t, {}, {});
    const result = f.run("invalid");

    assert.equal(result.status, 1);
    assert.match(result.stderr, /Usage:/);
});
