// Run from the repo root with node client/scripts/generate-icons.mjs.
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const root = new URL('../public/', import.meta.url);
const save = (path, data) => writeFile(new URL(path, root), data);
const source = (await readFile(new URL('icons/vibely.svg', root), 'utf8')).trim();
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
try {
    const page = await browser.newPage();
    async function render(size, scale = 1, solid = false) {
        const png = await page.evaluate(async ({source, size, scale, solid}) => {
            const img = new Image();
            img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(source);
            await img.decode();
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = size;
            const ctx = canvas.getContext('2d');
            if (solid) {
                ctx.fillStyle = '#f6f6f0';
                ctx.fillRect(0, 0, size, size);
            }
            const offset = size * (1 - scale) / 2;
            ctx.drawImage(img, offset, offset, size * scale, size * scale);
            return canvas.toDataURL().split(',')[1];
        }, {source, size, scale, solid});
        return Buffer.from(png, 'base64');
    }

    for (const size of [192, 512]) {
        // Keep previously published install icon URLs working.
        await save('icons/icon-' + size + '.svg', source.replace('<svg ', `<svg width="${size}" height="${size}" `) + '\n');
        const png = await render(size);
        await save('icons/icon-' + size + '.png', png);
        if (size === 192) await save('icons/vibely-192.png', png);
    }
    await save('icons/vibely-touch.png', await render(180, 0.82, true));
    await save('icons/vibely-maskable.png', await render(512, 0.68, true));
    const sizes = [16, 32, 48];
    const entries = Buffer.alloc(6 + sizes.length * 16);
    entries.writeUInt16LE(1, 2);
    entries.writeUInt16LE(sizes.length, 4);
    const frames = [entries];
    for (const [index, size] of sizes.entries()) {
        const png = await render(size);
        const pos = 6 + index * 16;
        entries[pos] = entries[pos + 1] = size;
        entries.writeUInt16LE(1, pos + 4);
        entries.writeUInt16LE(32, pos + 6);
        entries.writeUInt32LE(png.length, pos + 8);
        entries.writeUInt32LE(Buffer.concat(frames).length, pos + 12);
        frames.push(png);
        if (size === 48) await save('icons/vibely-48.png', png);
    }
    await save('favicon.ico', Buffer.concat(frames));
} finally {
    await browser.close();
}
