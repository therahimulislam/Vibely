const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
    testDir: './client/test/browser',
    workers: 1,
    use: {
        baseURL: 'http://127.0.0.1:5180',
        channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    },
    webServer: [
        { command: 'node server/test/fixture.js', port: 5179, timeout: 120000,
          gracefulShutdown: { signal: 'SIGINT', timeout: 5000 } },
        { command: 'npm run demo:client', url: 'http://127.0.0.1:5180' },
    ],
});
