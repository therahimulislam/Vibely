import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { io } from 'socket.io-client';

async function capture(page, name) {
    if (process.env.VIBELY_CAPTURE !== '1') return;
    await page.screenshot({ path: `docs/screens/${name}.png`, animations: 'disabled' });
}

test('cold start shows the login form without an incoming call', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await expect(page.getByText(/Incoming (audio|video) call/)).toHaveCount(0);
    await capture(page, 'sign-in');
    await page.getByLabel('Email address').click();
    await expect(page.getByLabel('Email address')).toBeFocused();
});

async function signIn(page, username) {
    await page.goto('/');
    await page.getByLabel('Email address').fill(username + '@example.com');
    await page.getByLabel('Password', { exact: true }).fill('local-fixture');
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    await expect(page.getByRole('button', { name: /Weekend Club/ })).toBeVisible();
    await expect(page.getByText('@' + username, { exact: true })).toBeVisible();
}

test('resizing keeps the active group open, preserves its draft and supports dark mode', async ({ page }) => {
    await signIn(page, 'riya');
    await page.getByRole('button', { name: /Weekend Club/ }).click();
    const history = page.getByRole('log', { name: 'Message history' });
    await expect(history).toContainText('spare camera');
    await expect(page.getByText('Welcome back!', { exact: true })).toHaveCount(0);
    await capture(page, 'weekend-club');
    await page.getByRole('button', { name: 'Switch to dark mode' }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(history).toBeVisible();
    await expect(page.getByRole('searchbox')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Send message' })).toBeInViewport();
    await capture(page, 'mobile-dark');
    const input = page.getByRole('textbox', { name: 'Message', exact: true });
    await input.fill('I can bring one');
    const write = page.waitForResponse(response => response.url().endsWith('/users/chat-draft') && response.request().method() === 'PUT');
    await page.getByRole('button', { name: 'Back to chats' }).click();
    expect((await write).ok()).toBeTruthy();
    await page.reload();
    await page.getByRole('button', { name: /Weekend Club/ }).click();
    await expect(input).toHaveValue('I can bring one');
    await input.fill('');
});

test('two browser sessions recover one queued text and keep it in the right thread', async ({ browser, page, baseURL }) => {
    const mobile = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
    try {
        const peer = await mobile.newPage();
        let currentSocket;
        let disconnected = false;
        // Keep the real server connection until the deliberate interruption.
        await page.routeWebSocket(/\/socket\.io\//, route => {
            if (disconnected) return route.close();
            currentSocket = route;
            route.connectToServer();
        });
        await signIn(page, 'riya');
        await signIn(peer, 'mira');
        const senderChat = page.getByRole('button', { name: /Mira Shah.*maps/ });
        const recipientChat = peer.getByRole('button', { name: /Riya Sen/ });
        await senderChat.click();
        await recipientChat.click();
        const message = 'Meet you at the garden gate';
        const received = peer.getByRole('log', { name: 'Message history' }).getByText(message, { exact: true });
        const input = page.getByRole('textbox', { name: 'Message', exact: true });
        disconnected = true;
        await currentSocket.close();
        await expect(page.getByText(/Texts will send/)).toBeVisible();
        await input.fill(message);
        await input.press('Enter');
        await expect(page.getByText('Queued', { exact: true })).toBeVisible();
        disconnected = false;
        await expect(received).toHaveCount(1, { timeout: 15000 });
        await expect(page.getByText('Queued', { exact: true })).toHaveCount(0);
        await peer.getByRole('button', { name: 'Back to chats' }).click();
        await peer.getByRole('button', { name: /Weekend Club/ }).click();
        await expect(received).toHaveCount(0);
        await peer.reload();
        await recipientChat.click();
        await expect(received).toHaveCount(1);
        await peer.getByRole('button', { name: 'Conversation options' }).click();
        await peer.getByRole('button', { name: 'Report', exact: true }).click();
        await expect(peer.getByRole('dialog')).toBeVisible();
        await peer.keyboard.press('Escape');
        await expect(peer.getByRole('dialog')).toHaveCount(0);
    } finally {
        await mobile.close();
    }
});

const fixture = 'http://127.0.0.1:5179';
async function fixtureLogin(request, username) {
    const response = await request.post(fixture + '/api/auth/login', {
        data: { email: username + '@example.com', password: 'local-fixture', deviceId: randomUUID() },
    });
    expect(response.ok()).toBeTruthy();
    return response.json();
}

test('only an authorized incoming call rings and a blocked caller stays silent', async ({ page, request }) => {
    await signIn(page, 'riya');
    const caller = await fixtureLogin(request, 'ira');
    const headers = { Authorization: 'Bearer ' + caller.accessToken };
    const result = await request.get(fixture + '/api/chats', { headers });
    const { chats } = await result.json();
    const direct = chats.find(chat => !chat.isGroup && chat.participants.some(p => p.username === 'riya'));
    const recipientId = direct.participants.find(p => p.username === 'riya')._id;
    const socket = io(fixture, { auth: { token: caller.accessToken }, transports: ['websocket'] });
    const event = name => once(socket, name, { signal: AbortSignal.timeout(8000) });
    const call = () => socket.emit('callUser', {
        callId: randomUUID(), recipientId, callerInfo: { name: 'Spoofed name' },
        callType: 'audio', offer: { type: 'offer' },
    });
    try {
        await event('connect');
        call();
        await expect(page.getByText('Incoming audio call')).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Ira Kapoor', level: 2 })).toBeVisible();
        await expect(page.getByText('Spoofed name')).toHaveCount(0);
        const declined = event('callRejected');
        await page.getByRole('button', { name: 'Decline' }).click();
        await declined;
        await page.getByRole('button', { name: /Ira Kapoor.*prints/ }).click();
        await page.getByRole('button', { name: 'Conversation options' }).click();
        await page.getByRole('button', { name: 'Block', exact: true }).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Block' }).click();
        await expect(page.getByText(/You blocked this account/)).toBeVisible();
        const refused = event('callError');
        call();
        await refused;
        await expect(page.getByText('Incoming audio call')).toHaveCount(0);
    } finally {
        socket.disconnect();
    }
});

test('revocation signs out both open tabs without revoking the second device', async ({ page, request }) => {
    await signIn(page, 'tara');
    const otherTab = await page.context().newPage();
    await otherTab.goto('/');
    await expect(otherTab.getByText('@tara', { exact: true })).toBeVisible();
    const tablet = await fixtureLogin(request, 'tara');
    const headers = { Authorization: 'Bearer ' + tablet.accessToken };
    const revoked = await request.delete(fixture + '/api/auth/sessions', { headers });
    expect(revoked.ok()).toBeTruthy();
    for (const tab of [page, otherTab]) {
        await expect(tab.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
        await expect(tab.getByRole('button', { name: /Weekend Club/ })).toHaveCount(0);
    }
    expect((await request.get(fixture + '/api/auth/me', { headers })).ok()).toBeTruthy();
});
