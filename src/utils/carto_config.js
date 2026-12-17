function cartoConfig(req, res) {
    const key = process.env.CARTO_BASEMAP_API_KEY;
    res.set('Cache-Control', 'no-store');
    res.type('application/javascript').send(
        'window.cartoBasemapApiKey = ' + JSON.stringify(key || '') + ';'
    );
}

module.exports = { cartoConfig };
