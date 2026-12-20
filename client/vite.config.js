import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Install the matching HTML, split chunks (including crypto and file viewers)
// and workers together, even if the first visit isn't controlled by the worker.
function offlineShell() {
    return {
        name: 'vibely-offline-shell',
        apply: 'build',
        writeBundle({ dir }, bundle) {
            const assets = Object.keys(bundle).filter(name =>
                /^assets\/[^/]+\.(m?js|css|woff2)$/.test(name) && !name.includes('selfie_segmentation')).sort().map(name => '/' + name);
            const worker = readFileSync(new URL('./public/sw.js', import.meta.url), 'utf8')
                .replace('/* build assets */', JSON.stringify(assets).slice(1, -1));
            const version = createHash('sha256').update(worker).update(bundle['index.html'].source).digest('hex').slice(0, 16);
            writeFileSync(resolve(dir, 'sw.js'), worker.replace('shell-dev', 'shell-' + version));
        },
    };
}

export default defineConfig({
    plugins: [react(), offlineShell()],
    server: {
        port: 5173,
        proxy: {
            '/api': {
                target: 'http://localhost:5001',
                changeOrigin: true,
            },
            '/socket.io': {
                target: 'http://localhost:5001',
                ws: true,
            },
        },
    },
});
