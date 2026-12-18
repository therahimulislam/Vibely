const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
    testDir: './client/test/browser',
    workers: 1,
    use: {
        baseURL: 'http://127.0.0.1:5180',
        launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
        channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    },
    webServer: [
        { command: 'node server/test/fixture.js', env: { VIBELY_BROWSER_TEST: '1' }, port: 5179, timeout: 120000,
          gracefulShutdown: { signal: 'SIGINT', timeout: 5000 } },
        { command: 'npm run demo:client', url: 'http://127.0.0.1:5180' },
    ],
});
