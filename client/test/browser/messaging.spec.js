import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { io } from 'socket.io-client';

const fixture = 'http://127.0.0.1:5179';

test.beforeEach(async ({ request }) => {
    const response = await request.post(fixture + '/fixture/new-test');
    expect(response.status()).toEqual(204);
});

async function capture(page, name) {
    if (process.env.VIBELY_CAPTURE !== '1') return;
    await expect(page.getByText('Welcome back!', { exact: true })).toHaveCount(0);
    await page.mouse.move(1, 1);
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
    const cleared = page.waitForResponse(r => r.url().endsWith('/users/chat-draft') && r.request().method() === 'PUT');
    await input.fill('');
    expect((await cleared).ok()).toBeTruthy();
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

test('mentions and keyboard search keep the surrounding conversation visible', async ({ page }) => {
    await signIn(page, 'ayaan');
    await page.getByRole('button', { name: /Weekend Club/ }).click();
    const composer = page.getByRole('textbox', { name: 'Message', exact: true });
    await composer.fill('Thanks @mi');
    await expect(page.getByRole('option', { name: /Mira Shah/ })).toBeVisible();
    await composer.press('Enter');
    await expect(composer).toHaveValue('Thanks @mira ');
    await composer.press('Enter');
    const history = page.getByRole('log');
    await expect(history.getByText('Thanks @mira')).toBeVisible();
    await composer.press('Control+f');
    const search = page.getByRole('searchbox', { name: 'Search messages' });
    await search.fill('sunday');
    await expect(page.getByText('1 match', { exact: true })).toBeVisible();
    await expect(page.locator('.search-hits mark')).toHaveText('Sunday');
    await expect(history).toContainText('Lodhi Garden');
    await capture(page, 'conversation-search');
    await search.press('Enter');
    await expect(page.locator('.jump-highlight')).toContainText('Sunday');
    await expect(history).toContainText('Lodhi Garden');
    await page.setViewportSize({ width: 360, height: 720 });
    await page.getByRole('button', { name: 'Conversation options' }).click();
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('button', { name: 'Sender and dates' }).click();
    await page.getByRole('combobox', { name: 'Sender' }).selectOption({ label: 'Ayaan Ali' });
    await expect(page.locator('.search-hits')).toContainText('Thanks');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('recording can be paused, discarded, previewed, sent and played in the thread', async ({ page }) => {
    await signIn(page, 'riya');
    await page.getByRole('button', { name: /Weekend Club/ }).click();
    const button = name => page.getByRole('button', { name, exact: true });
    await button('Record a voice message').click();
    await button('Discard recording').click();
    await expect(page.getByLabel('Attachment preview')).toHaveCount(0);
    await button('Record a voice message').click();
    await expect(page.getByText('Recording 0:01')).toBeVisible();
    await button('Pause recording').click();
    await button('Resume recording').click();
    await expect(page.getByText('Recording 0:02')).toBeVisible();
    await button('Stop recording').click();
    await expect(page.locator('.attachment-preview .wave-bars > i')).toHaveCount(48);
    await expect(button('View once')).toHaveCount(0);
    await button('Play voice note').click();
    await button('Pause voice note').click();
    await button('Playback speed 1×').click();
    await expect(button('Playback speed 1.25×')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue('');
    await button('Send message').click();
    const sent = page.getByRole('log').locator('.voice-player').last();
    await expect(sent.locator('.wave-bars > i')).toHaveCount(48);
    await sent.getByLabel('Play voice note').click();
    await expect.poll(() => sent.locator('audio').evaluate(a => a.currentTime)).toBeGreaterThan(0.15);
    await sent.getByLabel('Pause voice note').click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(sent).toBeInViewport();
    await capture(page, 'voice-note');
    await page.getByLabel('Back to chats').click();
    await page.getByRole('button', { name: /Weekend Club/ }).click();
    await expect.poll(() => sent.locator('audio').evaluate(a => a.currentTime)).toBeGreaterThan(0.1);
});

test('a lost upload response can be retried once, then the image can be zoomed', async ({ page }) => {
    await signIn(page, 'kabir');
    await page.getByRole('button', { name: /Weekend Club/ }).click();
    const history = page.getByRole('log');
    await page.route('**/api/messages/send', async route => {
        const response = await route.fetch();
        expect(response.status(), response.ok() ? undefined : await response.text()).toBe(201);
        await route.abort('failed');
    }, { times: 1 });
    const chooser = page.waitForEvent('filechooser');
    await page.getByTitle('Attach file').click();
    await page.getByRole('button', { name: 'Gallery' }).click();
    await (await chooser).setFiles({
        name: 'sign-in.png', mimeType: 'image/png', buffer: await readFile('docs/screens/sign-in.png'),
    });
    const preview = page.getByLabel('Attachment preview');
    await expect(preview.getByRole('button', { name: 'View once' })).toHaveCount(1);
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('New sign-in screen');
    await capture(page, 'media-preview');
    await page.getByLabel('Send message').click();
    await preview.getByRole('button', { name: 'Retry' }).click();
    await expect(preview).toHaveCount(0);
    await expect(history.getByText('New sign-in screen')).toHaveCount(1);
    await history.getByLabel('Open photo').click();
    await expect.poll(() => page.getByAltText('Full size').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await page.getByLabel('Zoom in').click();
    await expect(page.getByLabel('Fit photo')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('device preview stays local and two WebRTC clients keep audio when minimized', async ({ page, browser }) => {
    const context = await browser.newContext();
    try {
        const peer = await context.newPage();
        await signIn(page, 'riya');
        await signIn(peer, 'kabir');
        await page.getByRole('button', { name: /Kabir Bose.*tickets/ }).click();
        await page.getByTitle('Video call', { exact: true }).click();
        const setup = page.getByRole('dialog', { name: 'Before you call' });
        await expect(setup.getByLabel('Camera preview')).toBeVisible();
        await expect(setup.getByText('Start video call')).toBeEnabled();
        await expect(peer.getByLabel('Accept', { exact: true })).toHaveCount(0);
        await setup.getByText('Audio only').click();
        await expect(setup.getByText('Start audio call')).toBeEnabled();
        await setup.getByLabel('Mute before calling').click();
        await capture(page, 'call-setup');
        await setup.getByText('Start audio call').click();
        await peer.getByRole('button', { name: 'Accept', exact: true }).click();
        const audio = page.locator('audio').first();
        await expect.poll(() => audio.evaluate(a => a.currentTime), { timeout: 10000 }).toBeGreaterThan(.1);
        await page.getByRole('button', { name: 'Unmute', exact: true }).click();
        await page.getByLabel('Silence').click();
        await expect(audio).toHaveJSProperty('muted', true);
        await page.getByLabel('Listen', { exact: true }).click();
        const before = await audio.evaluate(a => a.currentTime);
        await page.getByLabel('Minimize call').click();
        await expect.poll(() => audio.evaluate(a => a.currentTime)).toBeGreaterThan(before);
        await page.getByLabel('Restore call').click();
        await page.getByLabel('End call', { exact: true }).click();
        await expect(peer.getByLabel('End call', { exact: true })).toHaveCount(0);
    } finally {
        await context.close();
    }
});

test('an invite survives login, waits for confirmation and supports browser Back', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    let joins = 0;
    page.on('request', r => { if (r.url().endsWith('/invite/weekend-demo/join')) joins++; });
    await page.goto('/join/weekend-demo');
    await page.getByLabel('Email address').fill('mira@example.com');
    await page.getByLabel('Password', { exact: true }).fill('local-fixture');
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    const open = page.getByRole('button', { name: 'Open Group' });
    await expect(open).toBeEnabled();
    expect(joins).toBe(0);
    await open.click();
    await expect(page.getByRole('log')).toContainText('Lodhi Garden');
    expect(joins).toBe(1);
    await page.goBack();
    await expect(page.getByRole('searchbox')).toBeVisible();
    await page.goForward();
    await expect(page.getByRole('log')).toContainText('Lodhi Garden');
});

test('an unsynced text draft survives reload and retries after reconnect', async ({ page }) => {
    await signIn(page, 'riya');
    const chat = page.getByRole('button', { name: /Tara Roy/ });
    await chat.click();
    const composer = page.getByRole('textbox', { name: 'Message', exact: true });
    await page.route('**/users/chat-draft', route => route.abort('failed'));
    const privateDraft = 'Meet at the library tomorrow';
    await composer.fill(privateDraft);
    await expect(page.getByText('Draft waiting to sync')).toBeVisible();
    const encrypted = () => page.evaluate(() => sessionStorage.getItem('vibely:drafts:v1'));
    await expect.poll(encrypted).toBeTruthy();
    expect(await encrypted()).not.toContain(privateDraft);
    await page.unroute('**/users/chat-draft');
    const write = page.waitForResponse(r => r.url().endsWith('/users/chat-draft') && r.request().method() === 'PUT');
    await page.reload();
    expect((await write).ok()).toBeTruthy();
    await chat.click();
    await expect(composer).toHaveValue(privateDraft);
    await expect.poll(encrypted).toBeNull();
    await composer.fill('');
});

test('touch reply ignores vertical scrolling and links back to the source at 320 px', async ({ page }) => {
    await signIn(page, 'riya');
    await page.setViewportSize({ width: 320, height: 700 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.getByRole('button', { name: /Ayaan Ali.*Sunday/ }).click();
    const row = page.getByRole('log').getByText('See you on Sunday', { exact: true });
    const swipe = async (x, y) => {
        const event = { pointerType: 'touch', pointerId: 1, button: 0, isPrimary: true };
        await row.dispatchEvent('pointerdown', { ...event, clientX: 55, clientY: 200 });
        await row.dispatchEvent('pointermove', { ...event, clientX: x, clientY: y });
        await row.dispatchEvent('pointerup', { ...event, clientX: x, clientY: y });
    };
    await swipe(60, 270);
    await expect(page.getByLabel('Cancel reply')).toHaveCount(0);
    await swipe(143, 204);
    await expect(page.getByLabel('Cancel reply')).toBeVisible();
    const field = page.getByRole('textbox', { name: 'Message', exact: true });
    await field.fill('Meet you there');
    await field.press('Enter');
    await page.getByRole('log').getByRole('button', { name: /See you on Sunday/ }).click();
    await expect(page.locator('.jump-highlight')).toContainText('See you on Sunday');
    await expect(page.getByLabel('Send message')).toBeInViewport();
});

test('video streams resume after a camera toggle and release after hangup', async ({ page, browser }) => {
    const context = await browser.newContext();
    try {
        const peer = await context.newPage();
        await signIn(page, 'riya');
        await signIn(peer, 'tara');
        await page.setViewportSize({ width: 360, height: 740 });
        await page.getByRole('button', { name: /Tara Roy/ }).click();
        await page.getByTitle('Video call', { exact: true }).click();
        await page.getByRole('button', { name: 'Start video call' }).click();
        await peer.getByRole('button', { name: 'Accept', exact: true }).click();
        const remote = peer.locator('video').first();
        await expect.poll(() => remote.evaluate(v => v.videoWidth), { timeout: 12000 }).toBeGreaterThan(0);
        await page.getByLabel('Cam off').click();
        await expect(peer.locator('video')).toHaveCount(1);
        await page.getByLabel('Cam on').click();
        await expect(peer.locator('video')).toHaveCount(2);
        await expect.poll(() => remote.evaluate(v => v.videoWidth)).toBeGreaterThan(0);
        const stream = await page.locator('video').last().evaluateHandle(v => v.srcObject);
        await page.getByLabel('End call', { exact: true }).click();
        await expect.poll(() => stream.evaluate(s => s.getTracks().every(t => t.readyState === 'ended'))).toBe(true);
        await expect(peer.locator('video')).toHaveCount(0);
    } finally {
        await context.close();
    }
});

test('group members can join audio and a waiting invitation closes with the host', async ({ page, browser }) => {
    const second = await browser.newContext();
    const third = await browser.newContext();
    try {
        const member = await second.newPage();
        const invited = await third.newPage();
        await Promise.all([signIn(page, 'riya'), signIn(member, 'ayaan'), signIn(invited, 'mira')]);
        await page.getByRole('button', { name: /Weekend Club/ }).click();
        await page.getByTitle('Start group audio call').click();
        await page.getByRole('button', { name: 'Start audio call', exact: true }).click();
        await expect(invited.getByLabel('Join', { exact: true })).toBeVisible();
        await member.getByLabel('Join', { exact: true }).click();
        await expect.poll(() => member.locator('audio').first().evaluate(a => a.currentTime), {timeout: 10000}).toBeGreaterThan(.1);
        await expect(page.getByText(/2 in call/)).toBeVisible();
        await page.getByLabel('End call', { exact: true }).click();
        await expect(invited.getByLabel('Join', { exact: true })).toHaveCount(0);
        await expect(member.getByLabel('End call', { exact: true })).toHaveCount(0);
    } finally {
        await second.close();
        await third.close();
    }
});

test('drag and paste preview one file without sending or clearing a draft', async ({ page }) => {
    await signIn(page, 'ayaan');
    await page.setViewportSize({ width: 320, height: 680 });
    await page.getByRole('button', { name: /Weekend Club/ }).click();
    const composer = page.getByRole('textbox', { name: 'Message', exact: true });
    await composer.fill('Keep this caption');
    const transfer = await page.evaluateHandle(() => {
        const payload = new DataTransfer();
        payload.items.add(new File(['text'], 'notes.txt', { type: 'text/plain' }));
        return payload;
    });
    const history = page.getByRole('log');
    await history.dispatchEvent('dragover', { dataTransfer: transfer });
    await expect(page.getByText('Drop a file to preview')).toBeVisible();
    await history.dispatchEvent('drop', { dataTransfer: transfer });
    await expect(page.getByLabel('Attachment preview')).toContainText('notes.txt');
    await page.getByLabel('Remove attachment').click();
    await composer.evaluate((element, clipboardData) => element.dispatchEvent(new ClipboardEvent('paste', {
        clipboardData, bubbles: true, cancelable: true,
    })), transfer);
    await expect(page.getByLabel('Attachment preview')).toContainText('notes.txt');
    await page.getByLabel('Remove attachment').click();
    await expect(composer).toHaveValue('Keep this caption');
    await expect(history).not.toContainText('notes.txt');
});
