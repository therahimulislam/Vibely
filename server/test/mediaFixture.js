// Loopback-only storage for the disposable demo and integration tests.
const { randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const express = require('express');

module.exports = async function installMediaFixture(port) {
    const storage = require('../src/services/cloudinaryService');
    const originalGrant = storage.mediaGrant;
    const files = new Map();
    const root = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'vibely-demo-'));
    const app = express();
    app.get('/fixture-media/:id', (req, res) => {
        const file = files.get(req.params.id);
        if (!file || Number(req.query.until) < Date.now() || !Number.isFinite(Number(req.query.until))) {
            return res.sendStatus(404);
        }
        res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "default-src 'none'", 'Content-Type': file.mime });
        if (!/^(audio|video|image)\//.test(file.mime)) res.set('Content-Disposition', 'attachment');
        res.sendFile(file.path);
    });
    storage.uploadFile = async (source, folder, resource, mime = 'application/octet-stream') => {
        const id = randomBytes(24).toString('hex');
        const file = path.join(root, id);
        await fs.copyFile(source, file);
        files.set(id, { path: file, mime });
        return { publicId: id, resourceType: resource === 'auto' ? mime.split('/')[0] : resource, url: 'local' };
    };
    storage.uploadAvatar = async () => { throw new Error('Avatar uploads are disabled in the demo'); };
    storage.deleteImage = async id => {
        if (files.has(id)) await fs.unlink(files.get(id).path);
        files.delete(id);
    };
    storage.mediaGrant = (item, seconds = 3600) => files.has(item.publicId)
        ? 'http://127.0.0.1:' + port + '/fixture-media/' + item.publicId + '?until=' + (Date.now() + seconds * 1000)
        : originalGrant(item, seconds);
    return {
        app,
        setPort(value) { port = value; },
        dispose: () => fs.rm(root, { recursive: true, force: true }),
    };
};
