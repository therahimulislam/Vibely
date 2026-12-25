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
    await expect(page.locator('.welcome-toast')).toHaveCount(0);
    await page.mouse.move(1, 1);
    await page.screenshot({ path: `docs/screens/${name}.png`, animations: 'disabled' });
}

test('cold start shows the landing page and opens login without an incoming call', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /A little closer/ })).toBeVisible();
    await expect(page.getByRole('searchbox')).toHaveCount(0);
    await page.locator('header').getByRole('link', { name: 'Log in' }).click();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await expect(page.getByText(/Incoming (audio|video) call/)).toHaveCount(0);
    await capture(page, 'sign-in');
    await page.getByLabel('Email address').click();
    await expect(page.getByLabel('Email address')).toBeFocused();
});

test('sign-in and signup follow the lake without changing the saved chat theme', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await page.evaluate(() => localStorage.setItem('theme', 'light'));
    const night = page.getByRole('button', { name: 'Night view' });
    const checkAppearance = async theme => {
        await expect(page.locator('.auth-page')).toHaveCSS('color-scheme', theme);
        const illustration = page.locator('.auth-landscape:visible');
        const mahal = new URL(theme === 'dark' ? '/grove-night.svg' : '/grove.svg', page.url());
        await expect(illustration).toHaveCSS('background-image', `url("${mahal}")`, { pseudo: 'before' });
        await expect(page.getByRole('button', { name: /Switch to .* mode/ })).toHaveCount(0);
        expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('light');
    };
    await night.click();
    await page.locator('header').getByRole('link', { name: 'Log in' }).click();
    await checkAppearance('dark');
    await page.getByRole('link', { name: 'Create one' }).click();
    await expect(page.locator('#signup-password')).toBeVisible();
    await checkAppearance('dark');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await checkAppearance('dark');
    await page.getByRole('link', { name: 'Vibely home' }).click();
    await expect(night).toHaveAttribute('aria-pressed', 'true');
    await night.click();
    await page.getByRole('link', { name: 'Start chatting' }).click();
    await checkAppearance('light');
    await page.getByRole('link', { name: 'Sign in', exact: true }).click();
    await expect(page.locator('#login-password')).toBeVisible();
    await checkAppearance('light');
    await page.getByRole('link', { name: 'Vibely home' }).click();
    await night.click();
    await signIn(page, 'riya');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

async function signIn(page, username, chat = /Weekend Club/) {
    await page.goto('/login');
    await page.getByLabel('Email address').fill(username + '@example.com');
    await page.getByLabel('Password', { exact: true }).fill('local-fixture');
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    if (chat) await expect(page.getByRole('button', { name: chat })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Profile and settings for @' + username, exact: true })).toBeVisible();
}

test('mobile sign-in welcomes once and keeps the inbox interactive', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await signIn(page, 'riya');
    const welcome = page.locator('.welcome-toast');
    await expect(welcome).toHaveText('Welcome to Vibely');
    await expect(welcome).toBeInViewport({ ratio: 1 });
    await expect(welcome).toHaveCSS('pointer-events', 'none');
    await page.getByRole('button', { name: /Weekend Club/ }).click();
    await expect(page.getByRole('log')).toBeVisible();
    await expect(welcome).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('log')).toContainText('spare camera');
    await expect(welcome).toHaveCount(0);
});

