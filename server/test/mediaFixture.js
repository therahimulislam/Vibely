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
        res.set({ 'Access-Control-Allow-Origin': process.env.CLIENT_URL,
            'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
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
    storage.uploadAvatar = async source => {
        // The profile cropper exports PNG. Use the same temporary store as other demo media.
        const file = await fs.open(source, 'r');
        try {
            const header = Buffer.alloc(8);
            await file.read(header);
            if (header.toString('hex') !== '89504e470d0a1a0a') throw Error('Expected a cropped PNG.');
        } finally {
            await file.close();
        }
        const item = await storage.uploadFile(source, 'avatars', 'image', 'image/png');
        return { ...item, url: storage.mediaGrant(item, 86400) };
    };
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
