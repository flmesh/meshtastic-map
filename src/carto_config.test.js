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

test.each([undefined, '', 'synthetic-key', 'a&b= c"\\'])(
    'CARTO runtime configuration and tile URLs for %p', key => {
        if (key === undefined) delete process.env.CARTO_BASEMAP_API_KEY;
        else process.env.CARTO_BASEMAP_API_KEY = key;

        const res = { set: jest.fn(), type: jest.fn(), send: jest.fn() };
        res.type.mockReturnValue(res);
        cartoConfig({}, res);
        expect(res.set).toHaveBeenCalledWith('Cache-Control', 'no-store');
        expect(res.type).toHaveBeenCalledWith('application/javascript');

        const context = { window: {}, L: { tileLayer: jest.fn() } };
        vm.runInNewContext(res.send.mock.calls[0][0], context);
        expect(context.window).toEqual({ cartoBasemapApiKey: key || '' });
        vm.runInNewContext(layerCode, context);
        const urls = context.L.tileLayer.mock.calls.map(([url]) => url);
        expect(urls).toHaveLength(2);
        for (const url of urls) {
            const parsed = new URL(url);
            expect(parsed.protocol).toBe('https:');
            expect(parsed.hostname).toBe('basemaps.cartocdn.com');
            expect(parsed.searchParams.get('key')).toBe(key || null);
            expect(parsed.search).toBe(key ? '?key=' + encodeURIComponent(key) : '');
        }
    }
);