test('resizing keeps the active group open, preserves its draft and supports dark mode', async ({ page }) => {
    await signIn(page, 'riya');
    await page.getByRole('button', { name: /Weekend Club/ }).click();
    const history = page.getByRole('log', { name: 'Message history' });
    await expect(history).toContainText('spare camera');
    await expect(page.locator('.welcome-toast')).toHaveCount(0);
    await capture(page, 'weekend-club');
    await page.getByTitle('Profile and settings').click();
    await page.getByRole('switch', { name: 'Dark mode' }).click();
    await page.getByLabel('Close profile').click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(history).toBeVisible();
    await expect(page.getByRole('searchbox')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Record a voice message' })).toBeInViewport();
    await capture(page, 'mobile-dark');
    await history.locator('.message-touch').filter({hasText:'Perfect, see you at Gate 3'}).getByTitle('Message details').click();
    const groupInfo = page.getByRole('dialog',{name:'Message details'});
    await expect(groupInfo.locator('.group-receipt h3')).toHaveText([/Seen.*of 5/, /Delivered.*of 5/]);
    await expect(groupInfo.getByRole('region',{name:'Seen'}).getByRole('listitem')).toHaveCount(5);
    await page.keyboard.press('Escape');
    const input = page.getByRole('textbox', { name: 'Message', exact: true });
    await input.fill('I can bring one');
    await expect(page.getByLabel('Send message', {exact:true})).toBeInViewport();
    const draft = () => page.evaluate(() => sessionStorage.getItem('vibely:drafts:v1'));
    await page.getByRole('button', { name: 'Back to chats' }).click();
    await expect.poll(draft).toBeTruthy();
    await page.reload();
    await page.getByRole('button', { name: /Weekend Club/ }).click();
    await expect(input).toHaveValue('I can bring one');
    const before = await draft();
    await input.fill('');
    await expect.poll(draft).not.toBe(before);
    await expect(page.getByLabel('Record a voice message')).toBeInViewport();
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
        await expect(peer.locator('.thread-identity')).toContainText('Weekend Club');
        await peer.getByLabel('Back to chats').click();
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
        await page.getByRole('button', { name: /Ira Kapoor.*Declined voice call/ }).click();
        await expect(page.getByRole('log').locator('.thread-call')).toContainText('Incoming · Declined');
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
    await expect(otherTab.getByRole('button', { name: 'Profile and settings for @tara' })).toBeVisible();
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

test('blocked sends stay in the sender history and remain searchable only there', async ({page, browser}) => {
    const peer = await browser.newPage({ viewport: {width: 390, height: 780} });
    try {
        const registered = p => p.waitForResponse(r => r.url().endsWith('/security/key') && r.ok() && r.request().method() === 'POST');
        await Promise.all([registered(page), registered(peer), signIn(page, 'ada', /Eli Fox/), signIn(peer, 'eli', /Ada West/)]);
        const button = (p, name) => p.getByRole('button', {name, exact: true});
        const openChat = (p, name) => p.locator('.chat-row').filter({hasText: name}).click();
        const inboxRow = page.locator('.chat-row').filter({hasText: 'Eli Fox'});
        await openChat(peer, 'Ada West');
        const sent = peer.getByRole('log');
        const received = page.getByRole('log');
        const send = async text => {
            const input = peer.getByRole('textbox', {name: 'Message', exact: true});
            await input.fill(text);
            const posted = peer.waitForResponse(r => /\/security\/letters\/[a-f0-9]{24}$/.test(r.url()) && r.request().method() === 'POST');
            await input.press('Enter');
            expect((await posted).status()).toBe(201);
            await expect(sent).toContainText(text);
        };
        await send('Meet me at the station');
        await expect(sent).not.toContainText('End-to-end encrypted');
        await expect(inboxRow).toContainText('Meet me at the station');
        await expect(inboxRow).not.toContainText('Encrypted message');
        await page.reload();
        await expect(inboxRow).toContainText('Meet me at the station');
        await expect(inboxRow.getByText('1', {exact:true})).toBeVisible();
        await openChat(page, 'Eli Fox');
        await expect(received).toContainText('Meet me at the station');
        await expect(received).not.toContainText('End-to-end encrypted');
        await button(page, 'Conversation options').click();
        await button(page, 'Block').click();
        await button(page.getByRole('dialog'), 'Block').click();
        await expect(page.getByText(/You blocked this account/)).toBeVisible();
        await send('Meet me by the fountain');
        const chooser = peer.waitForEvent('filechooser');
        await peer.getByTitle('Attach file').click();
        await button(peer, 'Document').click();
        await (await chooser).setFiles({name:'directions.txt',mimeType:'text/plain',buffer:Buffer.from('North entrance')});
        await button(peer, 'Send message').click();
        await expect(sent).toContainText('directions.txt');
        await expect(received).not.toContainText('fountain');
        await expect(received).not.toContainText('directions.txt');
        await peer.reload();
        await expect(sent).toContainText('directions.txt');
        await peer.getByLabel('Back to chats').click();
        await expect(peer.locator('.chat-row').filter({hasText: 'Ada West'})).toContainText('directions.txt');
        await expect(inboxRow).toContainText('Meet me at the station');
        await openChat(peer, 'Ada West');
        await expect(sent).toContainText('fountain');
        await expect(peer.locator('.thread')).not.toContainText(/blocked/i);
        await expect(peer.getByRole('textbox', {name:'Message', exact:true})).toBeVisible();
        const networkSearch = [];
        peer.on('request', r => { if (r.url().includes('/search')) networkSearch.push(r.url()); });
        await button(peer, 'Search conversation').click();
        const search = peer.getByRole('searchbox', {name:'Search messages'});
        await expect(search).toBeFocused();
        await button(peer, 'Files').click();
        await expect(peer.locator('.search-hits')).toContainText('directions.txt');
        await button(peer, 'Clear search').click();
        await search.fill('Meet me');
        await expect(peer.locator('.search-hits mark')).toHaveCount(2);
        await button(peer, 'Next match').click();
        await expect(peer.locator('.search-hits [aria-current=true]')).toContainText('station');
        await search.press('ArrowUp');
        await search.press('Enter');
        await expect(peer.locator('.jump-highlight')).toContainText('fountain');
        expect(networkSearch).toEqual([]);
        await page.reload();
        await openChat(page, 'Eli Fox');
        await expect(received).toContainText('station');
        await expect(received).not.toContainText('fountain');
        await button(page, 'Unblock').click();
        await button(page.getByRole('dialog'), 'Unblock').click();
        await expect(page.getByText(/You blocked this account/)).toHaveCount(0);
        await send('Meet me at the cafe');
        await expect(received).toContainText('cafe');
        await expect(inboxRow).toContainText('Meet me at the cafe');
        await expect(received).not.toContainText('fountain');
        await expect(received).not.toContainText('directions.txt');
    } finally {
        await peer.close();
    }
});

test('mentions and keyboard search keep the surrounding conversation visible', async ({ page, browser }) => {
    await Promise.all([signIn(page, 'ayaan'), ...['riya','mira','ira','kabir','tara'].map(name => enrollRecipient(browser, name))]);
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
    await expect(page.locator('.search-filters button').last()).toBeInViewport({ratio:1});
    await page.keyboard.press('Escape');
    await expect(search).toHaveCount(0);
    await expect(page.getByRole('button', {name: 'Search conversation'})).toBeVisible();
});

test('composer switches actions and previews camera photos without sending', async ({page}) => {
    await signIn(page,'riya');
    await page.getByRole('button',{name:/Weekend Club/}).click();
    const field = page.getByRole('textbox',{name:'Message',exact:true});
    const button = name => page.getByRole('button',{name,exact:true});
    const bar = page.locator('.composer-bar');
    for (const width of [1280, 768, 320, 390]) {
        await page.setViewportSize({width,height:800});
        await expect(bar).toBeInViewport({ratio:1});
        await expect(button('Record a voice message')).toBeInViewport({ratio:1});
        const boxes = await Promise.all([button('Emoji'),field,button('Attach file'),button('Open camera'),
            button('Record a voice message')].map(el=>el.boundingBox()));
        boxes.slice(1).forEach((box,i)=>expect(box.x).toBeGreaterThanOrEqual(boxes[i].x+boxes[i].width-1));
    }
    await expect(button('Send message')).toHaveCount(0);
    await field.fill('A double\nline caption');
    await expect(button('Send message')).toBeVisible();
    await expect(button('Record a voice message')).toHaveCount(0);

    await button('Attach file').click();
    await expect(button('Voice note')).toBeInViewport();
    await expect(page.getByRole('group',{name:'Share and create'})).toBeInViewport({ratio:1});

    await page.keyboard.press('Escape');
    await button('Open camera').click();
    const preview = page.getByRole('dialog',{name:'Camera'}).locator('video');
    await expect(button('Take photo')).toBeEnabled();
    const stream = await preview.evaluateHandle(video=>video.srcObject);
    expect(await stream.evaluate(s=>s.getAudioTracks().length)).toBe(0);
    await button('Switch camera').click();
    await expect.poll(()=>stream.evaluate(s=>s.active)).toBe(false);
    await expect(button('Take photo')).toBeEnabled();
    const second = await preview.evaluateHandle(video=>video.srcObject);
    await button('Take photo').click();
    await expect.poll(()=>second.evaluate(s=>s.active)).toBe(false);
    await expect(page.getByLabel('Attachment preview')).toContainText('Photo.jpg');
    await expect(field).toHaveValue('A double\nline caption');
    await expect(page.getByRole('log')).not.toContainText('line caption');
    await button('Remove attachment').click();
    await field.fill('');
    await expect(button('Record a voice message')).toBeEnabled();
    await button('Open camera').click();
    await expect(button('Take photo')).toBeEnabled();
    const third = await preview.evaluateHandle(video=>video.srcObject);
    await page.keyboard.press('Escape');
    await expect.poll(()=>third.evaluate(s=>s.active)).toBe(false);
    await expect(page.getByLabel('Attachment preview')).toHaveCount(0);
});

test('camera access denied leaves the gallery and the draft available', async ({page}) => {
    await signIn(page, 'riya');
    await page.getByRole('button', {name:/Weekend Club/}).click();
    await page.evaluate(() => {
        navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Denied','NotAllowedError'); };
    });
    const field = page.getByRole('textbox',{name:'Message', exact:true});
    await field.fill('Keep my draft');
    await page.getByLabel('Open camera',{exact:true}).click();
    await expect(page.getByText(/Allow camera access in your browser/)).toBeVisible();
    await expect(page.getByLabel('Take photo')).toBeDisabled();
    const chooser = page.waitForEvent('filechooser');
    await page.getByLabel('Choose from gallery').click();
    await (await chooser).setFiles('client/public/icons/vibely.svg');
    await expect(page.getByLabel('Attachment preview')).toContainText('vibely.svg');
    await expect(field).toHaveValue('Keep my draft');
});

// These flows send encrypted content. Provision the other participant's key
// through a normal sign-in before exercising the sender's composer.
async function enrollRecipient(browser, username) {
    const peer = await browser.newPage();
    try {
        await Promise.all([
            peer.waitForResponse(r=>r.url().endsWith('/security/key') && r.request().method()==='POST' && r.ok()),
            signIn(peer, username),
        ]);
    } finally { await peer.close(); }
}

test('recording can be paused, discarded, previewed, sent and played in the thread', async ({ page, browser }) => {
    await Promise.all([signIn(page, 'riya'), enrollRecipient(browser, 'mira')]);
    await page.getByRole('button', { name: /Mira Shah/ }).click();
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
    let posts = 0;
    page.on('request', req => {
        if (req.method()==='POST' && /\/security\/letters\/[^/]+$/.test(req.url())) posts++;
    });
    await page.route('**/security/keys/*', async route => {
        const response = await route.fetch();
        const {members} = await response.json();
        const owner = members.find(m=>m.username==='riya');
        const contact = members.find(m=>m.username==='mira');
        await page.evaluate(slot=>localStorage.setItem(slot,'0'.repeat(64)), 'vibely:verified:'+owner.id+':'+contact.id);
        await route.fulfill({response});
    }, {times:1});
    await button('Send message').click();
    await button('Verify keys').click();
    const review = page.getByRole('dialog',{name:'Verify encryption keys'});
    await expect(review).toContainText('Mira Shah');
    await expect(button('Trust verified keys')).toBeDisabled();
    await review.getByLabel('Fingerprint matches').check();
    await button('Trust verified keys').click();
    await expect(review).toHaveCount(0);
    await expect(page.getByLabel('Attachment preview')).toBeVisible();
    expect(posts).toBe(0);
    await button('Send message').click();
    const sent = page.getByRole('log').locator('.voice-player').last();
    await expect(sent.locator('.wave-bars > i')).toHaveCount(48);
    expect(posts).toBe(1);
    await sent.getByLabel('Play voice note').click();
    await expect.poll(() => sent.locator('audio').evaluate(a => a.currentTime)).toBeGreaterThan(0.15);
    await sent.getByLabel('Pause voice note').click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(sent).toBeInViewport();
    await capture(page, 'voice-note');
    await page.getByLabel('Back to chats').click();
    await page.getByRole('button', { name: /Mira Shah/ }).click();
    await expect.poll(() => sent.locator('audio').evaluate(a => a.currentTime)).toBeGreaterThan(0.1);
    // Reload to verify the waveform also comes from the encrypted attachment.
    await page.reload();
    await expect(page.locator('.thread-identity')).toContainText('Mira Shah');
    await expect(sent.locator('.wave-bars > i')).toHaveCount(48);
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
        await signIn(page, 'cleo',/Nico Dale/);
        await signIn(peer, 'nico',/Cleo Rose/);
        await page.getByRole('button', { name: /Nico Dale.*tickets/ }).click();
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
        await expect(page.getByLabel('Connection quality')).toContainText('Direct', {timeout:10000});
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
        const log = page.getByRole('log').locator('.thread-call');
        await expect(log).toContainText(/Outgoing · .*sec/);
        const callerRow = peer.locator('.chat-row').filter({hasText:'Cleo Rose'});
        const peerRow = page.locator('.chat-row').filter({hasText:'Nico Dale'});
        await expect(callerRow).toContainText('Incoming voice call');
        await expect(peerRow).toContainText('Outgoing voice call');
        await callerRow.click();
        const incoming = peer.getByRole('log').locator('.thread-call');
        await expect(incoming).toContainText(/Incoming · .*sec/);
        await page.getByRole('button', {name: 'Calls', exact: true}).click();
        const calls = page.getByRole('region',{name:'Call history'});
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(calls).toContainText('Nico Dale');
        await expect(calls).toContainText('sec');
        await calls.getByText('Missed',{exact:true}).click();
        await expect(calls.getByLabel('Call Nico Dale again')).toHaveCount(0);
        await calls.getByText('All',{exact:true}).click();
        await calls.getByLabel('Search calls').fill('xyz123');
        await expect(calls.getByText('No matching calls')).toBeVisible();
        await calls.getByLabel('Search calls').fill('');
        await calls.getByText('All',{exact:true}).click();
        await capture(page,'recent-calls');
        await log.getByTitle('Call again').click();
        await expect(setup.getByText('Start audio call')).toBeEnabled();
        await setup.getByLabel('Close',{exact:true}).click();
        await calls.getByLabel('Call Nico Dale again').first().click();
        await expect(setup.getByText('Start audio call')).toBeEnabled();
        await setup.getByLabel('Close',{exact:true}).click();
        await calls.getByLabel('Remove call with Nico Dale').first().click();
        await page.getByRole('button',{name:'Remove',exact:true}).click();
        await expect(calls.getByLabel('Call Nico Dale again')).toHaveCount(0);
        await expect(log).toHaveCount(0);
        await expect(incoming).toHaveCount(1);
        await page.getByRole('navigation',{name:'Filter chats'}).getByText('All',{exact:true}).click();
        await expect(peerRow).toContainText('tickets');
        await peer.reload();
        await expect(callerRow).toContainText('Incoming voice call');
        await callerRow.click();
        await expect(incoming).toHaveCount(1);
        const input = peer.getByRole('textbox', { name:'Message', exact:true });
        await input.fill('Thanks for calling');
        await input.press('Enter');
        await expect(callerRow).toContainText('Thanks for calling');
        await expect(page.getByRole('log')).toContainText('Thanks for calling');
        await expect(incoming).toHaveCount(1);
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

test('a private draft survives reload only in this tab without uploading its text', async ({ page }) => {
    await signIn(page, 'riya');
    const chat = page.getByRole('button', { name: /Tara Roy/ });
    await chat.click();
    const composer = page.getByRole('textbox', { name: 'Message', exact: true });
    const draftWrites = [];
    page.on('request', req => {
        if (req.url().endsWith('/users/chat-draft')) draftWrites.push(req.method());
    });
    const privateDraft = 'Meet at the library tomorrow';
    await composer.fill(privateDraft);
    const encrypted = () => page.evaluate(() => sessionStorage.getItem('vibely:drafts:v1'));
    await expect.poll(encrypted).toBeTruthy();
    expect(await encrypted()).not.toContain(privateDraft);
    await page.reload();
    await expect(page.locator('.thread-identity')).toContainText('Tara Roy');
    await expect(composer).toHaveValue(privateDraft);
    const stored = await encrypted();
    await composer.fill('');
    await expect.poll(encrypted).not.toBe(stored);
    expect(draftWrites).toEqual([]);
});

test('touch reply ignores vertical scrolling and links back to the source at 320 px', async ({ page, browser }) => {
    await Promise.all([signIn(page, 'riya'), enrollRecipient(browser, 'ayaan')]);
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
    await expect(page.getByLabel('Record a voice message')).toBeInViewport();
});

test('voice upgrade requires acceptance and both cameras, then either participant can return to audio',async({page,browser})=>{
    test.setTimeout(50000);
    const peer=await browser.newPage({viewport:{width:360,height:740}});
    const button=(p,name)=>p.getByRole('button',{name,exact:true});
    try {
        await Promise.all([signIn(page,'riya'),signIn(peer,'kabir')]);
        await page.getByRole('button',{name:/Kabir Bose/}).click();
        await page.getByTitle('Audio call',{exact:true}).click();
        await button(page,'Start audio call').click();
        await button(peer,'Accept').click();
        for (const p of [page,peer]) {
            await expect(button(p,'Switch to video')).toBeEnabled();
            await p.evaluate(()=>{
                const media=navigator.mediaDevices, open=media.getUserMedia.bind(media);
                window.cameras=[];
                media.getUserMedia=async constraints=>{
                    if (window.denyVideo && constraints.video) throw new DOMException('Denied','NotAllowedError');
                    const stream=await open(constraints);
                    window.cameras.push(...stream.getVideoTracks());
                    return stream;
                };
            });
        }
        await button(page,'Switch to video').click();
        await expect(button(peer,'Accept video')).toBeVisible();
        for (const p of [page,peer]) expect(await p.evaluate(()=>window.cameras.length)).toBe(0);
        await button(peer,'Decline').click();
        await expect(button(page,'Switch to video')).toBeEnabled();
        await button(page,'Switch to video').click();
        await expect(button(peer,'Accept video')).toBeVisible();
        await page.getByRole('dialog',{name:'Video request'}).getByText('Cancel').click();
        await expect(button(peer,'Accept video')).toHaveCount(0);
        await peer.evaluate(()=>{window.denyVideo=true;});
        await button(page,'Switch to video').click();
        await button(peer,'Accept video').click();
        await expect(button(page,'Switch to video')).toBeEnabled();
        await peer.evaluate(()=>{window.denyVideo=false;});
        for (const [a,b] of [[peer,page],[page,peer]]) {
            await button(a,'Switch to video').click();
            await button(b,'Accept video').click();
            for (const p of [page,peer]) {
                await expect.poll(()=>p.locator('.vc-stage video').evaluateAll(els=>els.filter(v=>v.videoWidth>0).length)).toBe(2);
            }
            await button(b,'Switch to audio').click();
            for (const p of [page,peer]) {
                await expect(button(p,'Switch to video')).toBeEnabled();
                await expect(p.locator('.vc-stage video')).toHaveCount(0);
                expect(await p.evaluate(()=>window.cameras.every(track=>track.readyState==='ended'))).toBe(true);
                expect(await p.locator('audio').first().evaluate(el=>el.srcObject.getAudioTracks()[0].readyState)).toBe('live');
            }
        }
        await button(page,'End call').click();
    } finally {await peer.close();}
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
        const touch = await page.context().newCDPSession(page);
        const pinch = (type, xs) => touch.send('Input.dispatchTouchEvent', {
            type, touchPoints: xs.map((x,id)=>({x,y:340,id}))
        });
        await pinch('touchStart',[140,220]);
        await pinch('touchMove',[100,260]);
        await pinch('touchEnd',[]);
        await expect(page.getByLabel('Reset zoom')).toHaveText('200%');
        await expect(peer.getByLabel('Reset zoom')).toHaveCount(0);
        await page.getByLabel('Reset zoom').click();
        await expect(page.locator('.vc-tile video')).toHaveCSS('transform','none');
        await touch.detach();
        await page.getByLabel('Minimize call').click();
        const mini=page.getByRole('region',{name:'Minimized video call'});
        const picture=mini.locator('video');
        await expect.poll(()=>picture.evaluate(v=>v.currentTime)).toBeGreaterThan(.1);
        const original=(await mini.boundingBox()).width;
        await mini.getByLabel('Enlarge video').click();
        expect((await mini.boundingBox()).width).toBeGreaterThan(original);
        await mini.getByLabel('Shrink video').click();
        await mini.getByLabel('Mute',{exact:true}).click();
        await mini.getByLabel('Unmute',{exact:true}).click();
        await mini.getByLabel('Move call with arrow keys').press('ArrowLeft');
        for (const [width,height] of [[320,680],[667,320],[1280,800]]) {
            await page.setViewportSize({width,height});
            await expect(mini).toBeInViewport({ratio:1});
            await expect.poll(()=>mini.evaluate(el=>{
                const rect=el.querySelector('video').getBoundingClientRect();
                return rect.height>0 && [...el.querySelectorAll('button')].every(button=>{
                    const box=button.getBoundingClientRect();
                    return box.bottom<=rect.top || box.top>=rect.bottom;
                });
            })).toBe(true);
        }
        await mini.getByLabel('Restore call').click();
        await expect.poll(()=>page.locator('.vc-stage video').first().evaluate(v=>v.videoWidth)).toBeGreaterThan(0);
        const dock = page.getByRole('group',{name:'Call controls'});
        await expect(dock.getByRole('button')).toHaveCount(6);
        for (const [width,height] of [[320,680],[667,320],[1280,800],[360,740]]) {
            await page.setViewportSize({width,height});
            await expect(dock).toBeInViewport({ratio:1});
            await expect(dock.getByLabel('End call',{exact:true})).toBeInViewport({ratio:1});
            await expect(dock.getByLabel('Mute',{exact:true})).toBeInViewport({ratio:1});
        }
        await page.getByLabel('Cam off').click();
        await expect(peer.locator('video')).toHaveCount(1);
        await page.getByLabel('Cam on').click();
        await expect(peer.locator('video')).toHaveCount(2);
        await expect.poll(() => remote.evaluate(v => v.videoWidth)).toBeGreaterThan(0);
        const camera = () => page.locator('video').last().evaluate(v=>v.srcObject.getVideoTracks()[0].getSettings());
        const firstCamera = await camera();
        expect(firstCamera.width).toBeGreaterThanOrEqual(1280);
        await page.getByLabel('Flip',{exact:true}).click();
        const lenses = page.locator('.vc-panel .vc-row');
        await expect(lenses).toHaveCount(3);
        const ids = await page.evaluate(async()=> (await navigator.mediaDevices.enumerateDevices())
            .filter(d=>d.kind==='videoinput').map(d=>d.deviceId));
        await lenses.last().click();
        await expect.poll(async() => (await camera()).deviceId).toEqual(ids[2]);
        await page.getByLabel('Flip',{exact:true}).click();
        await lenses.nth(1).click();
        await expect.poll(async() => (await camera()).deviceId).toEqual(ids[1]);
        await page.getByLabel('Effects', {exact:true}).click();
        for (const name of ['Warm','Lagoon','Natural']) {
            const choice = page.getByRole('button',{name,exact:true});
            await choice.click();
            await expect(choice).toHaveAttribute('aria-pressed','true',{timeout:10000});
            await expect.poll(() => remote.evaluate(v => v.videoWidth)).toBeGreaterThan(0);
        }
        await page.getByLabel('Close panel').click();
        const stream = await page.locator('video').last().evaluateHandle(v => v.srcObject);
        await page.getByLabel('End call', { exact: true }).click();
        await expect.poll(() => stream.evaluate(s => s.getTracks().every(t => t.readyState === 'ended'))).toBe(true);
        await expect(peer.locator('video')).toHaveCount(0);
        const entry = page.getByRole('log').locator('.thread-call');
        await expect(entry).toContainText(/video call.*Outgoing · .*sec/i);
        await expect(entry).toBeInViewport({ratio:1});
    } finally {
        await context.close();
    }
});

test('video call expands from two to three without interrupting the original streams',async({page,browser})=>{
    test.setTimeout(55000);
    const peer=await browser.newPage();
    const guest=await browser.newPage();
    try {
        await Promise.all([signIn(page,'riya'),signIn(peer,'tara'),signIn(guest,'mira')]);
        await page.setViewportSize({width:375,height:812});
        await page.getByRole('button',{name:/Tara Roy/}).click();
        await page.getByTitle('Video call',{exact:true}).click();
        await page.getByRole('button',{name:'Start video call'}).click();
        await peer.getByRole('button',{name:'Accept',exact:true}).click();
        const stage=page.locator('.vc-stage');
        await expect(stage.locator('.vc-tile video')).toBeVisible();
        await expect.poll(()=>stage.evaluate(el=>el.offsetHeight===innerHeight)).toBe(true);
        await stage.click();
        await expect(page.locator('.vc-room')).toHaveAttribute('data-quiet','true');
        await stage.click();
        await page.getByRole('button',{name:'Add people'}).click();
        await page.getByLabel('Search people to invite').fill('Mira');
        await page.locator('.vc-row').filter({hasText:'Mira Shah'}).click();
        await guest.getByRole('button',{name:'Join',exact:true}).click();
        await page.getByLabel('Close panel').click();
        for (const view of [page,peer,guest]) {
            await expect.poll(()=>view.locator('.vc-grid video').evaluateAll(v=>v.filter(el=>el.videoWidth>0).length),
                {timeout:12000}).toBe(3);
        }
        const [first,second,last] = await stage.locator('.vc-tile').evaluateAll(tiles=>tiles.map(t=>t.getBoundingClientRect().toJSON()));
        expect(first.top).toBe(second.top);
        expect(last.left).toBe(first.left);
        expect(last.right).toBe(second.right);
        await stage.getByLabel('Focus on Tara Roy').click();
        await stage.getByLabel('Zoom in').click();
        await expect(stage.getByLabel('Reset zoom')).toHaveText('150%');
        await stage.getByText('Show grid').click();
        await expect(stage.getByLabel('Reset zoom')).toHaveCount(0);
        await page.keyboard.press('Shift');
        await page.getByLabel('Minimize call').click();
        const mini=page.locator('.mini-video');
        await expect.poll(()=>mini.locator('video').evaluate(v=>v.videoWidth)).toBeGreaterThan(0);
        const grip=await mini.locator('.mini-video-grip').boundingBox();
        await page.mouse.move(grip.x+20,grip.y+20);
        await page.mouse.down();
        await page.mouse.move(grip.x-80,grip.y+90);
        await page.mouse.up();
        expect((await mini.boundingBox()).y).toBeGreaterThan(grip.y+50);
        await guest.keyboard.press('Shift');
        await guest.getByLabel('End call',{exact:true}).click();
        await expect(mini).toContainText('2 in call');
        await mini.getByLabel('Restore call').click();
        await expect(stage.locator('video')).toHaveCount(2);
        await page.keyboard.press('Shift');
        await page.getByLabel('End call',{exact:true}).click();
        await expect(peer.locator('.vc-room')).toHaveCount(0);
    } finally {
        await peer.close();
        await guest.close();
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
        await expect(page.getByRole('log').locator('.thread-call')).toContainText(/Group voice call.*Outgoing · .*sec/);
        await invited.getByRole('button', {name:/Weekend Club.*Missed voice call/}).click();
        await expect(invited.getByRole('log').locator('.thread-call')).toContainText('Incoming · Missed');
    } finally {
        await second.close();
        await third.close();
    }
});

test('mobile file access failure allows reselecting the same photo and sending its saved copy', async ({page, browser}) => {
    await page.setViewportSize({width: 360, height: 740});
    await Promise.all([signIn(page,'riya'),enrollRecipient(browser,'mira')]);
    await page.getByRole('button',{name:/Mira Shah/}).click();
    const input = page.getByRole('textbox',{name:'Message',exact:true});
    const caption = 'Photo from my phone';
    await input.fill(caption);
    // A mobile provider denies both reads initially. On the second selection
    // it grants access only while the file is still selected in the picker.
    await page.evaluate(() => {
        const read = File.prototype.arrayBuffer;
        const fallback = FileReader.prototype.readAsArrayBuffer;
        let selected, attempts = 0;
        document.addEventListener('change', e => {
            if (e.target.type !== 'file') return;
            selected = e.target;
            attempts++;
        },true);
        const unavailable = file => file.name === 'phone.png' &&
            (attempts < 2 || (file === window.originalSelection && !selected.files.length));
        File.prototype.arrayBuffer = async function () {
            if (selected?.files[0] === this) {
                window.originalSelection = this;
                await new Promise(resolve => setTimeout(resolve, 50));
            }
            if (unavailable(this)) throw new DOMException('Permission lost','NotReadableError');
            return read.call(this);
        };
        FileReader.prototype.readAsArrayBuffer = function (file) {
            if (unavailable(file)) throw new DOMException('Permission lost','NotReadableError');
            return fallback.call(this,file);
        };
    });
    const file = {name:'phone.png',mimeType:'image/png',buffer:await readFile('docs/screens/sign-in.png')};
    const choose = async name => {
        const event = page.waitForEvent('filechooser');
        await page.getByRole('button',{name,exact:true}).click();
        await (await event).setFiles(file);
    };
    await page.getByTitle('Attach file').click();
    await choose('Gallery');
    await expect(page.getByRole('alert')).toContainText('Can’t read this file');
    await expect(page.getByLabel('Send message')).toBeDisabled();
    await expect(input).toHaveValue(caption);
    await expect(page.getByAltText('Photo preview')).toHaveCount(0);
    await choose('Choose again');
    await expect.poll(() => page.getByAltText('Photo preview').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await expect(input).toHaveValue(caption);
    await page.getByLabel('Send message').click();
    const history = page.getByRole('log');
    await expect(history.getByLabel('Open photo')).toBeVisible();
    await expect(history.getByText(caption,{exact:true})).toBeVisible();
    await expect(history).not.toContainText('phone.png');
    await expect(history.locator('.encrypted-meta')).toHaveCount(0);
    await capture(page,'mobile-photo-caption');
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

test('group planning keeps review private and reconfirms changes across two devices', async ({ page, browser, baseURL }) => {
    const mobile = await browser.newContext({ baseURL, viewport: {width:390, height:844} });
    const peer = await mobile.newPage();
    const btn = (scope, name) => scope.getByRole('button', {name, exact:true});
    await page.setViewportSize({ width: 1366, height: 950 });
    const recap = page.getByRole('dialog');
    const sheet = peer.getByRole('dialog');
    const seen = [];
    page.on('request', req => { if (req.url().endsWith('/messages/seen')) seen.push(req); });
    try {
        await signIn(page, 'riya');
        await btn(page, 'Catch up').click();
        await expect(recap.getByText('Confirm again')).toBeVisible();
        await expect(recap.locator('.plan-card del')).toContainText('7:00 AM');
        await expect(recap.getByText(/spare camera/)).toBeVisible();
        await expect(recap.getByText('Time changed', {exact:false})).toBeVisible();
        await capture(page, 'catch-up');
        await btn(recap,'View message').click();
        await expect(recap.locator('article[aria-current=true]')).toContainText('spare camera');
        await btn(recap,'Back').click();
        await btn(recap,'Mark changes reviewed').click();
        await expect(recap.getByText('Changes reviewed')).toBeVisible();
        await btn(recap, 'Going').click();
        await expect(recap.getByText('Confirm again')).toHaveCount(0);
        await btn(recap,'Plan').click();
        await expect(btn(recap,'Going')).toHaveAttribute('aria-pressed','true');
        await recap.getByRole('switch', {name:'Follow this plan'}).click();
        await expect(recap.getByRole('switch')).toHaveAttribute('aria-checked','true');
        await recap.getByLabel('Remind me').selectOption('30');
        await expect(recap.getByLabel('Remind me')).toHaveValue('30');
        expect(seen).toHaveLength(0);

        // Editing an encrypted plan requires a key for every member of Weekend Club.
        await Promise.all(['ayaan','ira','kabir','tara'].map(async username => {
            const device = await browser.newPage();
            try {
                const ready = device.waitForResponse(r=>r.url().endsWith('/security/key') && r.ok() && r.request().method()==='POST');
                await signIn(device,username);
                await ready;
            } finally { await device.close(); }
        }));
        await signIn(peer, 'mira');
        await peer.getByRole('button', {name:/Weekend Club/}).click();
        await btn(peer,'Group plan').click();
        await expect(sheet.getByText('Going · 4', {exact:true})).toBeVisible();
        await capture(peer, 'group-plan');
        await btn(sheet, 'Edit plan').click();
        await sheet.getByLabel('Meeting point').fill('Lodhi Garden, Gate 4');
        await btn(sheet, 'Save changes').click();
        await expect(recap.getByText('Confirm again')).toBeVisible();
        await expect(recap.locator('.plan-card del')).toHaveText('Gate 3, Lodhi Garden');
        await expect(recap.getByText('Going · 0', {exact:true})).toBeVisible();
        await expect(page.getByText(/A plan you follow has changed/)).toBeVisible();
        await expect(recap.getByLabel('Remind me')).toHaveValue('0');
        await btn(recap,'Maybe').click();
        await expect(sheet.getByText('Maybe · 1', {exact:true})).toBeVisible();
        await btn(recap, 'Decisions').click();
        await btn(recap,'Reopen').click();
        await btn(recap,'Resolve').click();
        await recap.getByRole('textbox').fill('Meet at Gate 4');
        await btn(recap,'Save decision').click();
        await btn(recap,'History').click();
        await expect(recap.getByText('Reopened')).toBeVisible();
        await expect(recap.getByText('Meet at Gate 4')).toBeVisible();
        await btn(recap,'Close planning').click();
        await btn(sheet,'Complete plan').click();
        await btn(sheet,'Mark complete').click();
        await expect(btn(sheet,'Make a plan')).toBeVisible();
        await btn(sheet,'Close planning').click();
        await peer.getByRole('log').getByText(/Morning everyone/).click({button:'right'});
        await btn(peer,'Make a plan').click();
        await expect(sheet.getByLabel('Plan name')).toHaveValue('');
        await sheet.getByLabel('Plan name').fill('Photo exhibition');
        await btn(sheet,'Post plan').click();
        await expect(sheet.getByText('Photo exhibition')).toBeVisible();
        await btn(sheet,'Source').click();
        await expect(sheet.locator('article[aria-current=true]')).toContainText('Morning everyone');
        await btn(sheet,'Back').click();
        await btn(sheet,'Cancel plan').click();
        await btn(sheet,'Yes, cancel plan').click();
        await expect(btn(sheet,'Make a plan')).toBeVisible();
    } finally { await mobile.close(); }
});

test('group admin can opt out and restore planning without changing the conversation', async ({ page }) => {
    await signIn(page, 'riya');
    await page.getByRole('button',{name:/Weekend Club/}).click();
    const button = name => page.getByRole('button', {name, exact:true});
    await button('Conversation options').click();
    await button('Planning settings').click();
    await button('Turn off planning').click();
    await expect(button('Group plan')).toHaveCount(0);
    await button('Conversation options').click();
    await button('Enable planning').click();
    await button('Enable group planning').click();
    await expect(page.getByRole('heading',{ name:'Group plan' })).toBeVisible();
    await button('Close planning').click();
    await expect(button('Group plan')).toBeVisible();
});

test('a poll choice needs confirmation, offline RSVPs stay unsent and muted plan updates stay quiet', async ({ page, request }) => {
    const host = await fixtureLogin(request, 'mira');
    const member = await fixtureLogin(request, 'riya');
    const headers = {Authorization:'Bearer ' + host.accessToken};
    const post = async (path, data) => {
        const response = await request.post(fixture + '/api/' + path, { headers, data });
        expect(response.ok()).toBeTruthy();
        return response.json();
    };
    const {chats} = await (await request.get(fixture + '/api/chats',{headers})).json();
    const participants = chats.find(chat => chat.groupName === 'Weekend Club').participants
        .filter(person => ['riya','ayaan'].includes(person.username)).map(person => person._id);
    const {chat} = await post('chats/group', {name:'Art walk',participants});
    const endpoint = 'planning/' + chat._id;
    await post(endpoint,{action:'enable'});
    const details = { title:'Museum tour', startsAt:new Date(Date.now()+86400000).toISOString(), timeZone:'UTC' };
    const {plan} = await post(endpoint, {action:'create', ...details});
    await post('messages/poll',{chatId:chat._id, question:'Which exhibition?', options:['Watercolours', 'Photography']});
    expect((await request.put(fixture + '/api/users/chat-notifications', {
        headers:{Authorization:'Bearer ' + member.accessToken},
        data:{chatId:chat._id, mutedUntil:details.startsAt},
    })).ok()).toBeTruthy();

    await signIn(page,'riya');
    await page.setViewportSize({width:320, height:680});
    await page.getByRole('button', {name:/Art walk/}).click();
    await page.getByRole('log').getByText('Which exhibition?').click({button:'right'});
    await page.getByRole('button', {name:'Record decision'}).click();
    const sheet = page.getByRole('dialog');
    const button = name => sheet.getByRole('button', {name, exact:true});
    await expect(sheet.getByRole('textbox')).toHaveValue('');
    await button('Watercolours').click();
    await expect(sheet.getByRole('textbox')).toHaveValue('Watercolours');
    await button('Record decision').click();
    await expect(sheet.getByRole('heading',{name:'Watercolours'})).toBeVisible();
    await button('Plan').click();
    await sheet.getByRole('switch').click();
    await expect(sheet.getByRole('switch')).toHaveAttribute('aria-checked','true');
    await page.context().setOffline(true);
    await button('Going').click();
    await expect(sheet.getByRole('alert')).toContainText('offline');
    await page.context().setOffline(false);
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true);
    await button('Maybe').click();
    await expect(button('Maybe')).toHaveAttribute('aria-pressed', 'true');
    const updated = await post(endpoint, {...details,action:'edit',id:plan.id,revision:1,location:'South entrance'});
    expect(updated.plan.responses[member.user._id].choice).toBe('maybe');
    await expect(sheet.getByText('Confirm again')).toBeVisible();
    await expect(sheet.getByText('South entrance')).toBeVisible();
    await expect(page.getByText(/A plan you follow has changed/)).toHaveCount(0);
    expect(await sheet.evaluate(el => el.querySelector('.plan-scroll').scrollWidth <= el.clientWidth)).toBe(true);
});

test('organizers must review a newer plan before replacing it from the message menu', async ({page, request}) => {
    const host = await fixtureLogin(request,'mira');
    const headers = {Authorization:'Bearer ' + host.accessToken};
    const {chats} = await (await request.get(fixture + '/api/chats',{headers})).json();
    const group = chats.find(chat => chat.groupName === 'Weekend Club');
    const endpoint = fixture + '/api/planning/' + group._id;
    const {plan: current} = await (await request.get(endpoint,{headers})).json();
    const data = {action:'create',title:'Evening walk',startsAt:new Date(Date.now()+86400000).toISOString(),timeZone:'UTC'};
    const plan = current || (await (await request.post(endpoint,{headers,data})).json()).plan;
    await signIn(page,'mira');
    await page.getByRole('button',{name:/Weekend Club/}).click();
    await expect(page.getByRole('log').getByLabel('Active plan')).toBeVisible();
    await page.getByTitle('Planning actions').first().press('Enter');
    await page.getByRole('button',{name:'Update plan',exact:true}).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('Plan name').fill('Unsaved idea');
    const edit = {...data, action:'edit', title:'Late walk by the lake', id:plan.id, revision:plan.revision};
    expect((await request.post(endpoint,{headers,data:edit})).ok()).toBeTruthy();
    await expect(sheet.getByRole('alert')).toContainText('Late walk by the lake');
    await expect(sheet.getByLabel('Plan name')).toHaveValue('Unsaved idea');
    await expect(sheet.getByRole('button',{name:'Save changes'})).toBeDisabled();
    await sheet.getByRole('button',{name:'Review latest version'}).click();
    await expect(sheet.getByText('Late walk by the lake')).toBeVisible();
});

test('automatic keys survive a lost enrollment response, verify both fingerprints and recover on a fresh device', async ({page,browser,baseURL}) => {
    test.setTimeout(60000);
    const other = await browser.newContext({baseURL, viewport:{width:390,height:844}});
    const replacement = await browser.newContext({baseURL});
    const peer = await other.newPage();
    await page.setViewportSize({width:1280,height:940});
    const password = 'fixture-only recovery phrase';
    const dialog = p => p.getByRole('dialog');
    const button = (p,name) => p.getByRole('button',{name,exact:true});
    const settings = async p => {
        await p.getByTitle('Profile and settings').click();
        await p.getByRole('button',{name:/Privacy & recovery/}).click();
    };
    const enroll = async p => {
        await settings(p);
        await expect(p.getByRole('dialog',{name:'Privacy & recovery'}).getByText('End-to-end encrypted',{exact:true})).toBeVisible();
        await expect(dialog(p).getByRole('switch',{name:'Hide notification previews'})).toHaveAttribute('aria-checked','true');
        if (p === page) {
            await dialog(p).getByRole('switch',{name:'Hide typing'}).click();
            await expect(dialog(p).getByRole('switch',{name:'Hide typing'})).toHaveAttribute('aria-checked','true');
            await capture(p,'privacy');
        }
        await p.getByRole('button',{name:/Encryption & recovery/}).click();
        await expect(p.getByText('Key ready on this browser')).toBeVisible();
        const fingerprint = await dialog(p).locator('code').textContent();
        await button(p,'Back up key').click();
        await p.getByLabel('Backup passphrase').fill(password);
        await p.getByLabel('Repeat passphrase').fill(password);
        const saved = p.waitForEvent('download');
        await button(p,'Download key backup').click();
        const backup = await readFile(await (await saved).path());
        expect(backup.toString()).not.toContain(password);
        await button(p,'Close privacy').click();
        await button(p,'Close profile').click();
        return {fingerprint,backup};
    };
    const trust = async (p,fp) => {
        await expect(dialog(p).locator('code')).toHaveText(fp);
        await expect(button(p,'Trust verified keys')).toBeDisabled();
        await dialog(p).getByLabel('Fingerprint matches').check();
        await button(p,'Trust verified keys').click();
    };
    const outgoing = [];
    const text = 'Book the quiet table near the window.';
    page.on('request',req=>{ if (req.postData()) outgoing.push(req.postData()); });
    try {
        const published = [];
        await page.route('**/security/key',async route => {
            published.push(route.request().postDataJSON());
            const response = await route.fetch();
            expect(response.status()).toBe(200);
            // Lose the response after publication and retry with the saved local key.
            await route.abort('failed');
        },{ times:1 });
        await signIn(page,'lina',/Iris Park/);
        await expect.poll(()=>published.length).toBe(1);
        expect(Object.keys(published[0])).toEqual(['publicKey']);
        await settings(page);
        await page.getByRole('button',{name:/Encryption & recovery/}).click();
        await button(page,'Retry key setup').click();
        await expect(page.getByText('Key ready on this browser')).toBeVisible();
        const original = await dialog(page).locator('code').textContent();
        const saved = await page.evaluate(async () => {
            const db = await new Promise(resolve=>{
                const req = indexedDB.open('vibely-keys');
                req.onsuccess=()=>resolve(req.result);
            });
            const record = await new Promise(resolve=>{
                const req=db.transaction('identities').objectStore('identities').getAll();
                req.onsuccess=()=>resolve(req.result[0]);
            });
            db.close();
            return {extractable:record.wrappingKey.extractable,encrypted:record.encrypted.byteLength};
        });
        expect(saved.extractable).toBe(false);
        expect(saved.encrypted).toBeGreaterThan(100);
        await page.reload();
        await signIn(peer,'iris',/Lina Patel/);
        const a = await enroll(page);
        expect(a.fingerprint).toBe(original);
        const b = await enroll(peer);
        await page.getByRole('button',{name:/Iris Park/}).first().click();
        await button(page,'Conversation options').click();
        await button(page,'Encrypted message').click();
        await trust(page,b.fingerprint);
        await page.getByLabel('Private message').fill(text);
        await page.getByLabel('Encrypted attachment').setInputFiles({name:'secret.txt',mimeType:'text/plain',buffer:Buffer.from('lamp')});
        await button(page,'Send encrypted').click();
        await expect(button(page,'Open private message')).toContainText('Private message');
        expect(outgoing.join(' ')).not.toContain(text);
        expect(outgoing.join(' ')).not.toContain('secret.txt');
        expect(outgoing.join(' ')).not.toContain(password);
        await peer.getByRole('button',{name:/Lina Patel.*Private message/}).click();
        await button(peer,'Open private message').click();
        await trust(peer,a.fingerprint);
        await expect(dialog(peer).getByText(text)).toBeVisible();
        const file = peer.waitForEvent('download');
        await button(peer,'secret.txt').click();
        expect((await readFile(await (await file).path())).toString()).toBe('lamp');
        const restored = await replacement.newPage();
        await signIn(restored,'iris',/Lina Patel/);
        await restored.getByRole('button',{name:/Lina Patel.*Private message/}).click();
        await button(restored,'Open private message').click();
        await button(restored,'Use a backup instead').click();
        await restored.getByLabel('Key backup').setInputFiles({name:'backup.vibely', mimeType:'application/octet-stream',buffer:b.backup});
        await restored.getByLabel('Key passphrase').fill(password);
        await button(restored,'Restore key').click();
        await trust(restored,a.fingerprint);
        await expect(dialog(restored).getByText(text)).toBeVisible();
        // An imported passphrase-protected key keeps its unlock rule after reload.
        await restored.reload();
        await settings(restored);
        await restored.getByRole('button',{name:/Encryption & recovery/}).click();
        await expect(restored.getByText('Unlock this device')).toBeVisible();
        await restored.getByLabel('Key passphrase').fill(password);
        await button(restored,'Unlock key').click();
        await expect(dialog(restored).locator('code')).toHaveText(b.fingerprint);
    } finally { await other.close(); await replacement.close(); }
});

test('profile settings save edits, preview themes and sign out into a fresh document', async ({page, request})=>{
    test.setTimeout(45000);
    await page.setViewportSize({width:1280,height:920});
    await signIn(page,'nora',null);
    const open = () => page.getByTitle('Profile and settings').click();
    const profile = page.getByRole('dialog',{name:'Profile and settings'});
    const button = name => profile.getByRole('button',{name});
    await open();
    await expect(profile.getByText('Only this browser')).toBeVisible();
    await expect(button(/Privacy & recovery/)).toContainText('End-to-end encrypted');
    await expect.poll(()=>profile.locator('.account-cover').evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
    await capture(page,'profile-settings');
    await button('Edit profile').click();
    await profile.getByLabel('Display name').fill('Nora Ahmed');
    await profile.getByLabel('Bio').fill('Looking for a good sunset.');
    await profile.getByLabel('Website').fill('nora.example.com');
    await button('Save changes').click();
    await expect(profile.getByText('Profile saved')).toBeVisible();
    await expect(profile.getByText('Nora Ahmed')).toBeVisible();
    await button('Edit profile').click();
    await expect(profile.getByLabel('Website')).toHaveValue('https://nora.example.com');
    await profile.getByLabel('Display name').fill('Discard this');
    await page.keyboard.press('Escape');
    await expect(profile.getByText('Nora Ahmed')).toBeVisible();
    await profile.locator('input[type=file]').setInputFiles('client/public/icons/vibely.svg');
    await expect(profile.getByText('Adjust profile photo')).toBeVisible();
    await button('Cancel crop').click();
    await button('Ocean').click();
    await expect(button('Ocean')).toHaveAttribute('aria-pressed','true');
    await expect(button('Ocean')).toBeEnabled();
    await profile.getByRole('switch',{name:'Dark mode'}).click();
    await page.setViewportSize({width:390,height:844});
    await expect(profile.getByRole('switch',{name:'Dark mode'})).toHaveAttribute('aria-checked','true');
    await expect(profile.getByText('Profile saved')).toHaveCount(0);
    await capture(page,'profile-mobile');
    await profile.locator('input[type=file]').setInputFiles('client/public/icons/vibely.svg');
    await button('Use photo').click();
    await expect(profile.getByText('Photo updated')).toBeVisible();
    await expect.poll(()=>profile.locator('.account-photo img').evaluate(img=>img.naturalWidth)).toBe(512);
    await page.setViewportSize({width:320,height:680});
    expect(await profile.evaluate(el=>el.scrollWidth <= el.clientWidth)).toBe(true);
    await button(/Active devices/).click();
    await expect(profile.getByText('Active now')).toBeVisible();
    await expect(profile.getByText('Local device').first()).toBeVisible();
    await expect(profile.getByText(/127\.0\.0\.1/).first()).toBeVisible();
    await button('Back to settings').click();
    await button(/Privacy & recovery/).click();
    await page.getByRole('button',{name:/Encryption & recovery/}).click();
    const fingerprint = await page.locator('dialog.safe-dialog code').textContent();
    await page.getByLabel('Close privacy').click();
    await page.evaluate(()=>{ window.oldDocument = true; });
    const token = await page.evaluate(()=>localStorage.getItem('accessToken'));
    await button('Sign out').click();
    await page.getByRole('dialog',{name:'Sign out of Vibely?'}).getByRole('button',{name:'Sign out',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
    await expect.poll(()=>page.evaluate(()=>!!window.oldDocument)).toBe(false);
    expect(await page.evaluate(()=>localStorage.getItem('refreshToken'))).toBeNull();
    expect((await request.get(fixture+'/api/auth/me',{headers:{Authorization:'Bearer '+token}})).status()).toBe(401);
    await signIn(page,'nora',null);
    await open();
    await expect(profile.getByText('Nora Ahmed')).toBeVisible();
    await expect(button('Ocean')).toHaveAttribute('aria-pressed','true');
    await button(/Privacy & recovery/).click();
    await page.getByRole('button',{name:/Encryption & recovery/}).click();
    await expect(page.locator('dialog.safe-dialog code')).toHaveText(fingerprint);
});

test('profile sign-out clears both tabs and reloads even if the logout endpoint fails', async ({page})=>{
    await signIn(page,'riya');
    const tab=await page.context().newPage();
    await tab.goto('/');
    await expect(tab.getByRole('button',{name:'Profile and settings for @riya'})).toBeVisible();
    for (const p of [page,tab]) await p.evaluate(()=>{ window.oldDocument = true; });
    await page.route('**/auth/logout',route=>route.abort('failed'));
    await page.getByTitle('Profile and settings').click();
    await page.getByRole('button',{name:'Sign out',exact:true}).click();
    await page.getByRole('dialog',{name:'Sign out of Vibely?'}).getByRole('button',{name:'Sign out',exact:true}).click();
    await expect(page.getByText(/Signed out on this browser/)).toBeVisible();
    for (const p of [page,tab]) {
        await expect(p.getByRole('heading',{name:'Welcome back'})).toBeVisible();
        await expect.poll(()=>p.evaluate(()=>!!window.oldDocument)).toBe(false);
        expect(await p.evaluate(()=>localStorage.getItem('accessToken'))).toBeNull();
    }
});

test('two fresh tabs publish the same automatic key and reuse it without a second enrollment', async ({page, context, request})=>{
    const account = await fixtureLogin(request, 'ira');
    const second = await context.newPage();
    await context.addInitScript(({accessToken,refreshToken})=>{
        localStorage.setItem('accessToken',accessToken);
        localStorage.setItem('refreshToken',refreshToken);
    }, {accessToken:account.accessToken, refreshToken:account.refreshToken});

    // Hold the first registration until both tabs have observed an unregistered account.
    const seen = [];
    let release;
    const pending = new Promise(resolve=>{release=resolve;});
    await context.route('**/security/key', async route=>{
        seen.push(route.request().postDataJSON().publicKey);
        if (seen.length === 2) release();
        await pending;
        await route.continue();
    });
    try {
        await Promise.all([page.goto('/'),second.goto('/')]);
        await expect.poll(()=>seen.length,{timeout:12000}).toBe(2);
        expect(seen[0]).toBeTruthy();
        expect(seen[0]).toEqual(seen[1]);
        for (const tab of [page,second]) {
            await tab.getByTitle('Profile and settings').click();
            await expect(tab.getByRole('button',{name:/Privacy & recovery/})).toContainText('End-to-end encrypted');
        }
        await second.reload();
        await second.getByTitle('Profile and settings').click();
        await expect(second.getByRole('button',{name:/Privacy & recovery/})).toContainText('End-to-end encrypted');
        expect(seen).toHaveLength(2);
    } finally {
        release();
    }
});

test('emoji search and encrypted scheduling support composing and cancelling on a phone',async({page,browser})=>{
    await page.setViewportSize({width:390,height:844});
    await Promise.all([signIn(page,'riya'), enrollRecipient(browser, 'ira')]);
    await page.getByRole('button',{name:/Ira Kapoor/}).click();
    const message=page.getByRole('textbox',{name:'Message',exact:true});
    await message.fill('Meet for ');
    await page.getByRole('button',{name:'Emoji',exact:true}).click();
    await capture(page,'emoji-mobile');
    await page.getByLabel('Find an emoji').fill('coffee');
    await page.getByRole('button',{name:/coffee/}).click();
    await expect(message).toHaveValue(/Meet for ☕/);
    await page.getByTitle('Attach file').click();
    await page.getByRole('button',{name:'Schedule',exact:true}).click();
    const schedule=page.getByRole('dialog',{name:'Schedule message'});
    await schedule.getByRole('button',{name:/Tomorrow/}).click();
    await expect(schedule.locator('input[type=time]')).toHaveValue('09:00');
    await capture(page,'schedule-mobile');
    await expect(schedule.getByLabel('Scheduled text')).toHaveValue(/Meet for ☕/);
    await schedule.getByLabel('Scheduled text').fill('Tomorrow morning');
    await schedule.getByText('Schedule it').click();
    const queue=page.getByRole('button',{name:/Scheduled \(1\)/});
    await queue.click();
    const scheduled = page.getByRole('dialog',{name:'Scheduled messages'});
    await expect(scheduled).toContainText('Encrypted message');
    await expect(scheduled).not.toContainText('Tomorrow morning');
    await page.getByLabel('Remove scheduled message').click();
    await page.getByRole('button',{name:'Remove',exact:true}).click();
    await expect(queue).toHaveCount(0);
});

test('reopening a chat displays cached messages while the new request is held',async({page})=>{
    await signIn(page,'riya');
    const open=()=>page.getByRole('button',{name:/Tara Roy/}).click();
    await open();
    await expect(page.getByRole('log')).toContainText('Lunch is at our place.');
    await page.getByRole('button',{name:/Weekend Club/}).click();
    await expect(page.getByRole('log')).toContainText('spare camera');
    let release;
    const wait=new Promise(resolve=>{release=resolve;});
    const match=/\/api\/messages\/[a-f0-9]{24}\?page=1/;
    await page.route(match, async route=>{await wait;await route.continue();});
    const requested=page.waitForRequest(match);
    try {
        await open();
        await requested;
        await expect(page.getByRole('log')).toContainText('Lunch is at our place.',{timeout:1200});
    } finally {release();}
});

test('a new account finds a person from the inbox and creates a group across searches',async({page})=>{
    await page.setViewportSize({width:360,height:780});
    await signIn(page,'nora',null);
    const search=page.getByLabel('Search chats and people');
    await search.fill('@ayaan');
    await page.getByRole('button',{name:/Ayaan Ali/}).click();
    await page.getByRole('button',{name:'Send request'}).click();
    await expect(page.getByText('Chat request sent')).toBeVisible();
    await expect(page.getByRole('textbox',{name:'Message',exact:true})).toHaveCount(0);
    await expect(page.locator('.thread-header')).toContainText('Ayaan Ali');
    await page.getByLabel('Back to chats').click();
    await page.getByLabel('New chat',{exact:true}).click();
    await page.getByRole('button',{name:'Create Group'}).click();
    await page.getByLabel('Group name').fill('Sunday sketch club');
    await page.getByLabel('Group photo').setInputFiles('docs/screens/sign-in.png');
    await page.getByRole('button',{name:'Done',exact:true}).click();
    await expect(page.getByAltText('Group icon preview')).toBeVisible();
    for(const name of ['Mira Shah','Tara Roy']){
        await page.getByLabel('Find people').fill(name);
        await page.locator('.creation-panel .v-person').filter({hasText:name}).click();
    }
    await page.getByLabel('Find people').fill('');
    await expect(page.locator('.creation-panel .v-person').first()).toBeVisible();
    await capture(page,'create-group');
    await page.getByRole('button',{name:'Create group (2)'}).click();
    await expect(page.locator('.thread-header')).toContainText('Sunday sketch club');
});

test('view once photos open for the recipient and stay closed on a second visit',async({page,browser})=>{
    const peer=await browser.newPage({viewport:{width:390,height:844}});
    try {
        await signIn(peer,'mira');
        await signIn(page,'riya');
        await page.getByRole('button',{name:/Mira Shah/}).click();
        await peer.getByRole('button',{name:/Riya Sen/}).click();
        const chooser=page.waitForEvent('filechooser');
        await page.getByTitle('Attach file').click();
        await page.getByRole('button',{name:'Gallery'}).click();
        await (await chooser).setFiles('docs/screens/sign-in.png');
        const width=()=>page.getByAltText('Photo preview').evaluate(img=>img.naturalWidth);
        await expect.poll(width).toBeGreaterThan(0);
        const original=await width();
        await page.getByRole('button',{name:'Crop',exact:true}).click();
        await page.getByRole('button',{name:'Done',exact:true}).click();
        await expect.poll(width).toBeGreaterThan(0);
        await expect.poll(width).toBeLessThan(original);
        await page.getByRole('button',{name:'View once',exact:true}).click();
        await expect(page.getByText(/Screenshots are possible/)).toBeVisible();
        await page.getByRole('button',{name:/Preview · 10s/}).click();
        await expect(page.getByText('Sender preview')).toBeVisible();
        await page.keyboard.press('PrintScreen');
        await expect(page.getByRole('dialog',{name:'View once'})).toHaveCount(0);
        await capture(page,'one-time-photo');
        await page.getByLabel('Send message').click();
        const card=peer.getByRole('log').getByRole('button',{name:/Unseen · 10s|Already seen/}).last();
        await expect(card).toBeEnabled();
        const senderCard=page.getByRole('log').locator('.once-card').last();
        await expect(senderCard).toContainText('Unseen');
        const received=peer.locator('.message-touch').filter({has:peer.locator('.once-card')}).last();
        await expect(received.getByTitle('Message details')).toHaveCount(0);
        await expect(received.getByTitle('Info')).toHaveCount(0);
        await received.locator('.bubble-time').click();
        await expect(peer.getByRole('dialog',{name:'Message details'})).toHaveCount(0);
        await card.click();
        const viewer=peer.getByRole('dialog',{name:'View once'});
        await expect(viewer).toBeVisible();
        await expect.poll(()=>viewer.locator('img').evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
        expect(await viewer.evaluate(el=>el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})))).toBe(false);
        await peer.evaluate(()=>window.dispatchEvent(new Event('blur')));
        await expect(viewer).toHaveCount(0);
        await expect(card).toBeDisabled();
        await expect(card).toContainText('Already seen');
        await expect(senderCard).toContainText('Opened');
        await senderCard.locator('xpath=ancestor::div[contains(@class,"message-touch")]').getByTitle('Message details').click();
        const senderInfo=page.getByRole('dialog',{name:'Message details'});
        await expect(senderInfo).toContainText('Sent');
        await expect(senderInfo.locator('.receipt-event dt')).toHaveText(['Opened','Seen','Delivered']);
        await expect(senderInfo.locator('.receipt-event time')).toHaveCount(3);
        await expect(senderInfo.locator('.message-image,video,.once-card')).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(peer.getByRole('dialog',{name:'Message options'})).toHaveCount(0);
        await peer.getByLabel('Back to chats').click();
        await expect(peer.getByRole('button',{name:/Riya Sen/})).toContainText('Already seen');
        await peer.getByRole('button',{name:/Riya Sen/}).click();
        await expect(card).toBeDisabled();
    } finally {await peer.close();}
});

test('mutual contacts share, view and delete status photos and text across phone and laptop',async({page,browser})=>{
    const peer=await browser.newPage({colorScheme:'dark'});
    await page.setViewportSize({width:390,height:844});
    try {
        await signIn(page,'riya');
        await signIn(peer,'mira');
        await page.getByTitle('Status updates').click();
        await peer.getByTitle('Status updates').click();
        await expect(page.getByText('No updates yet')).toBeVisible();
        const add=page.getByRole('button',{name:/Add a status/});
        await add.click();
        await page.getByLabel('Status text').fill('A walk by the lake');
        await page.getByLabel('Dusk').click();
        await page.getByRole('button',{name:'Editorial'}).click();
        await expect(page.getByLabel('Status text')).toHaveCSS('font-style','italic');
        await page.getByLabel('Stickers',{exact:true}).click();
        await page.getByRole('button',{name:'sparkles'}).click();
        const sticker=page.getByRole('button',{name:'Move sticker',exact:true});
        await sticker.press('ArrowRight');
        await page.getByLabel('Status text').click();
        await expect(peer.locator('.status-tile')).toHaveCount(0);
        await capture(page,'status-write');
        await page.getByRole('button',{name:'Preview'}).click();
        const preview=page.getByRole('dialog',{name:'Status preview'});
        await expect(preview).toContainText('A walk by the lake');
        await expect(preview.getByLabel('Delete status')).toHaveCount(0);
        await preview.getByRole('button',{name:'Back to editing'}).click();
        await expect(peer.locator('.status-tile')).toHaveCount(0);
        await page.getByRole('button',{name:'Post status'}).click();
        await add.click();
        await page.getByLabel('Status file').setInputFiles('client/public/landing/lake.jpg');
        await page.getByLabel('Caption').fill('A new beginning');
        await page.getByRole('button',{name:'Crop',exact:true}).click();
        await page.getByRole('button',{name:'Done',exact:true}).click();
        await expect(page.getByLabel('Cancel crop')).toHaveCount(0);
        await expect(page.getByAltText('Status preview')).toBeVisible();
        await page.getByRole('button',{name:'Amber'}).click();
        await page.getByLabel('Fill frame').click();
        await expect(page.getByAltText('Status preview')).toHaveCSS('object-fit','cover');
        await capture(page,'status-post');
        await page.getByRole('button',{name:'Post status'}).click();
        await expect(page.locator('.status-personal')).toContainText('2 updates');
        const tile=peer.locator('.status-tile').filter({hasText:'Riya Sen'});
        await expect(tile.locator('.status-sample small')).toHaveText('2');
        await expect(tile).toContainText('New');
        await peer.setViewportSize({width:390,height:844});
        await tile.locator('.status-sample img').evaluate(img=>img.decode());
        await capture(peer,'status-contact');
        await peer.getByRole('button',{name:'Show list'}).click();
        await expect(tile).toContainText('2 updates');
        const thumbnail=await tile.locator('.status-sample').boundingBox();
        const identity=await tile.locator('.status-identity').boundingBox();
        expect(thumbnail.x).toBeGreaterThanOrEqual(identity.x+identity.width);
        await capture(peer,'status-list');
        await peer.setViewportSize({width:1280,height:720});
        await peer.getByRole('button',{name:'Show cards'}).click();
        await capture(peer,'status-library');
        await tile.click();
        const viewer=peer.getByRole('dialog',{name:'Status viewer'});
        await viewer.getByLabel('Pause status').click();
        await expect(viewer).toContainText('A walk by the lake');
        await expect(viewer.getByText('A walk by the lake')).toHaveCSS('font-style','italic');
        await expect(viewer.locator('.status-sticker')).toHaveText('✨');
        await expect(viewer.locator('.status-sticker')).toHaveAttribute('style',/left: 52%/);
        await peer.keyboard.press('ArrowRight');
        await viewer.getByLabel('Pause status').click();
        await expect(viewer).toContainText('A new beginning');
        await expect(viewer.getByAltText('Status photo')).toHaveAttribute('data-look','amber');
        await expect(viewer.getByAltText('Status photo')).toHaveCSS('object-fit','cover');
        await expect.poll(()=>viewer.getByAltText('Status photo').evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
        await peer.keyboard.press('Escape');
        await peer.getByLabel('Refresh statuses').click();
        await expect(tile).toContainText('Viewed');
        await page.locator('.status-tile').click();
        const own=page.getByRole('dialog',{name:'Status viewer'});
        await own.getByLabel('Pause status').click();
        await own.getByText('1 view').click();
        await expect(own).toContainText('Mira Shah');
        await own.getByLabel('Dismiss').click();
        await capture(page,'status-viewer');
        for(let i=0;i<2;i++){
            await own.getByLabel('Delete status').click();
            await own.getByText('Delete for everyone').click();
            await expect(own.getByText('Delete for everyone')).toHaveCount(0);
        }
        await expect(tile).toHaveCount(0);
        await page.getByLabel('Back to chats').click();
        await expect(page.getByLabel('New chat',{exact:true})).toBeVisible();
    } finally {await peer.close();}
});

test('status editor preserves the draft on failed upload and supports dragging and discard',async({page})=>{
    await page.emulateMedia({colorScheme:'dark'});
    await signIn(page,'riya');
    await page.getByTitle('Status updates').click();
    await page.getByLabel('Choose status media').setInputFiles('client/public/landing/friends.jpg');
    const editor=page.getByRole('dialog',{name:'New status'});
    await editor.getByLabel('Caption').fill('A weekend well spent');
    await editor.getByRole('button',{name:'Glow'}).click();
    await editor.getByRole('button',{name:'heart'}).click();
    const sticker=editor.getByRole('button',{name:'Move sticker',exact:true});
    const box=await sticker.boundingBox();
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await page.mouse.down();
    await page.mouse.move(box.x+box.width/2+90,box.y+box.height/2+260,{steps:8});
    await page.mouse.up();
    expect((await sticker.boundingBox()).x).toBeGreaterThan(box.x+70);
    await capture(page,'status-desktop-edit');
    for(const width of [320,390,753,1280]){
        await page.setViewportSize({width,height:720});
        expect(await editor.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
        await expect(editor.getByText('Post status')).toBeInViewport();
    }
    let release;
    const hold=new Promise(resolve=>{ release=resolve; });
    await page.route('**/api/status',async route=>{
        if(route.request().method()!=='POST') return route.continue();
        await hold;
        return route.fulfill({status:503,json:{error:'Please try again.'}});
    });
    await editor.getByText('Post status').click();
    try {
        await expect(editor.getByRole('status')).toBeVisible();
        await expect(editor.getByLabel('Close New status')).toBeDisabled();
    } finally { release(); }
    await expect(editor.getByRole('alert')).toHaveText('Please try again.');
    await expect(editor.getByLabel('Caption')).toHaveValue('A weekend well spent');
    await expect(editor.getByRole('button',{name:'Glow'})).toHaveAttribute('aria-pressed','true');
    await expect(editor.getByText('Post status')).toBeEnabled();
    await editor.getByLabel('Close New status').click();
    await page.getByText('Keep editing').click();
    await editor.getByRole('button',{name:'Remove sticker'}).click();
    await expect(sticker).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'Discard',exact:true}).click();
    await expect(editor).toHaveCount(0);
});

test('status cards keep names and previews inside the inbox at phone and desktop widths', async ({page}) => {
    const createdAt = new Date().toISOString();
    const expiresAt = new Date(Date.now()+3600000).toISOString();
    const statuses = ['Mira Shah','Tara Roy','Ayaan Ali','Kabir Bose'].map((name,i)=>({
        user:{name,_id:'contact-'+i}, latestAt:createdAt,
        items:[{
            _id:'update-'+i,createdAt,expiresAt,isViewed:i>1,
            type:i===1?'text':'image',text:i===1?'Meet me at sunset ☀️':'',background:'#775191',
            mediaUrl:['/landing/lake.jpg',null,'/landing/bay.jpg','/landing/friends.jpg'][i],
        }],
    }));
    await page.route('**/api/status',route=>route.fulfill({json:{myStatuses:null,statuses}}));
    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({colorScheme:'dark'});
    await signIn(page,'riya');
    await page.getByTitle('Status updates').click();
    const grid=page.locator('.status-grid');
    await expect(grid.getByRole('button')).toHaveCount(4);
    await expect(grid.getByText('Viewed')).toHaveCount(2);
    await capture(page,'status-cards');
    for (const width of [320,753,768,1280]) {
        await page.setViewportSize({width,height:720});
        expect(await grid.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
        const columns = await grid.evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(' ').length);
        expect(columns).toBe(width===753 ? 3 : 2);
        for (const card of await grid.getByRole('button').all()) {
            const bounds = await card.boundingBox();
            const label = await card.locator('.status-identity').boundingBox();
            expect(label.x+label.width).toBeLessThanOrEqual(bounds.x+bounds.width);
            expect(label.y+label.height).toBeLessThanOrEqual(bounds.y+bounds.height);
        }
    }
});

async function recordStatusVideo(page) {
    // The browser runs with a synthetic camera and microphone.
    const clip=await page.evaluate(async()=>{
        const camera=await navigator.mediaDevices.getUserMedia({video:{width:160,height:120},audio:true});
        const recorder=new MediaRecorder(camera,{mimeType:'video/webm'});
        const recorded=new Promise(resolve=>{recorder.ondataavailable=async e=>resolve([...new Uint8Array(await e.data.arrayBuffer())]);});
        recorder.start();
        await new Promise(resolve=>setTimeout(resolve,3000));
        recorder.stop();
        camera.getTracks().forEach(track=>track.stop());
        return recorded;
    });
    return {name:'test.webm',mimeType:'video/webm',buffer:Buffer.from(clip)};
}

test('status video upload supports mobile playback, pause and resume',async({page})=>{
    await page.setViewportSize({width:320,height:680});
    await page.emulateMedia({colorScheme:'dark'});
    await signIn(page,'tara');
    await page.getByTitle('Status updates').click();
    const clip = await recordStatusVideo(page);
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button',{name:'Add a photo or video'}).click();
    await (await chooser).setFiles(clip);
    await expect(page.getByRole('dialog',{name:'New status'}).locator('video')).toBeVisible();
    await page.getByRole('button',{name:'Play video'}).click();
    await page.getByRole('button',{name:'Mute preview',exact:true}).click();
    await expect(page.locator('.status-stage video')).toHaveJSProperty('muted',true);
    await page.getByRole('button',{name:'Noir'}).click();
    await expect.poll(()=>page.locator('.status-stage video').evaluate(v=>v.currentTime)).toBeGreaterThan(.45);
    await capture(page,'status-video');
    await page.getByRole('button',{name:'Post status'}).click();
    await expect(page.locator('.status-tile video')).toHaveJSProperty('muted',true);
    await page.locator('.status-tile').click();
    const viewer=page.getByRole('dialog',{name:'Status viewer'});
    const video=viewer.locator('video');
    await expect(video).toHaveAttribute('data-look','noir');
    await expect.poll(()=>video.evaluate(v=>v.currentTime)).toBeGreaterThan(.1);
    await viewer.getByLabel('Pause status').click();
    await expect(video).toHaveJSProperty('paused',true);
    await expect(video).toHaveJSProperty('muted',false);
    await viewer.getByRole('button',{name:'Mute',exact:true}).click();
    await expect(video).toHaveJSProperty('muted',true);
    await viewer.getByLabel('Unmute').click();
    await expect(video).toHaveJSProperty('muted',false);
    await viewer.getByLabel('Play status').click();
    await expect(video).toHaveJSProperty('paused',false);
    await expect(viewer).toHaveCount(0,{timeout:8000});
});

test('status video with sound blocked waits for a tap and keeps mute across updates', async ({page,browser})=>{
    const peer = await browser.newPage({viewport:{width:375,height:812},colorScheme:'dark',hasTouch:true});
    try {
        await signIn(page,'riya');
        await signIn(peer,'mira');
        await page.getByTitle('Status updates').click();
        await peer.getByTitle('Status updates').tap();
        const clip = await recordStatusVideo(page);
        for (let i=0; i<2; i++) {
            await page.getByLabel('Choose status media').setInputFiles(clip);
            await page.getByRole('button',{name:'Post status'}).click();
            await expect(page.getByRole('dialog',{name:'New status'})).toHaveCount(0);
        }
        const tile = peer.getByRole('button',{name:/Riya Sen, 2 updates/});
        await expect(tile).toBeVisible();
        const receipts = [];
        peer.on('request', request => {
            if (request.method()==='PATCH' && request.url().endsWith('/view')) receipts.push(request.url());
        });
        await peer.evaluate(()=>{
            const play = HTMLMediaElement.prototype.play;
            HTMLMediaElement.prototype.play = function () {
                if (!this.muted && this.closest('.story')) {
                    HTMLMediaElement.prototype.play = play;
                    return Promise.reject(new DOMException('Tap required','NotAllowedError'));
                }
                return play.call(this);
            };
        });
        await tile.tap();
        const viewer = peer.getByRole('dialog',{name:'Status viewer'});
        const start = viewer.getByRole('button',{name:'Play with sound'});
        await expect(start).toBeVisible();
        expect(receipts).toHaveLength(0);
        await start.tap();
        const video = viewer.locator('video');
        await expect(video).toHaveJSProperty('muted',false);
        await expect.poll(()=>receipts.length).toBe(1);
        await viewer.getByRole('button',{name:'Mute',exact:true}).tap();
        await viewer.getByLabel('Next status').tap();
        await expect.poll(()=>receipts.length).toBe(2);
        await expect(video).toHaveJSProperty('muted',true);
        await viewer.getByLabel('Close status viewer').tap();
        await expect(tile).toContainText('Viewed');
        await tile.tap();
        await expect(video).toHaveJSProperty('muted',false);
        await expect.poll(()=>video.evaluate(v=>v.currentTime)).toBeGreaterThan(.1);
    } finally { await peer.close(); }
});

test('pinned gallery shows encrypted photos and silent video thumbnails', async ({page,browser})=>{
    test.setTimeout(55000);
    await Promise.all([signIn(page,'riya'),enrollRecipient(browser,'mira')]);
    await page.getByRole('button',{name:/Mira Shah/}).click();
    for (const file of ['client/public/landing/lake.jpg',await recordStatusVideo(page)]) {
        await page.getByTitle('Attach file').click();
        const choice=page.waitForEvent('filechooser');
        await page.getByRole('button',{name:'Gallery',exact:true}).click();
        await (await choice).setFiles(file);
        await page.getByLabel('Send message').click();
        const row=page.getByRole('log').locator('.message-touch').filter({has:page.locator(
            typeof file === 'string' ? '.message-image' : '.chat-video')}).last();
        await row.hover();
        await row.getByTitle('Pin',{exact:true}).click();
        await expect(page.getByLabel('Jump to latest pin')).toBeVisible();
    }
    await page.setViewportSize({width:375,height:812});
    await page.getByRole('button',{name:'View all · 2'}).click();
    const pins=page.getByRole('dialog',{name:'Pinned messages'});
    await expect.poll(()=>pins.getByAltText('Pinned photo').evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
    const clip=pins.getByLabel('Pinned video');
    await expect.poll(()=>clip.evaluate(v=>v.videoWidth)).toBeGreaterThan(0);
    await expect(clip).toHaveJSProperty('paused',true);
    await expect(clip).toHaveJSProperty('muted',true);
    await pins.getByAltText('Pinned photo').click();
    await expect(pins).toHaveCount(0);
});

test('two new people approve a request, react, inspect seen times and manage pinned messages',async({page,browser})=>{
    test.setTimeout(50000);
    const peer=await browser.newPage({viewport:{width:375,height:812}});
    try {
        await signIn(page,'zoe',null);
        await signIn(peer,'alex',null);
        await page.getByLabel('Search chats and people').fill('@alex');
        await page.getByRole('button',{name:/Alex Soto/}).click();
        await expect(peer.locator('.chat-row')).toHaveCount(0);
        await page.getByRole('button',{name:'Send request'}).click();
        await expect(page.getByText('Chat request sent')).toBeVisible();
        await expect(page.getByLabel('Send message')).toHaveCount(0);
        await peer.getByRole('button',{name:'Requests 1'}).click();
        await peer.locator('.chat-row').filter({hasText:'Zoe Lane'}).click();
        await expect(peer.getByLabel('Send message')).toHaveCount(0);
        await capture(peer,'incoming-request');
        await peer.getByRole('button',{name:'Accept',exact:true}).click();
        await expect(page.getByRole('log')).toContainText('Alex Soto accepted your request');
        const text=page.getByRole('textbox',{name:'Message',exact:true});
        await text.fill('Meet at the fountain');
        await text.press('Enter');
        const bubble=peer.getByRole('log').getByText('Meet at the fountain',{exact:true});
        await bubble.click({button:'right'});
        const menu=peer.getByRole('dialog',{name:'Message options'});
        await expect(menu).toBeVisible();
        await expect(menu.getByText('Message details')).toHaveCount(0);
        await capture(peer,'message-options');
        await menu.getByRole('button',{name:'More reactions'}).click();
        await menu.getByLabel('Find an emoji').fill('coffee');
        await menu.getByRole('button',{name:/coffee/}).click();
        await page.getByLabel(/☕ reactions/).click();
        await expect(page.getByRole('dialog',{name:'Reactions'})).toContainText('Alex Soto');
        await page.keyboard.press('Escape');
        const row=page.getByRole('log').locator('.message-touch').filter({hasText:'Meet at the fountain'});
        await row.getByTitle('Message details').click();
        const info=page.getByRole('dialog',{name:'Message details'});
        await expect(info.getByLabel('Message content')).toContainText('Meet at the fountain');
        await expect(info.getByText('Seen by Alex Soto',{exact:true})).toBeVisible();
        await expect(info.getByRole('progressbar')).toHaveCount(0);
        await expect(info).not.toContainText(/Seen by \d+ of \d+/);
        await expect(info.locator('.receipt-event dt')).toHaveText(['Seen','Delivered']);
        await expect(info.locator('.receipt-event time')).toHaveCount(2);
        await capture(page,'seen-time');
        await page.keyboard.press('Escape');
        await bubble.click({button:'right'});
        await menu.getByRole('button',{name:'Pin',exact:true}).click();
        await page.getByRole('button',{name:'View all · 1'}).click();
        await expect(page.getByRole('dialog',{name:'Pinned messages'})).toContainText('Meet at the fountain');
        await page.getByRole('dialog',{name:'Pinned messages'}).getByRole('button',{name:'Unpin'}).click();
        await expect(peer.getByLabel('Jump to latest pin')).toHaveCount(0);

        const chat=page.locator('.chat-row').filter({hasText:'Alex Soto'});
        await chat.dblclick();
        const actions=page.getByRole('dialog',{name:'Chat options'});
        await actions.getByRole('button',{name:'Clear chat'}).click();
        await page.getByRole('button',{name:'Clear chat',exact:true}).click();
        await expect(row).toHaveCount(0);
        await expect(bubble).toBeVisible();
        await page.reload();
        await chat.click();
        await expect(page.getByRole('log')).toBeVisible();
        await expect(row).toHaveCount(0);
        await peer.getByLabel('Back to chats').click();
        const other=peer.locator('.chat-row').filter({hasText:'Zoe Lane'});
        await other.dispatchEvent('pointerdown',{pointerType:'touch',isPrimary:true,button:0});
        const sheet=peer.getByRole('dialog',{name:'Chat options'});
        await expect(sheet).toBeVisible();
        await other.dispatchEvent('pointerup',{pointerType:'touch',isPrimary:true});
        await capture(peer,'chat-options');
        await sheet.getByRole('button',{name:'Delete chat'}).click();
        await peer.getByRole('button',{name:'Delete chat',exact:true}).click();
        await expect(other).toHaveCount(0);
        await expect(chat).toBeVisible();
    } finally {await peer.close();}
});

test('floating composer lets history scroll underneath and keeps the latest row above a growing draft', async ({page}) => {
    await page.route('https://fonts.googleapis.com/**', route=>route.abort());
    await page.setViewportSize({width:390,height:620});
    await signIn(page,'riya');
    await page.getByRole('button',{name:/Weekend Club/}).click();
    const log = page.getByRole('log');
    await expect(log).toContainText('spare camera');
    const bar = page.locator('.composer-bar');
    const field = page.getByRole('textbox',{name:'Message',exact:true});
    for (const width of [390, 1280]) {
        await page.setViewportSize({width, height:610});
        await field.fill('Notes\nSaturday morning\nMeet at the park');
        await expect.poll(() => log.evaluate(el => {
            const bar = document.querySelector('.composer-bar').getBoundingClientRect();
            const bounds = el.getBoundingClientRect();
            return bounds.bottom > bar.bottom && el.scrollHeight - el.scrollTop - el.clientHeight < 2 &&
                el.lastElementChild.getBoundingClientRect().bottom <= bar.top;
        })).toBe(true);
        await expect(bar).toBeInViewport({ratio:1});
        const top = page.locator('.thread-top');
        await expect(top).toBeInViewport({ratio:1});
        await expect(log).toHaveCSS('padding-top', await top.evaluate(el => el.offsetHeight + 'px'));
        await expect(page.locator('.thread-header')).toHaveCSS('backdrop-filter', /blur/);
        await expect.poll(() => log.evaluate(el => {
            const bar = document.querySelector('.thread-header').getBoundingClientRect();
            return el.getBoundingClientRect().top < bar.top && el.firstElementChild.getBoundingClientRect().top < bar.bottom;
        })).toBe(true);
        await field.fill('');
        await expect.poll(() => log.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
        await log.evaluate(async el => {
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            el.scrollTop -= 175;
        });
        await expect.poll(() => log.evaluate(el => {
            const bounds = document.querySelector('.composer-bar').getBoundingClientRect();
            return el.lastElementChild.getBoundingClientRect().bottom > bounds.top;
        })).toBe(true);
        await page.mouse.move(1,1);
        await capture(page,'floating-composer-'+width);
        await log.evaluate(el => el.scrollTop = el.scrollHeight);
    }
});

test('media documents open locally and keep original bytes across encrypted delivery', async ({page, browser}) => {
    test.setTimeout(75000);
    const peer = await browser.newPage({viewport:{width:390,height:820}});
    try {
        await Promise.all([signIn(page,'riya'),signIn(peer,'mira')]);
        await page.getByRole('button',{name:/Mira Shah/}).click();
        await peer.getByRole('button',{name:/Riya Sen/}).click();
        // Capture short synthetic media locally so tests never depend on a third-party player.
        const clips = await page.evaluate(async () => {
            const stream = await navigator.mediaDevices.getUserMedia({video:{width:320,height:180},audio:true});
            const record = async (source,mimeType) => {
                const recorder = new MediaRecorder(source,{mimeType});
                const done = new Promise(resolve => {
                    recorder.ondataavailable = async e => resolve([...new Uint8Array(await e.data.arrayBuffer())]);
                });
                recorder.start();
                await new Promise(resolve => setTimeout(resolve,900));
                recorder.stop();
                return done;
            };
            try {
                return await Promise.all([record(stream,'video/webm'),record(stream,'video/mp4'),
                    record(new MediaStream(stream.getAudioTracks()),'audio/mp4')]);
            } finally { stream.getTracks().forEach(track=>track.stop()); }
        });
        const [webm,mp4,m4a] = clips.map(clip => Buffer.from(clip));
        const { Input, BufferSource, BufferTarget, Output, Conversion, MkvOutputFormat, ALL_FORMATS } = await import('mediabunny');
        const source = new Input({source:new BufferSource(webm),formats:ALL_FORMATS});
        const target = new BufferTarget();
        const job = await Conversion.init({input:source,output:new Output({format:new MkvOutputFormat(),target})});
        await job.execute();
        source.dispose();
        // MPEG-1 Layer III silence at 128 kbps, 44.1 kHz.
        const silence = Buffer.alloc(417);
        silence.set([0xff,0xfb,0x90,0x64]);
        const mp3 = Buffer.concat(Array(36).fill(silence));
        const attach = async (name,mimeType,buffer,mode='Document') => {
            await page.getByTitle('Attach file').click();
            const event = page.waitForEvent('filechooser');
            await page.getByRole('button',{name:mode,exact:true}).click();
            await (await event).setFiles({name,mimeType,buffer});
        };
        const photo = await readFile('docs/screens/sign-in.png');
        const jpeg = await page.screenshot({type:'jpeg'});
        for (const [name,type,bytes,tag] of [
            ['trip.png','image/png',photo,'img'], ['lake.jpg','image/jpeg',jpeg,'img'],
            ['walk.jpeg','application/octet-stream',jpeg,'img'], ['notes.mp3','audio/mpeg',mp3,'audio'],
            ['memo.m4a','audio/mp4',m4a,'audio'], ['movie.mkv','application/octet-stream',Buffer.from(target.buffer),'video'],
            ['trip.mp4','video/mp4',mp4,'video'],
        ]) {
            await attach(name,type,bytes);
            const card = page.getByLabel('Attachment preview');
            await expect(card).not.toContainText('Preview');
            await card.getByLabel('Expand document preview').click();
            const reader = page.getByRole('dialog',{name:'Document preview'});
            await expect(reader).toBeVisible();
            const content = reader.locator('.document-page ' + tag);
            if (tag === 'img') await expect.poll(() => content.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
            else {
                await content.evaluate(media=>media.play());
                await expect.poll(() => content.evaluate(media=>media.currentTime)).toBeGreaterThan(0);
            }
            await page.keyboard.press('Escape');
            if (name !== 'trip.mp4') await page.getByLabel('Remove attachment').click();
        }
        await page.getByLabel('Send message').click();
        const log = peer.getByRole('log');
        await log.getByLabel('Preview trip.mp4').click({timeout:10000});
        const reader = peer.getByRole('dialog',{name:'Document preview'});
        await expect.poll(()=>reader.locator('video').evaluate(v=>v.videoWidth)).toBeGreaterThan(0);
        const result = peer.waitForEvent('download');
        await reader.getByLabel('Download document').click();
        expect((await readFile(await (await result).path())).equals(mp4)).toBe(true);
        await peer.keyboard.press('Escape');
        await attach('gallery.webm','video/webm',webm,'Gallery');
        await expect(page.getByLabel('Attachment preview')).not.toContainText('gallery.webm');
        await page.getByLabel('Send message').click();
        const video = log.locator('.chat-video').last();
        await expect(video).toBeVisible({timeout:15000});
        await expect(video.getByLabel('Download video')).toBeVisible();
        await expect(log.locator('.msg-media-card:has(video) .msg-file-row')).toHaveCount(0);
        await expect(log).not.toContainText('gallery.');
        await capture(peer,'clean-video');
        await video.getByLabel('Play video').click();
        await expect.poll(()=>video.locator('video').evaluate(v=>v.currentTime)).toBeGreaterThan(0);
    } finally {await peer.close();}
});

test('document previews stay local and support text, Office and paged PDFs on mobile',async({page,browser})=>{
    const pdfPage=await browser.newPage();
    await pdfPage.setContent(`<style>
        body{font:24px Arial;color:#153d37;margin:0} article{padding:50px} h1{font-size:62px;letter-spacing:-2px}
        header{font-weight:bold;color:#086954;letter-spacing:6px;font-size:19px;border-bottom:3px solid #086954;padding-bottom:20px}
        h2{font-size:28px;color:#086954;margin-top:45px}p{line-height:1.45}small{color:#866030}
        </style><article><header>WEEKEND CLUB</header><h1>Our Sunday walk</h1><p>Meet at the garden gates at 8.</p></article>
        <article style="break-before:page"><header>WEEKEND CLUB</header><h1>Sunday at the park</h1>
        <small>PHOTO WALK &nbsp; / &nbsp; LODHI GARDEN</small>
        <h2>8:00 &nbsp; Meet at Gate 3</h2><p>Bring your camera, a bottle of water and a spare roll of film.</p>
        <h2>8:30 &nbsp; Walk to the lake</h2><p>Follow the path toward the bridge. Watch for kingfishers along the bank.</p>
        <h2>9:30 &nbsp; Tea and breakfast</h2><p>Meet under the trees for a picnic and share your favorite shot.</p></article>`);
    const buffer=await pdfPage.pdf();
    await pdfPage.close();
    await page.setViewportSize({width:390,height:844});
    await Promise.all([signIn(page,'kabir'),enrollRecipient(browser,'riya')]);
    await page.getByRole('button',{name:/Riya Sen/}).click();
    let uploads=0;
    page.on('request',r=>{if(r.method()==='POST' && r.url().includes('/security/letters/'))uploads++;});
    async function attach(name,mimeType,buffer) {
        const chooser=page.waitForEvent('filechooser');
        await page.getByTitle('Attach file').click();
        await page.getByRole('button',{name:'Document',exact:true}).click();
        await (await chooser).setFiles({name,mimeType,buffer});
    }
    await attach('notes.txt','text/plain',Buffer.from('A private draft before sending'));
    await expect(page.getByLabel('Attachment preview')).toContainText('A private draft');
    await page.getByLabel('Remove attachment').click();
    const {zipSync,strToU8}=await import('fflate');
    await attach('trip.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        Buffer.from(zipSync({'word/document.xml':strToU8('<w:document xmlns:w="urn:word"><w:p><w:t>Lake walk</w:t></w:p></w:document>')})));
    await expect(page.getByLabel('Attachment preview')).toContainText('Lake walk');
    await page.getByLabel('Remove attachment').click();
    await attach('Sunday itinerary.pdf','application/pdf',buffer);
    await page.getByLabel('Expand document preview').click();
    const preview=page.getByRole('dialog',{name:'Document preview'});
    await expect(preview).toContainText('1 / 2');
    await preview.getByLabel('Next page').click();
    await expect(preview).toContainText('2 / 2');
    await expect.poll(()=>preview.locator('canvas').evaluate(c=>c.width)).toBeGreaterThan(400);
    await preview.getByLabel('Zoom in').click();
    await expect(preview.getByLabel('Reset zoom')).toHaveText('150%');
    await preview.getByLabel('Reset zoom').click();
    await capture(page,'document-preview');
    await page.keyboard.press('Escape');
    expect(uploads).toBe(0);
    await page.getByLabel('Send message').click();
    await expect(page.getByRole('log')).toContainText('Sunday itinerary.pdf');
});

test('the glass dock supports inline Calls and Status, dragging and keyboard navigation', async ({ page }) => {
    await page.setViewportSize({ width: 753, height: 746 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await signIn(page, 'riya');
    const nav = page.getByRole('navigation', { name: 'Filter chats' });
    const rows = page.locator('.chat-row');
    const calls = nav.getByRole('button',{name:'Calls'});
    await expect(page.locator('.inbox-top').getByLabel('Call history')).toHaveCount(0);
    await expect(nav.locator('button')).toHaveText(['All', /Unread/, 'Groups', 'Pinned', 'Calls', 'Status']);
    await expect(nav.locator('button svg[aria-hidden=true]')).toHaveCount(6);
    const total = await rows.count();
    await capture(page, 'inbox-navigation');
    await nav.getByText('Groups').click();
    await expect(rows.filter({hasText:'Weekend Club'})).toHaveCount(1);
    await expect(rows.filter({hasText:'Tara Roy'})).toHaveCount(0);
    await nav.getByText('Pinned').click();
    await expect(page.locator('.chat-row').first()).toContainText('Weekend Club');
    await calls.click();
    await expect(page.getByRole('region', {name:'Call history'})).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(calls).toHaveAttribute('aria-pressed','true');
    await calls.press('ArrowRight');
    await expect(page.getByRole('button',{name:/Add a status/})).toBeVisible();
    const drag = async (start, end) => {
        const a = await nav.getByText(start,{exact:true}).boundingBox();
        const b = await nav.getByText(end,{exact:true}).boundingBox();
        await page.mouse.move(a.x+a.width/2, a.y+a.height/2);
        await page.mouse.down();
        await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:12});
        await expect(nav.locator('[data-sliding]')).toHaveAttribute('data-sliding','true');
        await expect(nav.locator('[data-highlighted=true]')).toHaveText(end);
        await expect(nav.locator('[aria-pressed=true]')).toHaveText(start);
        await page.mouse.up();
        await expect(nav.getByText(end,{exact:true})).toHaveAttribute('aria-pressed','true');
    };
    await drag('Status','Pinned');
    await expect(page.getByRole('region',{name:'Call history'})).toHaveCount(0);
    await nav.getByText('Unread').click();
    await expect(nav.getByText('Unread')).toHaveAttribute('aria-pressed', 'true');
    await nav.getByText('All', { exact: true }).click();
    await expect(rows).toHaveCount(total);

    for (const width of [320, 390, 768, 1366]) {
        await page.setViewportSize({ width, height: 560 });
        await rows.last().scrollIntoViewIfNeeded();
        await expect(calls).toBeInViewport({ ratio: 1 });
        const bounds = await nav.boundingBox();
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(560);
        expect(bounds.y + bounds.height).toBeGreaterThan(535);
        const compose = await page.getByLabel('New chat',{exact:true}).boundingBox();
        expect(compose.y + compose.height).toBeLessThan(bounds.y);
        expect(compose.x).toBeGreaterThan(bounds.x + bounds.width / 2);
        expect(await nav.locator('button').evaluateAll(nodes=>nodes.every(b=>b.clientWidth>=44))).toBe(true);
        const pillRatio = await nav.locator('[data-selected]').evaluate(track => {
            const pill = getComputedStyle(track, '::before');
            return parseFloat(pill.width) / parseFloat(pill.height);
        });
        expect(pillRatio).toBeGreaterThan(1.4);
        expect(await nav.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
        await expect(page.getByTitle('Profile and settings')).toBeInViewport({ ratio: 1 });
    }
});

test('the dock follows a touch drag on a narrow phone and accepts the next tap', async ({browser,baseURL,browserName})=>{
    test.skip(browserName !== 'chromium', 'Touch drag uses Chrome input events');
    const page = await browser.newPage({baseURL, viewport:{width:320,height:660}, hasTouch:true});
    try {
        await signIn(page, 'riya');
        const nav = page.getByRole('navigation', {name:'Filter chats'});
        const first = nav.getByText('All',{exact:true});
        const calls = nav.getByText('Calls');
        const a = await first.boundingBox(), b = await calls.boundingBox();
        const finger = await page.context().newCDPSession(page);
        const touch = (type,x) => finger.send('Input.dispatchTouchEvent',{
            type, touchPoints:x == null ? [] : [{x, y:a.y + a.height/2}],
        });
        await touch('touchStart', a.x + a.width/2);
        for (let i=1;i<=8;i++) await touch('touchMove', a.x + a.width/2 + i*(b.x-a.x)/8);
        await expect(nav.locator('[data-sliding]')).toHaveAttribute('data-sliding','true');
        await touch('touchEnd');
        await expect(calls).toHaveAttribute('aria-pressed','true');
        await expect(page.getByRole('region',{name:'Call history'})).toBeVisible();
        await first.tap();
        await expect(first).toHaveAttribute('aria-pressed','true');
    } finally { await page.close(); }
});

test('New chat distinguishes saving a contact from starting a conversation', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, viewport: {width: 709, height: 746}, hasTouch: true, colorScheme: 'dark' });
    const page = await context.newPage();
    try {
        await signIn(page, 'riya');
        await page.getByLabel('New chat', {exact: true}).tap();
        const panel = page.getByRole('region', { name: 'Start a conversation' });
        const add = panel.getByRole('button', { name: 'Add contact Tara Roy' });
        await expect(add).toBeVisible();
        await expect(panel.getByRole('button', { name: 'Remove contact Mira Shah' })).toBeVisible();
        await capture(page, 'new-chat');
        await page.setViewportSize({ width: 320, height: 620 });
        await expect(panel.getByRole('button', { name: 'Create group' })).toBeInViewport();
        await panel.getByRole('button', { name: 'Join group' }).tap();
        await expect(panel.getByLabel('Invite link or code')).toBeVisible();
        await panel.getByLabel('Back to new chat').tap();
        await add.tap();
        const editor = page.getByRole('dialog', {name: 'Save contact'});
        await editor.getByLabel('Contact name').fill('Tara at work');
        await editor.getByRole('button', {name: 'Save', exact: true}).tap();
        const saved = panel.getByRole('button', {name: 'Remove contact Tara at work'});
        await expect(saved).toBeVisible();
        await page.reload();
        await page.getByLabel('New chat',{exact:true}).tap();
        await expect(saved).toBeVisible();
        const second=await page.context().newPage();
        await second.goto('/');
        await second.getByLabel('New chat',{exact:true}).click();
        const otherSaved=second.getByRole('button',{name:'Remove contact Tara at work'});
        await expect(otherSaved).toBeVisible();
        if (process.env.VIBELY_TEST_BUILD==='1') {
            await page.evaluate(()=>navigator.serviceWorker.ready);
            await page.context().setOffline(true);
            await second.reload();
            await second.getByLabel('New chat',{exact:true}).click();
            await expect(otherSaved).toBeVisible();
            await page.context().setOffline(false);
        }
        await saved.tap();
        const remove = page.getByRole('dialog', {name: 'Remove contact?'});
        await remove.getByText('Cancel').tap();
        await expect(saved).toBeVisible();
        await saved.tap();
        await remove.getByRole('button', { name: 'Remove',exact: true }).tap();
        await expect(add).toBeVisible();
        await expect(second.getByRole('button',{name:'Add contact Tara Roy'})).toBeVisible();
        await second.close();
        await panel.getByLabel('Find people').fill('@tara');
        await expect(panel.getByRole('button', { name: 'Create group' })).toHaveCount(0);
        await panel.locator('.v-person').filter({hasText: '@tara'}).tap();
        await expect(page.locator('.thread-header')).toContainText('Tara Roy');
    } finally { await context.close(); }
});

test('profile provides the inbox tools without a separate menu', async ({page}) => {
    await page.setViewportSize({width:375,height:780});
    await signIn(page,'riya');
    await expect(page.getByLabel('Inbox menu')).toHaveCount(0);
    const profile = page.getByRole('dialog',{name:'Profile and settings'});
    const open = () => page.getByTitle('Profile and settings').click();
    await open();
    const presence = profile.getByRole('switch',{name:'Show online status'});
    const initial = await presence.getAttribute('aria-checked');
    await presence.click();
    await expect(presence).not.toHaveAttribute('aria-checked',initial);
    await expect(presence).toBeEnabled();
    await presence.click();
    await expect(presence).toHaveAttribute('aria-checked',initial);
    await profile.getByText('Archived chats').click();
    await expect(page.getByText('Archived',{exact:true})).toBeVisible();
    for (const [tool, close] of [['Collections','Close collections'],['Reminders','Close reminders'],['Manage folders','Close folders']]) {
        await open();
        await profile.getByText(tool).click();
        await expect(profile).toHaveCount(0);
        await page.getByLabel(close,{exact:true}).click();
    }
    await open();
    await profile.getByText('Saved messages').click();
    await expect(page.locator('.thread-header')).toContainText('Saved Messages');
});
async function openDetails(page, name) {
    await page.locator('.chat-row').filter({hasText:name}).click();
    const opener = page.locator('.thread-header').getByRole('button',{name});
    await opener.click();
    const panel = page.locator('dialog.chat-info');
    await expect(panel.getByRole('heading',{name})).toBeVisible();
    await expect(panel.getByRole('button',{name:/Media, files & links/})).not.toContainText('…');
    return panel;
}

test('group details support member roles, invites, icon cropping and posting controls', async ({page}) => {
    await page.setViewportSize({width:753,height:746});
    await page.emulateMedia({colorScheme:'dark'});
    await signIn(page,'riya');
    const panel = await openDetails(page, /Weekend Club/);
    const back = panel.getByLabel('Back to details');
    await expect(panel.getByText('Owner')).toBeVisible();
    await capture(page,'group-details');
    await panel.getByText('Members & roles').click();
    await expect(panel.getByText('Riya Sen (you)')).toBeVisible();
    await capture(page,'group-members');
    await panel.getByText('Add members').click();
    await panel.getByLabel('Find people to add').fill('@zoe');
    await expect(panel.getByRole('button',{name:'Add Zoe Lane'})).toBeVisible();
    await panel.getByLabel('Back to members').click();
    await panel.getByText('Ira Kapoor').click();
    await panel.getByText('Remove',{exact:true}).click();
    await page.getByRole('dialog',{name:'Remove member?'}).getByText('Cancel').click();
    await panel.getByText('Make admin').click();
    await expect(panel.getByText('Admin',{exact:true})).toBeVisible();
    await panel.getByText('Ira Kapoor').click();
    await panel.getByText('Make member').click();
    await expect(panel.getByText('Admin',{exact:true})).toHaveCount(0);
    await back.click();
    await panel.getByText('Invites & requests').click();
    await expect(panel.getByText(/join\/weekend-demo/)).toBeVisible();
    await panel.getByText('Create link').click();
    await expect(panel.getByText('Copy link')).toHaveCount(2);
    await panel.locator('.info-invite').filter({hasNotText:'weekend-demo'}).getByText('Revoke').click();
    await page.getByRole('dialog',{name:'Revoke link?'}).getByText('Revoke',{exact:true}).click();
    await expect(panel.getByText('Copy link')).toHaveCount(1);
    await back.click();
    await panel.getByText('Group permissions').click();
    const polls = panel.getByRole('switch',{name:'Member polls'});
    await polls.click();
    await expect(polls).toHaveAttribute('aria-checked','false');
    await polls.click();
    await expect(polls).toHaveAttribute('aria-checked','true');
    await panel.getByLabel('Slow mode').selectOption('15');
    await expect(panel.getByLabel('Slow mode')).toHaveValue('15');
    await panel.getByLabel('Slow mode').selectOption('0');
    await expect(panel.getByLabel('Slow mode')).toHaveValue('0');
    await back.click();
    await panel.getByLabel('Group icon',{exact:true}).setInputFiles('docs/screens/sign-in.png');
    await expect(page.getByText('Adjust group icon')).toBeVisible();
    await page.getByLabel('Cancel crop').click();
    await expect(panel.getByText('Weekend Club')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await page.getByLabel('Conversation options').click();
    await page.getByRole('button',{name:'Add Members'}).click();
    await expect(panel.getByLabel('Find people to add')).toBeVisible();
    await panel.getByLabel('Back to members').click();
    await back.click();
    await panel.getByLabel('Group icon',{exact:true}).setInputFiles('docs/screens/sign-in.png');
    await page.getByRole('button',{name:'Done',exact:true}).click();
    await expect.poll(() => panel.locator('.info-photo img').evaluate(img => img.naturalWidth)).toBe(512);
});

test('group details keep member permissions read-only and sender actions scoped to the group', async ({page}) => {
    await page.setViewportSize({width:320,height:620});
    await signIn(page,'mira');
    const panel = await openDetails(page, /Weekend Club/);
    await expect(panel.getByLabel('Change group icon')).toHaveCount(0);
    await capture(page,'group-phone');
    await panel.getByText('Group permissions').click();
    await expect(panel.getByRole('switch',{name:'Member polls'})).toBeDisabled();
    await expect(panel.getByLabel('Disappearing messages')).toBeDisabled();
    await capture(page,'group-permissions');
    expect(await panel.locator('.info-body').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    await page.keyboard.press('Escape');
    await panel.getByText('Members & roles').click();
    await expect(panel.getByText('Add members')).toHaveCount(0);
    await panel.getByLabel('Close panel').click();
    await page.getByRole('log').locator('button[title="Riya Sen"]').first().click();
    await expect(panel.getByRole('heading',{name:'Riya Sen'})).toBeVisible();
    await expect(panel.getByRole('button',{name:'Voice'})).toHaveCount(0);
    await expect(panel.getByText('In Weekend Club')).toBeVisible();
});

test('contact details open chat actions, shared content, alerts and mutual groups', async ({page}) => {
    await page.setViewportSize({width:390,height:844});
    await signIn(page,'riya');
    const panel = await openDetails(page,/Tara Roy/);
    const back = panel.getByLabel('Back to details');
    await expect(panel.getByText('Joined Vibely')).toBeVisible();
    await capture(page,'contact-details');
    await panel.getByText('Add to contacts').click();
    await page.getByRole('dialog',{name:'Save contact'}).getByText('Cancel').click();
    await panel.getByText('Media, files & links').click();
    for (const type of ['Files','Links','Voice','Media']) {
        await panel.getByRole('button',{name:new RegExp('^'+type)}).click();
        await expect(panel.getByRole('button',{name:new RegExp('^'+type)})).toHaveAttribute('aria-pressed','true');
        await expect(panel.getByText('Loading…')).toHaveCount(0);
        await expect(panel.getByRole('alert')).toHaveCount(0);
    }
    await back.click();
    await panel.getByText('Pinned messages').click();
    await expect(panel.getByText('No pinned messages yet')).toBeVisible();
    await back.click();
    await panel.getByText('Alerts').click();
    await panel.getByText('1 hour',{exact:true}).click();
    await expect(panel.getByText('1 hour',{exact:true})).toHaveAttribute('aria-pressed','true');
    await back.click();
    await panel.getByText('Muted').click();
    await panel.getByText('Off',{exact:true}).click();
    await expect(panel.getByText('Off',{exact:true})).toHaveAttribute('aria-pressed','true');
    await back.click();
    await panel.getByText('Search',{exact:true}).click();
    await expect(page.getByLabel('Search messages')).toBeVisible();
    await page.getByLabel('Close search').click();
    const open = () => page.locator('.thread-header').getByRole('button',{name:/Tara Roy/}).click();
    await open();
    await panel.getByText('Voice',{exact:true}).click();
    const setup = page.getByRole('dialog',{name:'Before you call'});
    await expect(setup.getByText('Start audio call')).toBeEnabled();
    await setup.getByLabel('Close',{exact:true}).click();
    await page.setViewportSize({width:1280,height:800});
    await open();
    await expect(panel.getByText('Joined Vibely')).toBeVisible();
    await capture(page,'contact-desktop');
    await panel.getByText('Groups in common').click();
    await panel.getByText('Weekend Club').click();
    await expect(page.locator('.thread-header')).toContainText('Weekend Club');
    await expect(panel).toHaveCount(0);
});
test('contact details save contacts and open the correct pinned message and link', async ({page,browser}) => {
    await Promise.all([signIn(page,'riya'), enrollRecipient(browser,'kabir')]);
    await page.locator('.chat-row').filter({hasText:'Kabir Bose'}).click();
    const input = page.getByRole('textbox',{name:'Message',exact:true});
    await input.fill('Meet here https://example.com/park');
    await input.press('Enter');
    const message = page.getByRole('log').locator('.message-touch').filter({hasText:'Meet here'});
    await message.hover();
    await message.getByTitle('Pin',{exact:true}).click();
    await expect(page.getByLabel('Jump to latest pin')).toBeVisible();
    const open = () => page.locator('.thread-header').getByRole('button',{name:/Kabir/}).click();
    await open();
    const panel = page.locator('dialog.chat-info');
    await panel.getByText('Add to contacts').click();
    const editor = page.getByRole('dialog',{name:'Save contact'});
    await editor.getByLabel('Contact name').fill('Kabir from work');
    await editor.getByRole('button',{name:'Save',exact:true}).click();
    await expect(panel.getByRole('heading',{name:'Kabir from work'})).toBeVisible();
    await panel.getByText('Media, files & links').click();
    await panel.getByRole('button',{name:/Links/}).click();
    await expect(panel.getByRole('link',{name:/example.com/})).toHaveAttribute('href','https://example.com/park');
    await panel.getByLabel('Back to details').click();
    await panel.getByText('Pinned messages').click();
    await panel.getByText(/Meet here/).click();
    await expect(page.locator('.jump-highlight')).toContainText('Meet here');
    await open();
    await panel.getByText('Pinned messages').click();
    await panel.getByLabel('Unpin message').click();
    await expect(panel.getByText('Message unpinned')).toBeVisible();
    await expect(panel.getByText('No pinned messages yet')).toBeVisible();
    await panel.getByLabel('Close panel').click();
    await page.getByLabel('Conversation options').click();
    await page.getByRole('button',{name:'Remove contact'}).click();
    await page.getByRole('dialog',{name:'Remove contact?'}).getByRole('button',{name:'Remove',exact:true}).click();
    await expect(page.locator('.thread-header')).toContainText('Kabir Bose');
});
test('sharing tray, quick actions and fixed and live locations work between two chats', async ({ page, context, browser, baseURL }) => {
    await page.setViewportSize({ width: 810, height: 693 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 28.5945, longitude: 77.22, accuracy: 12 });
    await signIn(page, 'riya');
    await page.getByRole('button', { name: /Weekend Club/ }).click();
    await page.getByTitle('Attach file').click();
    const tray = page.getByRole('group', { name: 'Share and create' });
    await expect(tray.getByRole('button', { name: 'Poll' })).toBeInViewport();
    await capture(page, 'share-tray');
    await page.keyboard.press('Escape');
    await expect(tray).toBeHidden();
    const bubble = page.getByRole('log').locator('.message-touch').last();
    await bubble.scrollIntoViewIfNeeded();
    await bubble.hover();
    const bar = bubble.getByLabel('Message actions');
    await expect(bar).toHaveCSS('opacity','1');
    if (process.env.VIBELY_CAPTURE === '1') await page.screenshot({ path:'docs/screens/message-actions.png', animations:'disabled' });
    await bar.getByTitle('React').click();
    await expect(page.getByRole('dialog',{name:'React to message'})).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /Mira Shah/ }).first().click();
    await expect(page.locator('.thread-header').getByRole('heading', {name:'Mira Shah'})).toBeVisible();
    await page.setViewportSize({ width: 360, height: 740 });
    await expect(page.getByLabel('Back to chats')).toBeVisible();
    await expect(page.getByRole('log').locator('.message-touch').first()).toBeVisible();
    const open = async () => {
        await page.getByTitle('Attach file').click();
        await tray.getByRole('button', { name: 'Location' }).click({timeout: 4000});
    };
    await open();
    await page.getByRole('button',{name:'Send current location'}).click();
    const link = p => p.getByRole('link', { name: 'Open location in OpenStreetMap' });
    await expect(link(page)).toHaveAttribute('href', /28.5945/);
    const other = await browser.newContext({ baseURL });
    try {
        const peer = await other.newPage();
        await signIn(peer, 'mira');
        await peer.getByRole('button', { name: /Riya Sen/ }).first().click();
        await expect(link(peer)).toHaveCount(1);
        await open();
        await page.getByRole('button',{name:/Live location/}).click();
        const choices = page.getByRole('group', {name:'Share for'});
        await expect(choices.getByRole('button')).toHaveCount(6);
        await choices.getByText('30 min').click();
        await capture(page,'share-location');
        await page.getByRole('button',{name:'Share live location'}).click();
        await expect(link(peer)).toHaveCount(2);
        await page.getByLabel('Back to chats').click();
        await page.getByRole('button',{name:/Weekend Club/}).click();
        await context.setGeolocation({ latitude:28.6, longitude:77.25, accuracy:10 });
        await expect(link(peer).last()).toHaveAttribute('href', /28.6&mlon=77.25/, {timeout: 17000});
        await capture(peer, 'location-message');
        await page.getByRole('button',{name:'Stop sharing'}).click();
        await expect(peer.getByRole('log')).toContainText('Live location ended');
        await expect(link(peer)).toHaveCount(1);
        await expect(link(peer)).toHaveAttribute('href', /28.5945/);
    } finally { await other.close(); }
});
test('scheduled photos and videos use the same encoder as direct uploads and documents keep the original bytes', async ({ page, request }) => {
    test.setTimeout(60000);
    await page.setViewportSize({width:390,height:844});
    await signIn(page,'tara');
    await page.getByRole('button',{name:/Riya Sen/}).first().click();
    await expect(page.getByRole('heading',{name:'Riya Sen'})).toBeVisible();
    const choose = async (button, file) => {
        const event = page.waitForEvent('filechooser');
        await button.click();
        await (await event).setFiles(file);
    };
    const attach = async name => {
        await page.getByTitle('Attach file').click();
        return page.getByLabel('Share and create').getByRole('button',{ name,exact:true });
    };
    const submit = async scheduled => {
        const path = scheduled ? '/messages/scheduled' : '/messages/send';
        const event = page.waitForResponse(r => r.url().endsWith(path) && r.request().method()==='POST');
        if (scheduled) await page.getByText('Schedule it',{exact:true}).click();
        else await page.getByLabel('Send message',{exact:true}).click();
        const response = await event;
        expect(response.status(), response.ok() ? undefined : await response.text()).toBe(201);
        const body = await response.json();
        return scheduled ? body.scheduledMessage : body.message;
    };
    await (await attach('Schedule')).click();
    const picker = page.getByRole('dialog',{name:'Schedule message'});
    await choose(picker.getByText('Photo or video'), {
        name:'photo.png',mimeType:'image/png',buffer:await readFile('docs/screens/sign-in.png'),
    });
    await expect(picker.getByAltText('Photo to schedule')).toBeVisible();
    await picker.getByLabel('Caption').fill('Meet here tomorrow');
    await capture(page,'schedule-photo');
    const photo = await submit(true);
    expect(photo.type).toBe('image');
    expect(photo.text).toBe('Meet here tomorrow');
    await expect(picker).toBeHidden();

    // Playwright runs with synthetic media devices. Exercise both video and sound.
    const recording = await page.evaluate(async () => {
        const stream = await navigator.mediaDevices.getUserMedia({video:{width:1280,height:720},audio:true});
        const recorder = new MediaRecorder(stream,{mimeType:'video/webm',videoBitsPerSecond:6000000});
        const clip = new Promise(resolve => {
            recorder.ondataavailable = async e => resolve([...new Uint8Array(await e.data.arrayBuffer())]);
        });
        recorder.start();
        await new Promise(resolve => setTimeout(resolve,1800));
        recorder.stop();
        stream.getTracks().forEach(track=>track.stop());
        return clip;
    });
    const file = {name:'clip.webm',mimeType:'video/webm',buffer:Buffer.from(recording)};
    await choose(await attach('Gallery'),file);
    await page.getByLabel('Schedule attachment').click();
    await expect(picker).toContainText('clip.webm');
    const later = await submit(true);
    expect(later.type).toBe('video');
    const bytes = async message => (await request.get(message.fileUrl)).body();
    expect((await bytes(later)).equals(file.buffer)).toBe(false);
    await choose(await attach('Gallery'),file);
    const sent = await submit(false);
    expect(sent.type).toBe('video');
    expect(sent.fileSize).toBeLessThan(file.buffer.length);
    expect(later.fileSize).toBeLessThan(file.buffer.length);
    expect((await bytes(sent)).equals(file.buffer)).toBe(false);
    const video = page.getByRole('log').locator('video').last();
    await expect.poll(() => video.evaluate(el => el.videoWidth)).toBeGreaterThan(0);
    await video.evaluate(el => el.play());
    await expect.poll(() => video.evaluate(el => el.webkitAudioDecodedByteCount)).toBeGreaterThan(0);

    await choose(await attach('Document'),file);
    const document = await submit(false);
    expect(document.type).toBe('document');
    expect((await bytes(document)).equals(file.buffer)).toBe(true);
    await (await attach('Schedule')).click();
    await choose(picker.getByText('Document',{exact:true}),file);
    const scheduled = await submit(true);
    expect(scheduled.type).toBe('document');
    expect((await bytes(scheduled)).equals(file.buffer)).toBe(true);
});
test('denying a location or selecting an undecodable video never sends a fallback', async ({page}) => {
    await page.setViewportSize({width:320,height:660});
    await page.addInitScript(() => {
        window.locationRequests = 0;
        Object.defineProperty(navigator,'geolocation',{value:{
            getCurrentPosition(_ok, fail) {
                window.locationRequests++;
                fail({code:1});
            },
        }});
    });
    await signIn(page,'riya');
    await page.getByRole('button',{name:/Weekend Club/}).click();
    let sent = 0;
    page.on('request', r => {
        if (r.method()==='POST' && /\/messages\/(send|location|scheduled)$/.test(r.url())) sent++;
    });
    await page.getByTitle('Attach file').click();
    const tray = page.getByLabel('Share and create');
    await tray.getByText('Location',{exact:true}).click();
    const panel = page.getByRole('dialog',{name:'Share location'});
    await expect(panel).toBeVisible();
    expect(await page.evaluate(()=>window.locationRequests)).toBe(0);
    await panel.getByText('Send current location').click();
    await expect(panel.getByRole('alert')).toContainText('Location access is off');
    expect(await page.evaluate(()=>window.locationRequests)).toBe(1);
    await page.keyboard.press('Escape');
    await page.getByTitle('Attach file').click();
    const event = page.waitForEvent('filechooser');
    await tray.getByText('Gallery').click();
    await (await event).setFiles({name:'broken.mp4',mimeType:'video/mp4',buffer:Buffer.from('unreadable')});
    await page.getByLabel('Send message',{exact:true}).click();
    await expect(page.getByLabel('Attachment preview').getByRole('alert')).toContainText('Choose Document');
    await page.getByLabel('Remove attachment').click();
    expect(sent).toBe(0);
});
test('mobile landing navigation, feature preview and required signup consent', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const menu = page.getByRole('button', { name: 'Open navigation' });
    await menu.click();
    await page.getByRole('link', { name: 'Features', exact: true }).click();
    await expect(page.locator('#features')).toBeInViewport();
    await page.getByRole('button', { name: 'Group plans' }).click();
    await page.getByRole('button', { name: 'Going', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('You, Mira and Leo are going');
    await page.getByText('How long do I stay signed in?').click();
    await expect(page.getByText(/A new sign-in lasts up to 30 days/)).toBeVisible();
    await page.getByRole('link', { name: 'Back to top' }).click();
    await page.getByRole('link', { name: 'Start chatting' }).click();
    await expect(page).toHaveURL(/\/signup$/);
    const agreement = page.getByRole('checkbox', { name: /I agree to the Terms and Conditions/ });
    const submit = page.getByRole('button', { name: 'Create Account', exact: true });
    await page.getByLabel('Full name').fill('Sam Lee');
    await page.getByLabel('Email address').fill(randomUUID() + '@example.com');
    const password = page.getByLabel('Password', { exact: true });
    await password.fill('fixture1');
    await expect(agreement).not.toBeChecked();
    await expect(submit).toBeDisabled();
    await page.getByRole('button', { name: 'Terms and Conditions' }).click();
    await expect(page.getByRole('dialog')).toContainText('Version 1.0');
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(agreement).not.toBeChecked();
    await expect(page.getByLabel('Full name')).toHaveValue('Sam Lee');
    await agreement.check();
    for (const invalid of ['short12', 'abcdefgh']) {
        await password.fill(invalid);
        await submit.click();
        await expect(password).toBeFocused();
        expect(await password.evaluate(input => input.validity.valid)).toBe(false);
    }
    await password.fill('fixture1');
    expect(await password.evaluate(input => input.validity.valid)).toBe(true);
    await submit.click();
    await expect(page.getByRole('heading', { name: 'Verify Your Email' })).toBeVisible();
});

test('returning to the homepage restores the inbox and expired credentials show the landing page', async ({ page }) => {
    await signIn(page, 'riya');
    const inbox = page.getByRole('button', { name: /Profile and settings for @riya/ });
    const landing = page.getByRole('heading', { name: /A little closer/ });
    await page.goto('/');
    await expect(inbox).toBeVisible();
    await expect(landing).toHaveCount(0);

    // Simulate the usual return after the 15-minute access token has expired.
    await page.route('**/auth/me', route => route.fulfill({
        status: 401, json: { code: 'TOKEN_EXPIRED' },
    }), { times: 1 });
    const refreshed = page.waitForResponse(response => response.url().endsWith('/auth/refresh'));
    await page.reload();
    expect((await refreshed).ok()).toBeTruthy();
    await expect(inbox).toBeVisible();

    await page.evaluate(() => localStorage.removeItem('accessToken'));
    await page.reload();
    await expect(inbox).toBeVisible();
    expect(await page.evaluate(() => !!localStorage.getItem('accessToken'))).toBe(true);

    await page.evaluate(() => {
        localStorage.removeItem('accessToken');
        localStorage.setItem('refreshToken', 'no-longer-valid');
    });
    await page.goto('/');
    await expect(landing).toBeVisible();
    await expect(inbox).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('refreshToken'))).toBeNull();
});
test('signed-in users can read the public policies and return to chats', async ({ page }) => {
    await signIn(page, 'riya');
    await page.getByTitle('Profile and settings').click();
    const profile = page.getByRole('dialog', { name: 'Profile and settings' });
    await expect(profile.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
    await page.goto('/privacy');
    await expect(page.locator('h1')).toHaveText('Privacy Policy');
    await page.locator('header').getByRole('link', { name: 'Open chats' }).click();
    await expect(page.getByRole('button', { name: /Profile and settings for @riya/ })).toBeVisible();
});

test('mandatory encryption waits for enrollment and keeps normal text and drafts off the wire', async ({page,browser,baseURL}) => {
    const other = await browser.newContext({baseURL});
    try {
        const peer = await other.newPage();
        const secret = 'private chat ' + randomUUID();
        const requests = [];
        page.on('request', req => requests.push(req.postData() || ''));
        page.on('websocket', ws => ws.on('framesent', frame => requests.push(String(frame.payload))));
        await signIn(page, 'dina', /Isla Park/);
        await page.getByRole('button',{name:/Isla Park/}).first().click();
        const composer = page.getByRole('textbox',{name:'Message',exact:true});
        await composer.fill(secret);
        await page.waitForTimeout(900);
        await composer.press('Enter');
        await expect(page.getByText(/Waiting for Isla Park/)).toBeVisible({timeout:10000});
        await Promise.all([
            peer.waitForResponse(r => r.url().endsWith('/security/key') && r.request().method() === 'POST' && r.ok()),
            signIn(peer,'isla',/Dina Patel/),
        ]);
        await peer.getByRole('button',{name:/Dina Patel/}).first().click();
        await page.getByRole('button',{name:'Retry',exact:true}).click();
        await expect(peer.getByText(secret,{exact:true})).toBeVisible();
        await expect(page.getByText('End-to-end encrypted',{exact:true})).toBeVisible();
        expect(requests.join('')).not.toContain(secret);
        expect(requests.some(body => body.includes('"ciphertext"'))).toBe(true);
    } finally { await other.close(); }
});

test('mandatory encryption protects group plans, polls and locations for three enrolled devices', async ({page,browser,baseURL}) => {
    const contexts = await Promise.all([browser.newContext({baseURL}),browser.newContext({baseURL})]);
    try {
        const pages = [page, ...await Promise.all(contexts.map(c => c.newPage()))];
        const ids = await Promise.all(pages.map(async (device,i) => {
            await signIn(device,['mona','gina','elle'][i], /Test club/);
            await expect.poll(() => device.evaluate(async () => (await import('/src/store/usePrivacy.js')).default.getState().mode)).toBe('ready');
            return device.evaluate(async () => (await import('/src/store/useAuthStore.js')).default.getState().user._id);
        }));
        const secret = randomUUID();
        const wire = [];
        page.on('request', req => wire.push(req.postData() || ''));
        const group = await page.evaluate(async ({participants,secret}) => {
            const api = (await import('/src/api/axios.js')).default;
            const {protectPlan,encryptPoint} = await import('/src/utils/privateChat.js');
            const {chat} = (await api.post('/chats/group',{name:'Photo club',participants})).data;
            const id = chat._id;
            const url = '/planning/' + id;
            await api.post(url,{action:'enable'});
            await api.post(url,await protectPlan(id,{action:'create',title:secret,location:'Gate '+secret,
                timeZone:'UTC',startsAt:new Date(Date.now()+86400000).toISOString()}));
            await api.post(url,await protectPlan(id,{action:'decide',title:'Decision '+secret}));
            const store = (await import('/src/store/useChatStore.js')).default;
            await store.getState().createPoll(id,secret,['A'+secret,'B'+secret]);
            const envelope = await encryptPoint(id,{latitude:12.34567,longitude:30,accuracy:4});
            await api.post('/messages/location',{chatId:id,minutes:0,envelope});
            return id;
        },{participants:ids.slice(1),secret});
        expect(wire.join('')).not.toContain(secret);
        expect(wire.join('')).not.toContain('12.34567');
        const result = await pages[1].evaluate(async id => {
            const api = (await import('/src/api/axios.js')).default;
            const {readPlan,readPoint,readChat} = await import('/src/utils/privateChat.js');
            const raw = (await api.get('/planning/'+id)).data;
            const board = await readPlan(id,raw);
            const {messages} = (await api.get('/messages/'+id)).data;
            const poll = await readChat(messages.find(m=>m.type==='poll'));
            const location = messages.find(m=>m.type==='location');
            const coords = await readPoint(location,(await api.get('/messages/'+location._id+'/location')).data.envelope);
            return [board.plan.title,board.plan.location,board.decisions[0].title,poll.text,poll.poll[0].text,coords.latitude];
        }, group);
        expect(result).toEqual([secret,'Gate '+secret,'Decision '+secret,secret,'A'+secret,12.34567]);
    } finally { await Promise.all(contexts.map(c => c.close())); }
});
async function simulateDisplay(peer) {
    await peer.evaluate(()=>{
        navigator.mediaDevices.getDisplayMedia = async ({audio})=>{
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            canvas.width=640;
            canvas.height=360;
            const stream = canvas.captureStream(10);
            const audioContext = new AudioContext();
            const oscillator = audioContext.createOscillator();
            const destination = audioContext.createMediaStreamDestination();
            oscillator.connect(destination);
            oscillator.start();
            if (audio) stream.addTrack(destination.stream.getAudioTracks()[0]);
            const draw=()=>{
                ctx.fillRect(0,0,640,360);
                if (stream.active) requestAnimationFrame(draw);
                else audioContext.close();
            };
            draw();
            window.presentation=stream;
            return stream;
        };
    });
}

test('an answering voice caller can present video and mute shared sound independently', async ({page,browser}) => {
    const context = await browser.newContext();
    try {
        const peer = await context.newPage();
        await Promise.all([signIn(page,'riya'),signIn(peer,'tara')]);
        await page.getByRole('button',{name:/Tara Roy/}).click();
        await page.getByTitle('Audio call',{exact:true}).click();
        await page.getByRole('button',{name:'Start audio call'}).click();
        await peer.getByLabel('Accept',{exact:true}).click();
        for (const client of [page,peer]) {
            await expect(client.getByLabel('Connection quality')).toContainText('Direct',{timeout:10000});
            await client.getByLabel('Connection quality').click();
            await expect(client.locator('.vc-code code')).toBeVisible();
        }
        expect(await peer.locator('.vc-code code').innerText()).toBe(await page.locator('.vc-code code').innerText());
        await peer.getByLabel('Close panel').click();
        await page.getByLabel('Close panel').click();
        await simulateDisplay(peer);
        await peer.getByLabel('Share',{exact:true}).click();
        await peer.getByText('Choose screen').click();
        await expect.poll(()=>page.locator('.vc-tile video').evaluateAll(v=>v[0]?.videoWidth || 0)).toBeGreaterThan(0);
        const screen = page.locator('.vc-tile[data-share=true] video');
        const surface = page.locator('.vc-zoom-surface');
        await page.getByLabel('Zoom in').click();
        await expect(page.getByLabel('Reset zoom')).toHaveText('150%');
        await surface.hover();
        await page.mouse.wheel(0,-5000);
        await expect(page.getByLabel('Reset zoom')).toHaveText('800%');
        const offset = () => screen.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).m41);
        const before = await offset();
        await page.mouse.down();
        await page.mouse.move(420,330,{steps:5});
        await page.mouse.up();
        await expect.poll(offset).toBeLessThan(before);
        await page.getByLabel('Zoom out').click();
        await expect(page.getByLabel('Reset zoom')).toHaveText('533%');
        await page.getByLabel('Reset zoom').click();
        await expect(screen).toHaveCSS('transform','none');
        await expect(peer.getByLabel('Zoom in')).toHaveCount(0);
        await peer.getByLabel('Mute',{exact:true}).click();
        const sound=()=>peer.evaluate(()=>window.presentation.getAudioTracks()[0].enabled);
        expect(await sound()).toBe(true);
        await peer.getByText('Mute shared audio').click();
        expect(await sound()).toBe(false);
        await peer.getByText('Share audio').click();
        expect(await sound()).toBe(true);
        await peer.evaluate(()=>window.presentation.getVideoTracks()[0].dispatchEvent(new Event('ended')));
        await expect(page.locator('.vc-tile video')).toHaveCount(0);
        await expect(peer.getByLabel('Unmute',{exact:true})).toBeVisible();
        expect(await peer.evaluate(()=>window.presentation.active)).toBe(false);
        await page.getByLabel('End call',{exact:true}).click();
    } finally { await context.close(); }
});
test('encrypted group video keeps decoding across joins and departures', async ({page,browser}) => {
    test.skip(process.env.VIBELY_TEST_SFU!=='1' && process.env.VIBELY_TEST_CLOUD!=='1','Needs an explicit LiveKit test configuration.');
    test.setTimeout(70000);
    const second = await browser.newContext({viewport:{width:390,height:844}});
    const third = await browser.newContext({viewport:{width:820,height:1060}});
    try {
        const a = await second.newPage(), b = await third.newPage();
        await Promise.all([signIn(page,'riya'),signIn(a,'tara'),signIn(b,'kabir')]);
        await page.getByRole('button',{name:/Weekend Club/}).click();
        await page.getByTitle('Start group video call').click();
        await page.getByText('Start video call',{exact:true}).click();
        await expect(page.getByLabel('Connection quality')).toContainText('Encrypted room');
        const verify = async (client,count)=>{
            await expect(client.locator('.vc-title')).toContainText(count+' in call',{timeout:15000});
            const streams = client.locator('.vc-tile video');
            await expect(streams).toHaveCount(count,{timeout:15000});
            const frames = () => streams.evaluateAll(elements=>elements.map(v=>v.getVideoPlaybackQuality().totalVideoFrames));
            const before = await frames();
            await expect.poll(async()=> (await frames()).filter((n,i)=>n>before[i]+2).length,{timeout:15000}).toBe(count);
        };
        await a.getByLabel('Join',{exact:true}).click();
        await verify(a,2);
        await b.getByLabel('Join',{exact:true}).click();
        await Promise.all([verify(a,3),verify(page,3),verify(b,3)]);
        await page.getByLabel('Focus on Tara Roy').click();
        await expect(page.locator('.vc-tile video')).toHaveCount(1);
        await page.getByText('Show grid').click();
        await verify(page,3);
        await simulateDisplay(page);
        await page.getByLabel('Cam off',{exact:true}).click();
        await page.getByLabel('Mute',{exact:true}).click();
        await page.getByLabel('Share',{exact:true}).click();
        await page.getByText('Choose screen').click();
        await expect(a.locator('.vc-tile[data-share=true] video')).toBeVisible({timeout:10000});
        await page.getByLabel('Stop',{exact:true}).click();
        await expect(a.locator('.vc-tile[data-share=true]')).toHaveCount(0);
        await expect.poll(()=>page.locator('audio').count()).toBe(2);
        await expect(page.getByLabel('Unmute',{exact:true})).toBeVisible();
        await page.getByLabel('Cam on',{exact:true}).click();
        await page.getByLabel('Unmute',{exact:true}).click();
        await verify(a,3);
        await b.getByLabel('End call',{exact:true}).click();
        await Promise.all([verify(page,2),verify(a,2)]);
        await page.getByLabel('End call',{exact:true}).click();
        await expect(a.getByLabel('End call',{exact:true})).toHaveCount(0);
    } finally { await second.close(); await third.close(); }
});
test('managed TURN carries one-to-one video and audio on both devices', async ({page,browser})=>{
    test.skip(process.env.VIBELY_TEST_CLOUD!=='1','Opt in to LiveKit Cloud media usage.');
    test.setTimeout(75000);
    const tablet=await browser.newContext({viewport:{width:820,height:1060},hasTouch:true});
    try {
        const peer=await tablet.newPage();
        await page.setViewportSize({width:390,height:844});
        const clients=[page,peer];
        for (const client of clients) {
            await client.addInitScript(()=>{
                window.callConnections=[];
                window.RTCPeerConnection=class extends window.RTCPeerConnection {
                    constructor(...args) {
                        super(...args);
                        window.callConnections.push(this);
                    }
                };
            });
        }
        await Promise.all([signIn(page,'cleo',/Nico Dale/),signIn(peer,'nico',/Cleo Rose/)]);
        await page.getByRole('button',{name:/Nico Dale/}).click();
        await page.getByTitle('Video call',{exact:true}).click();
        await expect(page.locator('.lobby-network')).toContainText(/relay/i);
        await page.getByRole('button',{name:'Start video call'}).click();
        await peer.getByRole('button',{name:'Accept',exact:true}).click();
        await Promise.all(clients.map(async client=>{
            await expect(client.getByLabel('Connection quality')).toContainText('Encrypted room');
            await expect.poll(()=>client.evaluate(async ()=>{
                const video=document.querySelector('.vc-tile video');
                const audio=document.querySelector('audio');
                if (!video?.videoWidth || video.currentTime<1 || !audio || audio.paused || audio.currentTime<1) return false;
                const routes=[];
                for (const pc of window.callConnections) {
                    if (pc.connectionState!=='connected') continue;
                    const stats=await pc.getStats();
                    for (const row of stats.values()) {
                        if (row.type!=='transport'||!row.selectedCandidatePairId) continue;
                        const pair=stats.get(row.selectedCandidatePairId);
                        const local=stats.get(pair.localCandidateId);
                        const derived=local.candidateType==='prflx' &&
                            (/^turns:/.test(local.url) && local.relayProtocol==='tls' ||
                            /^turn:/.test(local.url) && ['udp','tcp'].includes(local.relayProtocol));
                        routes.push(pc.getConfiguration().iceTransportPolicy==='relay' &&
                            (local.candidateType==='relay'||derived));
                    }
                }
                return routes.length>0 && routes.every(Boolean);
            }),{timeout:35000}).toBe(true);
        }));
        await page.getByLabel('Cam off',{exact:true}).click();
        await expect(peer.locator('.vc-tile video')).toHaveCount(0);
        await page.getByLabel('Cam on',{exact:true}).click();
        await expect.poll(()=>peer.locator('.vc-tile video').evaluateAll(nodes=>nodes[0]?.videoWidth||0),
            {timeout:10000}).toBeGreaterThan(0);
        await page.getByLabel('End call',{exact:true}).click();
        await expect(peer.getByLabel('End call',{exact:true})).toHaveCount(0);
        const record=page.getByRole('log').locator('.thread-call');
        await expect(record).toContainText(/video call.*Outgoing · .*sec/i);
        await expect(record).not.toContainText(/Group/i);

        // An audio-only call starts without a video publication. The answering
        // device must still be able to start and stop a presentation.
        await page.getByTitle('Audio call',{exact:true}).click();
        await page.getByRole('button',{name:'Start audio call'}).click();
        await peer.getByRole('button',{name:'Accept',exact:true}).click();
        for (const client of clients) {
            await expect(client.getByLabel('Connection quality')).toContainText('Encrypted room');
            await expect.poll(()=>client.locator('audio').evaluateAll(nodes=>nodes.some(a=>!a.paused && a.currentTime>0)),
                {timeout:15000}).toBe(true);
        }
        await simulateDisplay(peer);
        await peer.getByLabel('Share',{exact:true}).click();
        await peer.getByText('Choose screen').click();
        await expect.poll(()=>page.locator('.vc-tile video').evaluateAll(nodes=>nodes[0]?.videoWidth||0),
            {timeout:15000}).toBeGreaterThan(0);
        await peer.getByText('Mute shared audio').click();
        expect(await peer.evaluate(()=>window.presentation.getAudioTracks()[0].enabled)).toBe(false);
        await peer.getByLabel('Stop',{exact:true}).click();
        await expect(page.locator('.vc-tile video')).toHaveCount(0);
        await peer.getByLabel('End call',{exact:true}).click();
        await expect(page.getByLabel('End call',{exact:true})).toHaveCount(0);
    } finally { await tablet.close(); }
});

// Cold reads still need to retry and batch on browsers with no saved copies.
async function clearOfflineCopies(page) {
    await page.getByTitle('Profile and settings').click();
    await page.getByRole('button',{name:/Offline storage/}).click();
    await page.getByRole('button',{name:'Clear offline copies'}).click();
    await page.getByRole('button',{name:'Clear copies',exact:true}).click();
    await expect(page.getByText(/Offline copies cleared/)).toBeVisible();
    await page.getByLabel('Close profile').click();
}

test('encrypted text and photos recover from interrupted reads without a placeholder label', async ({page,browser}) => {
    const peer = await browser.newPage({viewport:{width:390,height:800}});
    try {
        const registered = p => p.waitForResponse(r => r.url().endsWith('/security/key') && r.ok() && r.request().method()==='POST');
        await Promise.all([registered(page),registered(peer),signIn(page,'sana',/Noel Reed/),signIn(peer,'noel',/Sana Ray/)]);
        await page.getByRole('button',{name:/Noel Reed/}).first().click();
        await peer.getByRole('button',{name:/Sana Ray/}).first().click();
        const sent = page.getByRole('log');
        const received = peer.getByRole('log');
        const interrupt = times => peer.route(/\/api\/security\/letters\/[a-f0-9]{24}$/,
            route => route.fulfill({status:503,json:{error:'Try again'}}), {times});
        const note = 'Meet at the bridge ' + randomUUID();
        await interrupt(1);
        const input = page.getByRole('textbox',{name:'Message',exact:true});
        await input.fill(note);
        await input.press('Enter');
        await expect(sent).toContainText(note);
        await expect(received).toContainText(note);

        // A longer outage offers an icon to reload the photo without resending it.
        await interrupt(2);
        const choose = page.waitForEvent('filechooser');
        await page.getByTitle('Attach file').click();
        await page.getByRole('button',{name:'Gallery'}).click();
        await (await choose).setFiles('docs/screens/sign-in.png');
        await page.getByLabel('Send message').click();
        await expect(sent.getByLabel('Open photo')).toBeVisible();
        const retry = received.getByRole('button',{name:'Retry loading message'});
        await expect(retry).toBeVisible();
        await expect(retry).toHaveText('');
        await expect(received).not.toContainText('Earlier message');
        await retry.click();
        await expect(received.getByLabel('Open photo')).toBeVisible();
        await expect(retry).toHaveCount(0);
        await expect(sent).not.toContainText('Earlier message');
        await expect(received.getByText(note,{exact:true})).toHaveCount(1);

        // Reopening the chat should retry one interrupted batch as a single request.
        await input.fill('Here is the entrance');
        await input.press('Enter');
        await expect(received).toContainText('Here is the entrance');
        await peer.getByLabel('Back to chats').click();
        await clearOfflineCopies(peer);
        let batches = 0;
        await peer.route('**/security/letters/*/batch', route => ++batches === 1
            ? route.fulfill({status:503,json:{error:'Try again'}}) : route.continue());
        await peer.reload();
        await expect(peer.locator('.chat-row').filter({hasText:'Sana Ray'})).toContainText('Here is the entrance');
        await peer.getByRole('button',{name:/Sana Ray/}).first().click();
        await expect(received).toContainText(note);
        await expect(received.getByLabel('Open photo')).toBeVisible();
        await expect(received).toContainText('Here is the entrance');
        expect(batches).toBe(2);

        // A device added after the send needs the original key for this history.
        const fresh = await browser.newPage();
        try {
            await Promise.all([registered(fresh),signIn(fresh,'noel',/Sana Ray/)]);
            await fresh.getByRole('button',{name:/Sana Ray/}).first().click();
            const history = fresh.getByRole('log');
            const locked = history.getByRole('button',{name:'Sync earlier messages'});
            await expect(locked).toHaveCount(1);
            await expect(history).not.toContainText('Earlier message');
            await expect(history).not.toContainText(note);
            await expect(history.getByLabel('Open photo')).toHaveCount(0);
            await locked.first().click();
            await expect(fresh.getByRole('dialog',{name:'Link this device'})).toBeVisible();
            await expect(fresh.getByLabel('Key backup')).toHaveCount(0);
            await peer.getByRole('button',{name:'Decline',exact:true}).click();
            await expect(fresh.getByRole('button',{name:'Request approval'})).toBeVisible();
            await expect(history).not.toContainText(note);
            await fresh.getByRole('button',{name:'Request approval'}).click();
            await peer.getByRole('button',{name:'Approve device'}).click();
            await expect(history).toContainText(note);
            await expect(history.getByLabel('Open photo')).toBeVisible();
            await fresh.reload();
            await fresh.getByRole('button',{name:/Sana Ray/}).first().click();
            await expect(history).toContainText(note);
            await expect(locked).toHaveCount(0);
            const tablet = await browser.newPage({viewport:{width:800,height:920}});
            try {
                await Promise.all([registered(tablet),signIn(tablet,'noel',/Sana Ray/)]);
                await tablet.getByRole('button',{name:/Sana Ray/}).first().click();
                await fresh.getByRole('button',{name:'Approve device'}).click();
                await expect(tablet.getByRole('log')).toContainText(note);
                await expect(tablet.getByRole('log').getByLabel('Open photo')).toBeVisible();
            } finally { await tablet.close(); }
        } finally { await fresh.close(); }
    } finally { await peer.close(); }
});

test('startup shows app skeleton, hides decrypting copy, and previews sent photos and documents with download', async ({ page, browser, baseURL }) => {
    // 1. Slow session restore shows the frontend skeleton instead of "Loading Vibely...".
    let releaseAuth;
    const authGate = new Promise(resolve => { releaseAuth = resolve; });
    await page.addInitScript(() => {
        if (!sessionStorage.getItem('skeleton-test-done')) {
            sessionStorage.setItem('skeleton-test-done', '1');
            localStorage.setItem('accessToken', 'pending-token');
            localStorage.setItem('refreshToken', 'pending-refresh');
        }
    });
    await page.route('**/api/auth/me', async route => {
        await authGate;
        await route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'Expired' }) });
    }); // Cover both initialization effects in development Strict Mode.
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.app-skeleton')).toBeVisible();
    await expect(page.getByText('Loading Vibely...', { exact: true })).toHaveCount(0);
    releaseAuth();
    await expect(page.getByRole('heading', { name: /A little closer/ })).toBeVisible();
    await page.unroute('**/api/auth/me');

    // Refreshing the landing page while signed out must never flash the chats skeleton.
    await page.addInitScript(() => {
        window.__sawAppSkeleton = false;
        const check = () => {
            if (document.querySelector('.app-skeleton')) window.__sawAppSkeleton = true;
        };
        const observer = new MutationObserver(check);
        observer.observe(document.documentElement, { childList: true, subtree: true });
        document.addEventListener('DOMContentLoaded', check);
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: /A little closer/ })).toBeVisible();
    expect(await page.evaluate(() => window.__sawAppSkeleton)).toBe(false);

    const other = await browser.newContext({ baseURL });
    try {
        const peer = await other.newPage();
        // Prepare a real 2-page PDF to verify sent PDF inline preview, paging, zoom, and download.
        const pdfPage = await other.newPage();
        await pdfPage.setContent(`
            <article style="padding:40px;font-family:sans-serif"><h1>Trail Plan</h1><p>Meet at Gate 3 at 8 AM.</p></article>
            <article style="break-before:page;padding:40px;font-family:sans-serif"><h1>Page Two</h1><p>Bring tea and camera gear.</p></article>
        `);
        const pdfBuffer = await pdfPage.pdf();
        await pdfPage.close();

        const registered = device => device.waitForResponse(r => r.url().endsWith('/security/key') &&
            r.request().method() === 'POST' && r.ok());
        await Promise.all([registered(page), registered(peer),
            signIn(page, 'cleo', /Nico Dale/), signIn(peer, 'nico', /Cleo Rose/)]);
        await page.getByRole('button', { name: /Nico Dale/ }).first().click();
        await peer.getByRole('button', { name: /Cleo Rose/ }).first().click();

        // 2. Sending encrypted text displays immediately without "Decrypting…".
        const note = 'Instant note ' + randomUUID();
        const composer = page.getByRole('textbox',{name:'Message',exact:true});
        await composer.fill(note);
        await composer.press('Enter');
        await expect(page.getByRole('log').getByText(note, { exact: true })).toBeVisible();
        await expect(page.getByText(/Decrypting/)).toHaveCount(0);
        await expect(peer.getByRole('log').getByText(note, { exact: true })).toBeVisible();
        await expect(peer.getByText(/Decrypting/)).toHaveCount(0);
        for (const device of [page, peer]) {
            await expect(device.locator('.chat-row').filter({hasText:/Cleo Rose|Nico Dale/})).toContainText('Instant note');
            await expect(device.getByRole('log')).not.toContainText('End-to-end encrypted');
        }

        // 3. Sending an encrypted photo (even with image/jpg alias) opens in the lightbox viewer with zoom and download.
        const imgBuffer = await readFile('docs/screens/sign-in.png');
        const imgChooser = page.waitForEvent('filechooser');
        await page.getByTitle('Attach file').click();
        await page.getByRole('button', { name: 'Gallery' }).click();
        await (await imgChooser).setFiles({ name: 'shared-shot.png', mimeType: 'image/png', buffer: imgBuffer });
        await page.getByLabel('Send message').click();
        const senderHistory = page.getByRole('log');
        const peerHistory = peer.getByRole('log');
        await expect(senderHistory.getByLabel('Open photo')).toBeVisible();
        await senderHistory.getByLabel('Open photo').click();
        await expect.poll(() => page.getByAltText('Full size').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
        const photoDownload = page.waitForEvent('download');
        await page.getByLabel('Download photo').click();
        const galleryName = (await photoDownload).suggestedFilename();
        expect(galleryName).toMatch(/^IMG-\d{8}-\d{6}-VB\d{4,}\.png$/);
        await page.keyboard.press('Escape');
        await expect(peerHistory.getByLabel('Open photo')).toBeVisible();
        await peerHistory.getByLabel('Open photo').click();
        await expect.poll(() => peer.getByAltText('Full size').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
        const receivedPhoto = peer.waitForEvent('download');
        await peer.getByLabel('Download photo').click();
        expect((await receivedPhoto).suggestedFilename()).toBe(galleryName);
        await peer.keyboard.press('Escape');

        // 4. Sending encrypted TXT and PDF documents shows inline preview, modal viewer, and download on both sides.
        const docContent = 'Weekend packing list: tent, camera, kettle.';
        const docChooser = page.waitForEvent('filechooser');
        await page.getByTitle('Attach file').click();
        await page.getByRole('button', { name: 'Document', exact: true }).click();
        await (await docChooser).setFiles({ name: 'packing.txt', mimeType: 'text/plain', buffer: Buffer.from(docContent) });
        await page.getByLabel('Send message').click();
        await expect(senderHistory.getByText('packing.txt', { exact: true })).toBeVisible();
        await expect(senderHistory).toContainText('Weekend packing list');
        await expect(peerHistory.getByText('packing.txt', { exact: true })).toBeVisible();
        await expect(peerHistory).toContainText('Weekend packing list');

        for (const history of [senderHistory,peerHistory]) {
            await expect(history).not.toContainText('shared-shot.png');
            await expect(history.locator('.msg-file-row')).toHaveCount(0);
            await expect(history).not.toContainText('End-to-end encrypted');
            await expect(history.locator('.msg-media-card + .bubble-time')).toBeVisible();
        }
        await capture(peer,'encrypted-attachments');
        await peerHistory.getByLabel('Preview packing.txt').click();
        const txtDialog = peer.getByRole('dialog', { name: 'Document preview' });
        await expect(txtDialog).toContainText(docContent);
        const txtDownload = peer.waitForEvent('download');
        await txtDialog.getByLabel('Download document').click();
        expect((await txtDownload).suggestedFilename()).toBe('packing.txt');
        await peer.keyboard.press('Escape');

        const pdfChooser = page.waitForEvent('filechooser');
        await page.getByTitle('Attach file').click();
        await page.getByRole('button', { name: 'Document', exact: true }).click();
        await (await pdfChooser).setFiles({ name: 'trail-plan.pdf', mimeType: 'application/pdf', buffer: pdfBuffer });
        await page.getByLabel('Send message').click();
        await expect(senderHistory.getByText('trail-plan.pdf', { exact: true })).toBeVisible();
        await expect(peerHistory.getByText('trail-plan.pdf', { exact: true })).toBeVisible();
        await expect(peerHistory.getByLabel('Preview trail-plan.pdf')).toBeVisible();
        await peerHistory.getByLabel('Preview trail-plan.pdf').click();
        const pdfDialog = peer.getByRole('dialog', { name: 'Document preview' });
        await expect(pdfDialog).toContainText('1 / 2');
        await pdfDialog.getByLabel('Next page').click();
        await expect(pdfDialog).toContainText('2 / 2');
        const pdfDownload = peer.waitForEvent('download');
        await pdfDialog.getByLabel('Download document').click();
        expect((await pdfDownload).suggestedFilename()).toBe('trail-plan.pdf');
        await peer.keyboard.press('Escape');

        await peer.setViewportSize({width:390,height:844});
        await peer.getByLabel('Back to chats').click();
        await clearOfflineCopies(peer);
        // Reuse the decrypted PDF from the inbox. All remaining inline
        // messages in this conversation should share one history batch.
        const reads = [];
        peer.on('request', req => {
            if (req.url().includes('/security/letters/')) reads.push(req);
        });
        const previewRequest = peer.waitForRequest('**/security/previews');
        await peer.reload();
        await expect(peer.locator('.chat-row').filter({hasText:'Cleo Rose'})).toContainText('trail-plan.pdf');
        const {ids: previewIds} = (await previewRequest).postDataJSON();
        expect(previewIds).toHaveLength(1);
        const historyRoute = /\/api\/messages\/[a-f0-9]{24}\?page=1&limit=30$/;
        const historyResponse = peer.waitForResponse(historyRoute);
        await peer.getByRole('button',{name:/Cleo Rose/}).first().click();
        await expect(peerHistory.getByText(note,{exact:true})).toBeVisible();
        await expect(peerHistory.getByLabel('Open photo')).toBeVisible();
        await expect(peerHistory.getByLabel('Preview packing.txt')).toBeVisible();
        await expect(peerHistory.getByLabel('Preview trail-plan.pdf')).toBeVisible();
        const batches = reads.filter(r=>r.url().endsWith('/batch'));
        expect(batches).toHaveLength(1);
        const { messages } = await (await historyResponse).json();
        const remaining = messages.filter(m => m.inlineEncrypted && !previewIds.includes(m._id));
        expect(remaining.length).toBeGreaterThanOrEqual(3);
        expect(batches[0].postDataJSON().ids.sort()).toEqual(remaining.map(m => m._id).sort());
        expect(reads.length).toBeLessThan(4);

        // Reopen while the history refresh is held. No ciphertext or
        // plaintext should have to cross the network for this first paint.
        await peer.setViewportSize({width:390,height:844});
        await peer.getByLabel('Back to chats').click();
        const coldReadCount = reads.length;
        let allowRefresh;
        const gate = new Promise(resolve => { allowRefresh = resolve; });
        await peer.route(historyRoute, async route => { await gate; await route.continue(); }, {times:1});
        const refresh = peer.waitForRequest(historyRoute);
        const refreshed = peer.waitForResponse(historyRoute);
        try {
            await peer.getByRole('button',{name:/Cleo Rose/}).first().click();
            await refresh;
            await expect(peerHistory.getByText(note,{exact:true})).toBeVisible();
            await expect(peerHistory.getByLabel('Open photo')).toBeVisible();
            await expect(peerHistory.getByLabel('Preview packing.txt')).toBeVisible();
            await expect(peerHistory.locator('.msg-decrypt-skeleton')).toHaveCount(0);
            expect(reads).toHaveLength(coldReadCount);
        } finally {
            allowRefresh();
            await refreshed;
        }
    } finally {
        await other.close();
    }
});

test('offline call rings when callee comes online with ringtone, and second browser encrypts seamlessly', async ({ page, browser, baseURL }) => {
    test.setTimeout(60000);
    const secondBrowser = await browser.newContext({ baseURL });
    const calleeContext = await browser.newContext({ baseURL });
    try {
        const second = await secondBrowser.newPage();
        const callee = await calleeContext.newPage();

        // 1. Zoe signs in on Browser 1 and checks calm Settings copy (no backup nag), then connects with Alex.
        await signIn(page, 'zoe', null);
        await expect.poll(() => page.evaluate(async () => (await import('/src/store/usePrivacy.js')).default.getState().mode)).toBe('ready');
        await page.getByTitle('Profile and settings').click();
        const profile = page.getByRole('dialog', { name: 'Profile and settings' });
        await expect(profile).toContainText('End-to-end encrypted');
        await expect(profile).not.toContainText('Back up this browser’s key');
        await page.getByLabel('Close profile').click();

        // Create and accept a direct chat between Zoe and Alex before disconnecting Alex.
        await signIn(callee, 'alex', null);
        await expect.poll(() => callee.evaluate(async () => (await import('/src/store/usePrivacy.js')).default.getState().mode)).toBe('ready');
        await page.evaluate(async () => {
            const api = (await import('/src/api/axios.js')).default;
            const { data } = await api.get('/users?search=alex');
            const alex = data.users.find(u => u.username === 'alex');
            await api.post('/chats/create', { participantId: alex._id });
        });
        await callee.evaluate(async () => {
            const api = (await import('/src/api/axios.js')).default;
            const { data } = await api.get('/chats');
            const pending = data.chats.find(c => c.requestStatus === 'pending');
            if (pending) await api.patch('/chats/' + pending._id + '/request', { action: 'accept' });
        });
        // Take Alex offline by closing the page before Zoe calls.
        await callee.close();
        await page.reload();
        await expect(page.getByRole('button', { name: /Alex Soto/ }).first()).toBeVisible();

        // 2. Zoe calls Alex while Alex is OFFLINE; caller sees "Calling…" (no immediate "Call unavailable").
        await page.getByRole('button', { name: /Alex Soto/ }).first().click();
        await page.getByTitle('Audio call', { exact: true }).click();
        const setup = page.getByRole('dialog', { name: 'Before you call' });
        await expect(setup.getByText('Start audio call')).toBeEnabled();
        await setup.getByText('Start audio call').click();
        await expect(page.getByRole('dialog', { name: 'Active call' })).toContainText('Calling…');
        await expect(page.getByText('Call unavailable')).toHaveCount(0);

        // 3. Alex comes back online within the ring window -> incoming call rings live with ringtone controls,
        //    and Zoe's screen transitions from "Calling…" to "Ringing…".
        const calleeBack = await calleeContext.newPage();
        await calleeBack.addInitScript(() => {
            window.__ringtonePlays = [];
            const OriginalAudio = window.Audio;
            window.Audio = class extends OriginalAudio {
                constructor(src) {
                    super(src);
                    window.__ringtonePlays.push({ src: src || '', loop: false, audio: this });
                }
                play() {
                    const entry = window.__ringtonePlays.find(item => item.audio === this);
                    if (entry) entry.loop = this.loop;
                    return super.play().catch(() => {});
                }
            };
        });
        await calleeBack.goto('/');
        await expect(calleeBack.getByRole('button', { name: 'Accept', exact: true })).toBeVisible({ timeout: 10000 });
        await expect(calleeBack.getByRole('button', { name: 'Silence ringtone' })).toBeVisible();
        await expect.poll(() => calleeBack.evaluate(() => window.__ringtonePlays.some(item => item.src.startsWith('blob:') && item.loop))).toBe(true);
        await expect(page.getByRole('dialog', { name: 'Active call' })).toContainText('Ringing…', { timeout: 10000 });
        await calleeBack.getByRole('button', { name: 'Silence ringtone' }).click();
        await expect(calleeBack.getByRole('button', { name: 'Unmute ringtone' })).toBeVisible();
        await calleeBack.getByRole('button', { name: 'Decline', exact: true }).click();
        await expect(page.getByRole('dialog', { name: 'Active call' })).toHaveCount(0);

        // 4. Zoe signs in on a fresh second browser (empty IndexedDB), auto-enrolls to 'ready', and sends with NO key prompt.
        await signIn(second, 'zoe', /Alex Soto/);
        await expect.poll(() => second.evaluate(async () => (await import('/src/store/usePrivacy.js')).default.getState().mode)).toBe('ready');
        await second.getByRole('button', { name: /Alex Soto/ }).first().click();
        const multiMsg = 'From second browser ' + randomUUID();
        const composer = second.getByRole('textbox',{name:'Message',exact:true});
        await composer.fill(multiMsg);
        await composer.press('Enter');
        await expect(second.getByText(/Open Privacy & recovery/)).toHaveCount(0);
        await expect(second.getByRole('log').getByText(multiMsg, { exact: true })).toBeVisible({ timeout: 10000 });
        await calleeBack.getByRole('button', { name: /Zoe Lane/ }).first().click();
        await expect(calleeBack.getByRole('log').getByText(multiMsg, { exact: true })).toBeVisible({ timeout: 10000 });
        await expect(page.getByRole('log').getByText(multiMsg, { exact: true })).toBeVisible({ timeout: 10000 });

        // 5. Verify mobile 320px chat header avatar stays visible, sent wide photo bubble hugs image tightly,
        //    timestamp is right-aligned, and mobile Accept button answers a call without errors.
        const calleeErrors = [];
        calleeBack.on('pageerror', err => calleeErrors.push(err.message));
        await calleeBack.setViewportSize({ width: 320, height: 700 });
        await expect(calleeBack.locator('.thread-header .thread-avatar')).toBeVisible();
        const avatarBox = await calleeBack.locator('.thread-header .thread-avatar').boundingBox();
        expect(avatarBox?.width).toBeGreaterThanOrEqual(30);

        const widePng = Buffer.from(
            await page.evaluate(() => {
                const canvas = document.createElement('canvas');
                canvas.width = 960;
                canvas.height = 540;
                const ctx = canvas.getContext('2d');
                const g = ctx.createLinearGradient(0, 0, 960, 540);
                g.addColorStop(0, '#1e1b4b');
                g.addColorStop(1, '#10b981');
                ctx.fillStyle = g;
                ctx.fillRect(0, 0, 960, 540);
                return canvas.toDataURL('image/png').split(',')[1];
            }),
            'base64'
        );
        const imgChooser = page.waitForEvent('filechooser');
        await page.getByTitle('Attach file').click();
        await page.getByRole('button', { name: 'Gallery' }).click();
        await (await imgChooser).setFiles({
            name: 'wide-landscape-photo.png',
            mimeType: 'image/png',
            buffer: widePng,
        });
        await page.getByLabel('Send message').click();
        const photoBtn = page.getByRole('log').getByRole('button', { name: 'Open photo' }).last();
        await expect(photoBtn).toBeVisible({ timeout: 10000 });
        await expect.poll(async () => {
            const box = await photoBtn.boundingBox();
            return box?.width || 0;
        }).toBeGreaterThan(180);
        const bubbleStats = await photoBtn.evaluate(btn => {
            const bubble = btn.closest('.bubble-sent, .bubble-received');
            const img = btn.querySelector('img');
            const time = bubble?.querySelector('.bubble-time');
            const bRect = bubble.getBoundingClientRect();
            const iRect = img.getBoundingClientRect();
            const tRect = time.getBoundingClientRect();
            return {
                bubbleWidth: bRect.width,
                imageWidth: iRect.width,
                gapRight: bRect.right - iRect.right,
                gapLeft: iRect.left - bRect.left,
                timeRightGap: bRect.right - tRect.right,
            };
        });
        expect(Math.abs(bubbleStats.gapRight - bubbleStats.gapLeft)).toBeLessThan(3);
        expect(bubbleStats.bubbleWidth - bubbleStats.imageWidth).toBeLessThan(20);
        expect(bubbleStats.timeRightGap).toBeLessThan(20);

        // Mobile call Accept works cleanly and transitions to Active call with no runtime ReferenceError.
        await page.getByTitle('Audio call', { exact: true }).click();
        const setup2 = page.getByRole('dialog', { name: 'Before you call' });
        await expect(setup2.getByText('Start audio call')).toBeEnabled();
        await setup2.getByText('Start audio call').click();
        await expect(calleeBack.getByRole('button', { name: 'Accept', exact: true })).toBeVisible({ timeout: 10000 });
        await calleeBack.setViewportSize({ width: 390, height: 844 });
        await calleeBack.getByRole('button', { name: 'Accept', exact: true }).click();
        await expect(calleeBack.getByRole('dialog', { name: 'Active call' })).toBeVisible({ timeout: 10000 });
        expect(calleeErrors).toEqual([]);
        await calleeBack.getByRole('button', { name: 'End call' }).click();
    } finally {
        await secondBrowser.close();
        await calleeContext.close();
    }
});

function recordClip(page) {
    return page.evaluate(async () => {
        const stream = await navigator.mediaDevices.getUserMedia({video:true});
        const recorder = new MediaRecorder(stream,{mimeType:'video/webm'});
        const data = new Promise(resolve => {
            recorder.ondataavailable = async e => resolve([...new Uint8Array(await e.data.arrayBuffer())]);
        });
        recorder.start();
        await new Promise(resolve => setTimeout(resolve, 900));
        recorder.stop();
        stream.getTracks().forEach(track => track.stop());
        return data;
    });
}

test('offline library restores encrypted history, gallery and downloads on a phone and syncs changes', async ({ page, browser }) => {
    test.skip(process.env.VIBELY_TEST_BUILD !== '1', 'Requires the built offline shell');
    test.setTimeout(60000);
    const peer = await browser.newPage({ viewport: { width: 390, height: 800 } });
    try {
        const registered = p => p.waitForResponse(r => r.url().endsWith('/security/key') && r.ok() && r.request().method() === 'POST');
        await Promise.all([registered(page), registered(peer), signIn(page, 'lara', /Omar Chen/), signIn(peer, 'omar', /Lara Dale/)]);
        await page.locator('.chat-row').filter({hasText:'Omar Chen'}).click();
        const warmed = peer.waitForResponse(r => /\/messages\/[a-f0-9]{24}\?page=1/.test(r.url()) && r.ok() && r.request().method() === 'GET');
        const receipts = [];
        peer.on('request', r => { if (r.url().endsWith('/messages/seen')) receipts.push(r); });
        const log = peer.getByRole('log');
        const input = page.getByRole('textbox',{name:'Message',exact:true});
        const note = 'offline message ' + randomUUID() + ' https://example.com/park, www.example.org/trip.';
        await input.fill(note);
        await input.press('Enter');
        await expect(peer.locator('button.chat-row')).toContainText(note.slice(0, 28));
        await warmed;
        expect(receipts).toEqual([]);
        await page.locator('.message-touch').filter({hasText:note}).getByTitle('Message details').click();
        const pending = page.getByRole('dialog',{name:'Message details'});
        await expect(pending.locator('.receipt-event').first()).toContainText('—');
        await expect(pending.locator('.receipt-event').last().locator('time')).toBeVisible();
        await expect(pending).not.toContainText('Seen by');
        await expect(pending.getByRole('progressbar')).toHaveCount(0);
        await page.keyboard.press('Escape');
        await peer.locator('.chat-row').filter({hasText:'Lara Dale'}).click();
        await expect(log).toContainText(note);
        const send = async (kind, file) => {
            const choose = page.waitForEvent('filechooser');
            await page.getByTitle('Attach file').click();
            await page.getByRole('button',{name:kind, exact:true}).click();
            await (await choose).setFiles(file);
            await page.getByLabel('Send message').click();
        };
        await send('Gallery','docs/screens/sign-in.png');
        await expect(log.getByLabel('Open photo')).toBeVisible();
        const clip = await recordClip(page);
        await send('Gallery',{name:'movie.webm',mimeType:'video/webm',buffer:Buffer.from(clip)});
        await expect(log.getByLabel('Play video')).toBeVisible({timeout:15000});
        const contents = 'A private document ' + randomUUID();
        await send('Document',{name:'packing.txt', mimeType:'text/plain', buffer:Buffer.from(contents)});
        await expect(log.getByLabel('Preview packing.txt')).toBeVisible();
        const details = page.getByRole('dialog',{name:'Message details'});
        const openDetails = async label => {
            await page.getByRole('log').locator('.message-touch').filter({has:page.getByLabel(label)}).getByTitle('Message details').click();
            await expect(details.locator('.message-times')).toContainText('Sent');
            await expect(details.getByLabel('Message content')).toContainText('You');
        };
        await openDetails('Open photo');
        await expect.poll(() => details.locator('.message-image img').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
        await details.getByLabel('Open photo').click();
        await expect(page.getByRole('dialog',{name:'Photo viewer'})).toBeVisible();
        await page.keyboard.press('Escape');
        await details.getByLabel('Close Message details').click();
        await openDetails('Play video');
        await details.getByLabel('Play video').click();
        await expect.poll(() => details.locator('video').evaluate(v => v.currentTime)).toBeGreaterThan(0);
        await page.keyboard.press('Escape');
        await openDetails('Preview packing.txt');
        await expect(details.locator('.file-cover')).toContainText(contents);
        await details.getByLabel('Preview packing.txt').click();
        await expect(page.getByRole('dialog',{name:'Document preview'})).toContainText(contents);
        await page.keyboard.press('Escape');
        await details.getByLabel('Close Message details').click();
        await page.context().setOffline(true);
        await page.getByRole('log').locator('.message-touch').filter({hasText:note}).getByTitle('Message details').click();
        await expect(details.getByLabel('Message content')).toContainText(note);
        await expect(details.locator('.message-times')).toContainText(/Sent.*\d/);
        await expect(details.getByRole('alert')).toContainText('Delivery details unavailable');
        await page.context().setOffline(false);
        await expect(details.locator('.receipt-event time')).toHaveCount(2);
        await page.keyboard.press('Escape');
        await peer.evaluate(() => navigator.serviceWorker.ready.then(() => true));
        const inventory = () => peer.evaluate(async () => {
            const db = await new Promise(resolve => {
                const request = indexedDB.open('vibely-offline');
                request.onsuccess = () => resolve(request.result);
            });
            const rows = await new Promise(resolve => {
                const request = db.transaction('sizes').objectStore('sizes').getAll();
                request.onsuccess = () => resolve(request.result);
            });
            db.close();
            return rows.map(row => row.id.split(':')[1].split('/')[0]);
        });
        await expect.poll(async () => (await inventory()).filter(k => k === 'file').length).toBe(3);
        expect(await inventory()).toContain('thumb');
        const protectedCopies = await peer.evaluate(async secrets => {
            const db = await new Promise(resolve => {
                const request = indexedDB.open('vibely-offline');
                request.onsuccess = () => resolve(request.result);
            });
            const rows = await new Promise(resolve => {
                const request = db.transaction('records').objectStore('records').getAll();
                request.onsuccess = () => resolve(request.result);
            });
            db.close();
            const stored = await Promise.all((await caches.keys()).map(async name => (await caches.open(name)).keys()));
            return !stored.flat().some(req => req.url.includes('/api/')) &&
                rows.length > 5 && rows.every(row => row.iv?.length === 12 && row.data instanceof ArrayBuffer &&
                    secrets.every(secret => !new TextDecoder().decode(row.data).includes(secret)));
        }, [contents, note, 'packing.txt']);
        expect(protectedCopies).toBe(true);
        const reads = [];
        peer.on('request', request => {
            if (/\/security\/(letters|previews)/.test(request.url())) reads.push(request.url());
        });
        // Establish the server revision baseline including read receipts.
        const refresh = peer.waitForResponse(r => /\/messages\/[a-f0-9]{24}\?page=1/.test(r.url()) && r.ok() && r.request().method() === 'GET');
        await peer.reload({waitUntil:'domcontentloaded'});
        await expect(log).toContainText(note);
        await expect(log.getByLabel('Open photo')).toBeVisible();
        expect((await (await refresh).json()).order.length).toBe(4);
        expect(reads).toEqual([]);
        await peer.context().setOffline(true);
        await peer.reload({waitUntil:'domcontentloaded'});
        await expect(log).toContainText(note);
        await expect(log.getByLabel('Open photo').locator('img')).toHaveJSProperty('complete',true);
        await expect.poll(() => log.locator('video').evaluate(v => v.videoWidth)).toBeGreaterThan(0);
        await expect(log.getByTitle('Message details')).toHaveCount(0);
        await log.getByLabel('Preview packing.txt').click();
        await expect(peer.getByRole('dialog',{name:'Document preview'})).toContainText(contents);
        await peer.keyboard.press('Escape');
        const videoDownload = peer.waitForEvent('download');
        await log.getByLabel('Download video').click();
        expect((await videoDownload).suggestedFilename()).toMatch(/^VID-\d{8}-\d{6}-VB\d{4,}\.(mp4|webm)$/);
        await peer.getByLabel('Search conversation',{exact:true}).first().click();
        const search = peer.getByRole('search',{name:'Search conversation'});
        await search.getByRole('button',{name:'Media',exact:true}).click();
        const hits = search.locator('.search-hits');
        await expect(hits.locator('button')).toHaveCount(2);
        await expect.poll(() => hits.locator('img').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
        await expect.poll(() => hits.locator('video').evaluate(v => v.videoWidth)).toBeGreaterThan(0);
        await expect(hits).toHaveText('');
        const checkJump = async target => {
            await expect(search).toHaveCount(0);
            await expect.poll(() => target.evaluate(el => {
                const rect = el.getBoundingClientRect();
                const y = rect.top + rect.height / 2;
                return y > document.querySelector('.thread-top').getBoundingClientRect().bottom &&
                    y < document.querySelector('.composer-layer').getBoundingClientRect().top;
            }), {timeout:2000}).toBe(true);
        };
        const highlight = log.locator('.jump-highlight');
        await hits.locator('img').click();
        await checkJump(highlight.getByLabel('Open photo'));
        await peer.getByLabel('Search conversation',{exact:true}).first().click();
        await search.getByRole('button',{name:'Media',exact:true}).click();
        await hits.locator('video').click();
        await checkJump(highlight.getByLabel('Play video'));
        await peer.getByLabel('Search conversation',{exact:true}).first().click();
        await search.getByRole('button',{name:'Files',exact:true}).click();
        await expect(hits).toContainText('packing.txt');
        await hits.getByText('packing.txt').click();
        await checkJump(highlight.getByLabel('Preview packing.txt'));
        await peer.getByLabel('Search conversation',{exact:true}).first().click();
        await search.getByRole('searchbox').fill('offline message');
        await expect(hits).toContainText(note);
        await hits.getByRole('button').click();
        await checkJump(highlight.filter({hasText:note}));
        await peer.locator('.thread-identity').click();
        const panel = peer.locator('dialog.chat-info');
        await expect(panel.locator('.library-strip img')).toBeVisible();
        await expect(panel.locator('.library-strip video')).toBeVisible();
        await panel.getByText('Media, files & links').click();
        await panel.getByRole('button',{name:'Photos'}).click();
        await panel.getByLabel(/Open photo ·/).click();
        await expect(panel.getByRole('dialog',{name:'Photo viewer'}).locator('img')).toHaveJSProperty('complete',true);
        await panel.getByLabel('Close photo').click();
        await panel.getByRole('button',{name:'Videos'}).click();
        await panel.getByLabel(/Play video ·/).click();
        await expect.poll(() => panel.locator('video[controls]').evaluate(v => v.videoWidth)).toBeGreaterThan(0);
        await panel.getByLabel('Close video').click();
        await panel.getByRole('button',{name:'Links 2'}).click();
        await expect(panel.getByRole('link',{name:/example.com/})).toHaveAttribute('href','https://example.com/park');
        await expect(panel.getByRole('link',{name:/example.org/})).toHaveAttribute('href','https://www.example.org/trip');
        await panel.getByRole('button',{name:'Files 1'}).click();
        await expect(panel.getByRole('link',{name:/packing.txt/})).toHaveAttribute('download','packing.txt');
        await panel.getByLabel('Close panel').click();
        await peer.getByLabel('Back to chats').click();
        await expect(peer.locator('.chat-row')).toContainText('packing.txt');
        await peer.locator('.chat-row').click();
        await expect(log).toContainText(note);
        expect(reads).toEqual([]);
        const next = 'after reconnect ' + randomUUID();
        await input.fill(next);
        await input.press('Enter');
        await expect(page.getByRole('log')).toContainText(next);
        const synced = peer.waitForResponse(r => /\/messages\/[a-f0-9]{24}\?page=1/.test(r.url()) && r.ok() && r.request().method() === 'GET');
        await peer.context().setOffline(false);
        await expect(log).toContainText(next, {timeout:15000});
        const delta = await (await synced).json();
        expect(delta.order.length).toBe(5);
        expect(delta.messages.length).toBeLessThan(5);
        await expect(log.getByText(note,{exact:true})).toHaveCount(1);
        await peer.getByLabel('Back to chats').click();
        await peer.getByTitle('Profile and settings').click();
        await peer.getByRole('button',{name:/Offline storage/}).click();
        await peer.getByLabel('Large attachments').selectOption('tap');
        await expect(peer.getByLabel('Large attachments')).toBeEnabled();
        await peer.getByLabel('Close profile').click();
        await peer.reload();
        await peer.locator('button.chat-row').filter({hasText:'Lara Dale'}).click();
        await expect(log.getByLabel('Open photo')).toHaveCount(1);
        await send('Gallery', 'docs/screens/sign-in.png');
        await expect(log.getByText('Tap to download')).toBeVisible();
        await log.getByText('Tap to download').click();
        await expect(log.getByLabel('Open photo')).toHaveCount(2);
        await peer.getByLabel('Back to chats').click();
        await peer.getByTitle('Profile and settings').click();
        await peer.getByRole('button',{name:'Sign out',exact:true}).click();
        await peer.getByRole('dialog',{name:'Sign out of Vibely?'}).getByRole('button',{name:'Sign out',exact:true}).click();
        await expect(peer.getByRole('heading',{name:'Welcome back'})).toBeVisible();
        expect(await inventory()).toEqual([]);
    } finally { await peer.close(); }
});

test('group library shows an encrypted photo and its caption link on another device', async ({page,browser}) => {
    const peer = await browser.newPage({viewport:{width:375,height:800}});
    const member = await browser.newPage();
    try {
        await Promise.all([page,peer,member].map(async (device,i) => {
            const ready = device.waitForResponse(r => r.url().endsWith('/security/key') && r.ok() && r.request().method()==='POST');
            await signIn(device,['mona','gina','elle'][i],/Test club/);
            await ready;
        }));
        for (const device of [page,peer]) await device.locator('button.chat-row').filter({hasText:'Test club'}).click();
        const input = page.getByRole('textbox',{name:'Message',exact:true});
        await input.fill('Meet here https://example.com/gallery');
        const choose = page.waitForEvent('filechooser');
        await page.getByTitle('Attach file').click();
        await page.getByRole('button',{name:'Gallery',exact:true}).click();
        await (await choose).setFiles('docs/screens/sign-in.png');
        await page.getByLabel('Send message').click();
        await expect(peer.getByRole('log').getByLabel('Open photo')).toBeVisible();
        await peer.locator('.thread-identity').click();
        const panel = peer.locator('dialog.chat-info');
        await expect(panel.locator('.library-strip img')).toBeVisible();
        await panel.getByText('Media, files & links').click();
        await expect(panel.getByRole('button',{name:'Media 1'})).toBeVisible();
        await panel.getByRole('button',{name:'Links 1'}).click();
        await expect(panel.getByRole('link',{name:/example.com/})).toHaveAttribute('href','https://example.com/gallery');
    } finally { await peer.close(); await member.close(); }
});

test('view once video openings are independent and update group details live', async ({page,browser}) => {
    const peer = await browser.newPage({viewport:{width:375,height:800}});
    const member = await browser.newPage();
    try {
        await Promise.all([page,peer,member].map(async (device,i) => {
            const ready = device.waitForResponse(r => r.url().endsWith('/security/key') && r.ok() && r.request().method()==='POST');
            await signIn(device,['mona','gina','elle'][i],/Test club/);
            await ready;
            await device.locator('button.chat-row').filter({hasText:'Test club'}).click();
        }));
        const clip = await recordClip(page);
        const choose = page.waitForEvent('filechooser');
        await page.getByTitle('Attach file').click();
        await page.getByRole('button',{name:'Gallery',exact:true}).click();
        await (await choose).setFiles({name:'movie.webm',mimeType:'video/webm',buffer:Buffer.from(clip)});
        await page.getByLabel('View once',{exact:true}).click();
        await page.getByLabel('Send message').click();
        const card = device => device.getByRole('log').locator('.once-card').last();
        await expect(card(peer)).toContainText('Unseen');
        await expect(card(member)).toContainText('Unseen');
        await page.route('**/messages/*/info', async route => {
            const response = await route.fetch();
            const json = await response.json();
            const {readBy,pendingReaders} = json.messageInfo;
            for (const person of [...readBy.map(r=>r.user), ...pendingReaders]) {
                person.avatar = person.name === 'Gina Sky' ? '/grove.svg' : 'data:image/png;base64,AA==';
            }
            await route.fulfill({response,json});
        });
        await page.locator('.message-touch').filter({has:page.locator('.once-card')}).last().getByTitle('Message details').click();
        const details = page.getByRole('dialog',{name:'Message details'});
        const opened = details.getByRole('region',{name:'Opened'});
        await expect(details.locator('.group-receipt h3')).toHaveText([/Opened.*0 of 2/, /Seen.*2 of 2/, /Delivered.*2 of 2/]);
        await expect(opened.locator('time')).toHaveCount(0);
        await expect.poll(()=>details.locator('.group-receipt .v-avatar img').evaluateAll(images =>
            images.filter(img=>img.naturalWidth > 0).length)).toBe(3);
        await expect(details.locator('.group-receipt .v-avatar').filter({hasText:'EL'})).toHaveCount(3);
        await expect(details.locator('.group-receipt time')).toHaveCount(4);
        const open = async device => {
            await card(device).click();
            const viewer = device.getByRole('dialog',{name:'View once'});
            await expect.poll(()=>viewer.locator('video').evaluate(v=>v.videoWidth)).toBeGreaterThan(0);
            await viewer.getByLabel('Close view once').click();
            await expect(card(device)).toContainText('Already seen');
            await expect(card(device)).toBeDisabled();
        };
        await open(peer);
        await expect(opened).toContainText('1 of 2');
        await expect(opened.locator('li').filter({hasText:'Gina Sky'}).locator('time')).toBeVisible();
        await expect(opened.locator('li').filter({hasText:'Elle Lee'})).toContainText('—');
        await expect(card(member)).toContainText('Unseen');
        await open(member);
        await expect(opened).toContainText('2 of 2');
        await page.keyboard.press('Escape');
        await expect(card(page)).toContainText('Sent');
    } finally { await peer.close(); await member.close(); }
});

test('account clock switches chat timestamps and persists after refresh',async({page})=>{
    await signIn(page,'riya');
    await page.getByRole('button',{name:/Weekend Club/}).click();
    const sent = page.locator('.message-touch').filter({hasText:'Perfect, see you at Gate 3'}).getByTitle('Message details');
    const change = async mode => {
        await page.getByTitle('Profile and settings').click();
        const choice = page.getByRole('group',{name:'Time format'}).getByRole('button',{name:mode+'-hour'});
        await choice.click();
        await expect(choice).toHaveAttribute('aria-pressed','true');
        await page.getByLabel('Close profile').click();
    };
    await change('24');
    await expect(sent).not.toContainText(/AM|PM/i);
    await change('12');
    await expect(sent).toContainText(/AM|PM/i);
    await sent.click();
    await expect(page.locator('.message-times')).toContainText(/AM|PM/i);
    await page.reload();
    await expect(sent).toContainText(/AM|PM/i);
    await change('24');
    await expect(sent).toHaveText(/\d\d:\d\d/);
    await expect(sent).not.toContainText(/AM|PM/i);
});

test('mobile browser and install icons use the Vibely mark and work offline', async ({page}) => {
    test.skip(process.env.VIBELY_TEST_BUILD !== '1', 'Requires the installed production shell');
    await page.setViewportSize({width:360,height:800});
    await page.goto('/');
    await page.evaluate(async () => {
        await navigator.serviceWorker.ready;
        if (!navigator.serviceWorker.controller) {
            await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));
        }
    });
    await page.context().setOffline(true);
    const icons = await page.evaluate(async () => {
        const manifest = await (await fetch(document.querySelector('link[rel=manifest]').href)).json();
        const links = [...document.querySelectorAll('link[rel=icon],link[rel=apple-touch-icon]')];
        const urls = new Set([...links.map(link => link.href), ...manifest.icons.map(icon => new URL(icon.src,location.href).href)]);
        const result = {};
        for (const url of urls) {
            const image = new Image();
            image.src = url;
            await image.decode();
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 48;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(image,0,0,48,48);
            const pixels = ctx.getImageData(0,0,48,48).data;
            const colors = new Set();
            for (let i=0; i<pixels.length; i+=4) colors.add(pixels.slice(i,i+4).join(','));
            result[new URL(url).pathname] = {
                size:image.naturalWidth,
                brand:colors.has('8,105,84,255') && colors.has('255,153,90,255'),
            };
        }
        return result;
    });
    expect(icons['/icons/vibely-touch.png'].size).toBe(180);
    expect(icons['/icons/vibely-192.png'].size).toBe(192);
    expect(icons['/icons/vibely-maskable.png'].size).toBe(512);
    expect(icons['/favicon.ico']).toBeDefined();
    for (const [path, icon] of Object.entries(icons)) expect(icon.brand,path).toBe(true);
});

test('profile photo editor preserves edits on upload failure and can reopen a saved photo', async ({page}) => {
    await signIn(page,'nora',null);
    await page.getByTitle('Profile and settings').click();
    const profile = page.getByRole('dialog',{name:'Profile and settings'});
    const editor = page.getByRole('dialog',{name:'Adjust profile photo'});
    const button = name => editor.getByRole('button',{name,exact:true});
    const canvas = editor.locator('canvas');
    const preview = () => canvas.evaluate(el=>el.toDataURL());
    const save = button('Use photo');
    await profile.locator('input[type=file]').setInputFiles('client/public/landing/friends.jpg');
    await expect(save).toBeEnabled();
    await capture(page,'profile-photo-editor');
    const original = await preview();
    await button('Rotate').click();
    expect((await preview())!==original).toBe(true);
    await button('Mirror').click();
    await expect(button('Mirror')).toHaveAttribute('aria-pressed','true');
    await button('Reset edits').click();
    expect((await preview())===original).toBe(true);
    await page.setViewportSize({width:375,height:740});
    await capture(page,'profile-photo-editor-mobile');
    await expect(save).toBeInViewport();
    const touch = await page.context().newCDPSession(page);
    const box = await canvas.boundingBox();
    const fingers = distance=>[-1,1].map((direction,id)=>({
        id:id+1,x:box.x+box.width/2+direction*distance,y:box.y+box.height/2,
    }));
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:fingers(40)});
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:fingers(70)});
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await expect.poll(()=>editor.getByRole('slider').evaluate(el=>el.valueAsNumber)).toBeGreaterThan(1.4);
    await touch.detach();
    await editor.getByRole('slider',{name:'Zoom'}).fill('1.5');
    const zoomed = await preview();
    await canvas.press('ArrowLeft');
    expect((await preview())!==zoomed).toBe(true);
    await button('Light').click();
    await editor.getByRole('slider',{name:'Light'}).fill('12');
    await button('Color').click();
    await editor.getByRole('slider',{name:'Color'}).fill('-100');
    const edited = await preview();
    await page.route('**/users/profile',route=>route.request().method()==='PUT'
        ? route.fulfill({status:503,json:{error:'Upload unavailable'}}) : route.continue());
    await save.click();
    await expect(editor.getByRole('alert')).toBeVisible();
    expect((await preview())===edited).toBe(true);
    await page.unroute('**/users/profile');
    await save.click();
    await expect(editor).toHaveCount(0);
    const current = profile.locator('.account-photo img');
    await expect.poll(()=>current.evaluate(img=>img.naturalWidth)).toBe(512);
    await profile.getByLabel('Change profile photo').click();
    await expect(save).toBeEnabled();
    expect((await preview())===edited).toBe(true);
    const choose = page.waitForEvent('filechooser');
    await button('Replace').click();
    await (await choose).setFiles({name:'bad.jpg',mimeType:'image/jpeg',buffer:Buffer.from('invalid')});
    await expect(editor.getByRole('alert')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
    await expect(profile).toBeVisible();
});

test('wallpaper fallback keeps text readable in both themes even without the artwork',async ({browser})=>{
    const context=await browser.newContext({serviceWorkers:'block'});
    const page=await context.newPage();
    const requests=new Set();
    await page.route('**/wallpapers/v1/**',route=>{
        requests.add(new URL(route.request().url()).pathname);
        return route.abort();
    });
    try {
        await signIn(page,'riya');
        await page.locator('.chat-row').filter({hasText:'Weekend Club'}).click();
        await expect(page.getByRole('log')).toContainText('spare camera');
        await expect.poll(()=>[...requests]).toEqual(['/wallpapers/v1/vibely-signature-classic.webp']);
        const skin=page.locator('.thread > .wp-surface');
        for (const background of ['rgb(238, 244, 236)','rgb(13, 31, 27)']) {
            if (background==='rgb(13, 31, 27)') {
                await page.getByTitle('Profile and settings').click();
                await page.getByRole('switch',{name:'Dark mode'}).click();
                await page.getByLabel('Close profile').click();
            }
            await expect(skin).toHaveCSS('background-color',background);
            for (const selector of ['.bubble-sent','.bubble-received','.floating-separator','.message-touch > p.muted']) {
                const target=page.locator('.thread '+selector).first();
                await expect(target).toBeVisible();
                const contrast=await target.evaluate(node=>{
                    const style=getComputedStyle(node);
                    const luminance=rgb=>{
                        const [r,g,b]=rgb.match(/[\d.]+/g).map(value=>{
                            const v=Number(value)/255;
                            return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
                        });
                        return .2126*r+.7152*g+.0722*b;
                    };
                    if (style.backgroundImage!=='none' || !style.backgroundColor.startsWith('rgb(')) return 0;
                    const [a,b]=[luminance(style.backgroundColor),luminance(style.color)].sort((x,y)=>x-y);
                    return (b+.05)/(a+.05);
                });
                expect(contrast,selector).toBeGreaterThanOrEqual(4.5);
            }
        }
        await page.setViewportSize({width:390,height:480});
        const input=page.getByRole('textbox',{name:'Message',exact:true});
        await input.fill('A long draft 🌳 '.repeat(24));
        await expect(input).toBeInViewport();
        await expect(input).toHaveValue(/🌳/);
    } finally { await context.close(); }
});

test('wallpaper studio previews themes, applies favorites and keeps chat overrides private', async ({page})=>{
    test.setTimeout(70000);
    const button=name=>page.getByRole('button',{name,exact:true});
    const editor=page.getByRole('dialog',{name:'Chat wallpaper'});
    const choose=name=>editor.getByRole('button',{name,exact:true}).click();
    const profile=()=>page.getByTitle('Profile and settings').click();
    const open=()=>page.getByRole('button',{name:/Chat wallpaper/}).click();
    const skin=page.locator('.thread > .wp-surface');
    const captureWallpaper=async name=>{
        if (process.env.VIBELY_CAPTURE==='1') {
            await page.waitForTimeout(400);
            await capture(page,'wallpaper-'+name);
        }
    };
    await signIn(page,'riya');
    await page.locator('.chat-row').filter({hasText:'Weekend Club'}).click();
    await expect(page.getByRole('log')).toContainText('camera');
    await expect(page.locator('.welcome-toast')).toHaveCount(0);
    await expect(skin).toHaveCSS('background-color','rgb(238, 244, 236)');
    await expect(skin).toHaveCSS('pointer-events','none');
    const node=await skin.elementHandle();
    await page.getByRole('textbox',{name:'Message',exact:true}).fill('Draft 🌿');
    await expect.poll(()=>node.evaluate(n=>n.isConnected)).toBe(true);
    await captureWallpaper('signature');
    if (process.env.VIBELY_CAPTURE==='1') {
        await page.setViewportSize({width:390,height:844});
        await captureWallpaper('mobile');
        await page.setViewportSize({width:1280,height:800});
    }
    await profile();
    await open();
    for (const [width,height] of [[360,800],[390,844],[430,932],[844,390],[390,480],[768,1024],[1024,1366],[1440,900],[1920,1080]]) {
        await page.setViewportSize({width,height});
        await expect(editor).toBeInViewport({ratio:.99});
        await expect(button('Apply to all chats')).toBeInViewport();
        await expect(button('Full preview')).toBeInViewport();
        await expect.poll(()=>editor.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
        if (height===844 || width===1440) await captureWallpaper('editor-'+width);
    }
    await choose('Full preview');
    await expect(button('Close full preview')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(button('Full preview')).toBeVisible();
    await choose('Abstract');
    await choose('Cosmic Dreams');
    await choose('Colors');
    await choose('Midnight Navy');
    await choose('Adjust');
    await editor.getByLabel('Intensity',{exact:true}).press('End');
    await editor.getByLabel('Pattern size',{exact:true}).press('Home');
    await choose('rich');
    await choose('Save favorite');
    await choose('Dark');
    await choose('Evergreen');
    await choose('Apply to all chats');
    await expect(editor).toHaveCount(0);
    await expect(skin.locator('div')).toHaveCSS('mask-image',/cosmic-dreams-rich/);
    await expect(skin.locator('div')).toHaveCSS('mask-size',/^672px/);
    await page.getByRole('switch',{name:'Dark mode'}).click();
    await expect(skin.locator('div')).toHaveCSS('mask-image',/evergreen-classic/);
    await button('Close profile').click();
    await captureWallpaper('dark');
    await page.locator('.thread-identity').click();
    await open();
    await choose('Botanical Journal');
    await choose('Apply to this chat');
    await expect(editor).toHaveCount(0);
    await button('Close panel').click();
    await page.reload();
    await page.locator('.chat-row').filter({hasText:'Weekend Club'}).click();
    await expect(skin.locator('div')).toHaveCSS('mask-image',/botanical-journal/);
    if (process.env.VIBELY_TEST_BUILD==='1') {
        await page.evaluate(()=>navigator.serviceWorker.ready);
        const mask='/wallpapers/v1/botanical-journal-classic.webp';
        await expect.poll(()=>page.evaluate(async path=>!!(await caches.match(path)),mask)).toBe(true);
        await page.context().setOffline(true);
        await page.reload();
        await page.locator('.chat-row').filter({hasText:'Weekend Club'}).click();
        await expect(skin.locator('div')).toHaveCSS('mask-image',/botanical-journal/);
        expect(await page.evaluate(async path=>{
            const image=new Image();
            image.src=path;
            await image.decode();
            return image.naturalWidth;
        },mask)).toBe(2048);
        await page.context().setOffline(false);
    }
    await profile();
    await open();
    await choose('Favorites');
    await expect(editor.locator('.wp-tiles')).toContainText('Cosmic Dreams');
    await choose('Patterns');
    await choose('Retro Nostalgia');
    await choose('Apply to all chats');
    await expect(editor).toHaveCount(0);
    await button('Close profile').click();
    await expect(skin.locator('div')).toHaveCSS('mask-image',/botanical-journal/);
    await page.locator('.thread-identity').click();
    await open();
    await choose('Use global wallpaper');
    await choose('Apply to this chat');
    await expect(editor).toHaveCount(0);
    await button('Close panel').click();
    await expect(skin.locator('div')).toHaveCSS('mask-image',/retro-nostalgia/);
    await page.locator('.chat-row').filter({hasText:'Tara Roy'}).click();
    await page.locator('.thread-identity').click();
    await open();
    await choose('Colors');
    await choose('Solid color');
    const hex=editor.getByLabel('Background hex');
    await hex.fill('bad');
    await expect(button('Apply to this chat')).toBeDisabled();
    await hex.fill('#aabbcc');
    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
    await expect(skin.locator('div')).toHaveCSS('mask-image',/retro-nostalgia/);
    await open();
    await choose('Colors');
    await choose('Solid color');
    await hex.fill('#aabbcc');
    await page.route('**/users/wallpapers',r=>r.fulfill({status:503,json:{}}),{times:1});
    await choose('Apply to this chat');
    await expect(editor.getByRole('status')).toContainText('Couldn’t save');
    await choose('Apply to this chat');
    await expect(editor).toHaveCount(0);
    await expect(skin).toHaveCSS('background-color','rgb(170, 187, 204)');
    await expect(skin.locator('div')).toHaveCount(0);
});

test('wallpaper photo rejects disguised files and survives refresh, offline use and removal',async ({page})=>{
    test.setTimeout(50000);
    const dialog=page.getByRole('dialog',{name:'Chat wallpaper'});
    const open=async()=>{
        await page.getByTitle('Profile and settings').click();
        await page.getByRole('button',{name:/Chat wallpaper/}).click();
    };
    const choose=name=>dialog.getByRole('button',{name,exact:true}).click();
    const image=page.locator('.thread > .wp-image img');
    const chat=()=>page.locator('.chat-row').filter({hasText:'Weekend Club'}).click();
    await signIn(page,'riya');
    await chat();
    await open();
    await choose('Photo');
    const file=dialog.getByLabel('Wallpaper image');
    await file.setInputFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from('<svg/>')});
    await expect(dialog.locator('footer')).toContainText('Choose a JPEG');
    await file.setInputFiles('client/public/landing/lake.jpg');
    await dialog.getByLabel('Blur',{exact:true}).press('ArrowRight');
    await dialog.getByLabel('Zoom',{exact:true}).press('ArrowRight');
    const preview=dialog.locator('.wp-preview');
    const bounds=await preview.boundingBox();
    await page.mouse.move(bounds.x+100,bounds.y+100);
    await page.mouse.down();
    await page.mouse.move(bounds.x+155,bounds.y+155);
    await page.mouse.up();
    await expect.poll(()=>dialog.getByLabel('Horizontal position',{exact:true}).inputValue().then(Number)).toBeLessThan(50);
    await choose('Patterns');
    await expect(dialog.locator('.wp-preview .wp-image img')).toBeVisible();
    await choose('Colors');
    await expect(dialog.locator('.wp-preview .wp-image img')).toBeVisible();
    await choose('Apply to all chats');
    await expect(dialog).toHaveCount(0);
    await expect.poll(()=>image.evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
    await expect(image).toHaveCSS('filter','blur(1px)');
    await page.reload();
    await chat();
    await expect.poll(()=>image.evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
    if (process.env.VIBELY_TEST_BUILD==='1') {
        await page.evaluate(()=>navigator.serviceWorker.ready);
        await page.context().setOffline(true);
        await page.reload();
        await chat();
        await expect.poll(()=>image.evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
        await page.context().setOffline(false);
    }
    await open();
    await choose('Photo');
    await choose('Remove photo');
    await choose('Apply to all chats');
    await expect(dialog).toHaveCount(0);
    await expect(image).toHaveCount(0);
});

test('wallpaper edits in a second browser protect newer settings and reset to the default',async ({page,browser})=>{
    const second=await browser.newPage();
    const editor=p=>p.getByRole('dialog',{name:'Chat wallpaper'});
    const open=p=>p.getByRole('button',{name:/Chat wallpaper/}).click();
    const choose=(p,name)=>editor(p).getByRole('button',{name,exact:true}).click();
    try {
        for (const p of [page,second]) {
            await signIn(p,'nora',null);
            await p.getByTitle('Profile and settings').click();
            await open(p);
        }
        await choose(second,'Evergreen');
        await choose(page,'Golden Hour');
        await choose(page,'Apply to all chats');
        await expect(editor(page)).toHaveCount(0);
        await choose(second,'Apply to all chats');
        await expect(editor(second).getByRole('status')).toContainText('Another device saved changes');
        await choose(second,'Cancel');
        await open(second);
        await expect(editor(second).locator('.wp-caption')).toContainText('Golden Hour');
        await choose(second,'Reset to default');
        await choose(second,'Apply to all chats');
        await expect(editor(second)).toHaveCount(0);
        await page.reload();
        await page.getByTitle('Profile and settings').click();
        await open(page);
        await expect(editor(page).locator('.wp-caption')).toContainText('Little Moments');
    } finally { await second.close(); }
});
