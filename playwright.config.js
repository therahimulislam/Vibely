const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
    testDir: './client/test/browser',
    workers: 1,
    use: {
        baseURL: 'http://127.0.0.1:5180',
        launchOptions: { args: ['--use-fake-device-for-media-stream=device-count=3', '--use-fake-ui-for-media-stream'] },
        channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    },
    webServer: [
        { command: 'node server/test/fixture.js', env: { VIBELY_BROWSER_TEST: '1' }, port: 5179, timeout: 120000,
          gracefulShutdown: { signal: 'SIGINT', timeout: 5000 } },
        {
            command: process.env.VIBELY_TEST_BUILD==='1'
                ? 'npm --prefix client run build -- --outDir dist/test && npm --prefix client run preview -- --outDir dist/test --host 127.0.0.1 --port 5180 --strictPort'
                : 'npm run demo:client',
            url: 'http://127.0.0.1:5180',
            env: {VITE_GOOGLE_CLIENT_ID:'', VITE_API_URL:'http://127.0.0.1:5179/api', VITE_SOCKET_URL:'http://127.0.0.1:5179'},
        },
    ],
});
