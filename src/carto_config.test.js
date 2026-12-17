const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { cartoConfig } = require('./utils/carto_config');
const html = fs.readFileSync(path.join(__dirname, 'public/index.html'), 'utf8');
const layerCode = html.slice(html.indexOf('const cartoKeyQuery ='), html.indexOf('var tileLayers ='));
const originalKey = process.env.CARTO_BASEMAP_API_KEY;

afterEach(() => {
    if (originalKey === undefined) delete process.env.CARTO_BASEMAP_API_KEY;
    else process.env.CARTO_BASEMAP_API_KEY = originalKey;
});

for (const key of [undefined, '', 'synthetic-key', 'a&b= c"\\']) {
    test(`CARTO runtime configuration and tile URLs for ${JSON.stringify(key)}`, t => {
        if (key === undefined) delete process.env.CARTO_BASEMAP_API_KEY;
        else process.env.CARTO_BASEMAP_API_KEY = key;

        const res = { set: t.mock.fn(), type: t.mock.fn(), send: t.mock.fn() };
        res.type.mock.mockImplementation(() => res);
        cartoConfig({}, res);
        assert.deepStrictEqual(res.set.mock.calls.map(call => call.arguments), [['Cache-Control', 'no-store']]);
        assert.deepStrictEqual(res.type.mock.calls.map(call => call.arguments), [['application/javascript']]);

        const context = { window: {}, L: { tileLayer: t.mock.fn() } };
        vm.runInNewContext(res.send.mock.calls[0].arguments[0], context);
        assert.deepStrictEqual(context.window, { cartoBasemapApiKey: key || '' });
        vm.runInNewContext(layerCode, context);
        const urls = context.L.tileLayer.mock.calls.map(call => call.arguments[0]);
        assert.strictEqual(urls.length, 2);
        for (const url of urls) {
            const parsed = new URL(url);
            assert.strictEqual(parsed.protocol, 'https:');
            assert.strictEqual(parsed.hostname, 'basemaps.cartocdn.com');
            assert.strictEqual(parsed.searchParams.get('key'), key || null);
            assert.strictEqual(parsed.search, key ? '?key=' + encodeURIComponent(key) : '');
        }
    });
}
