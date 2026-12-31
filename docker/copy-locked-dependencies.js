const fs = require("node:fs");
const path = require("node:path");

const manifest = require("../package.json");
const lock = require("../package-lock.json");

const mode = process.argv[2];
const destination = process.argv[3];

if (!["application", "migration"].includes(mode) || !destination) {
    throw new Error(
        "Usage: copy-locked-dependencies.js <application|migration> <destination>"
    );
}

const root = path.resolve(__dirname, "..");
const output = path.resolve(destination);
const packages = lock.packages;
const selected = new Set();

const roots = mode === "application"
    ? Object.keys(manifest.dependencies)
    : ["prisma"];

function resolveDependency(from, name) {
    let current = from;

    while (true) {
        const candidate = path.posix.join(
            current, "node_modules", name
        );

        if (packages[candidate] &&
            fs.existsSync(path.join(root, candidate, "package.json"))) {
            return candidate;
        }

        if (!current) {
            return undefined;
        }

        const parent = path.posix.dirname(current);
        current = parent === "." ? "" : parent;
    }
}

function visit(from, name, optional = false) {
    const location = resolveDependency(from, name);

    if (!location) {
        if (optional) {
            return;
        }

        throw new Error(`Missing dependency ${name} required by ${from}`);
    }

    if (selected.has(location)) {
        return;
    }

    selected.add(location);

    const pkg = packages[location];
    const optionalDependencies = pkg.optionalDependencies || {};

    for (const dependency of Object.keys(pkg.dependencies || {})) {
        visit(
            location,
            dependency,
            Object.hasOwn(optionalDependencies, dependency)
        );
    }

    for (const dependency of Object.keys(optionalDependencies)) {
        visit(location, dependency, true);
    }

    for (const dependency of Object.keys(pkg.peerDependencies || {})) {
        const optionalPeer =
            pkg.peerDependenciesMeta?.[dependency]?.optional === true;

        if (!optionalPeer) {
            visit(location, dependency);
        }
    }
}

for (const name of roots) {
    visit("", name);
}

fs.mkdirSync(output, { recursive: true });

for (const location of [...selected].sort()) {
    const source = path.join(root, location);
    const target = path.join(output, location);

    fs.mkdirSync(path.dirname(target), { recursive: true });

    fs.cpSync(source, target, {
        recursive: true,
        filter: entry => {
            const relative = path.relative(source, entry);

            return relative.split(path.sep)[0] !== "node_modules";
        },
    });

    console.log(`${location}@${packages[location].version}`);
}

console.log(`Copied ${selected.size} packages for ${mode}`);
