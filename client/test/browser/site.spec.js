import { test, expect } from '@playwright/test';

test('the public footer reaches each page and survives direct visits', async ({ page }) => {
    await page.goto('/');
    const footer = page.locator('footer');
    await expect(footer).toContainText('© ' + new Date().getFullYear() + ' Vibely. All rights reserved.');
    for (const [label, path, heading] of [
        ['About us', 'about', /A shared moment/],
        ['Help center', 'help', /How can we help/],
        ['Contact us', 'contact'],
        ['Privacy Policy', 'privacy'],
        ['Terms and Conditions', 'terms'],
        ['Cookies and storage', 'cookies'],
        ['Copyright', 'copyright'],
        ['Safety center', 'safety'],
    ]) {
        await footer.getByRole('link', { name: label, exact: true }).click();
        await expect(page).toHaveURL('/' + path);
        await expect(page.locator('h1')).toHaveText(heading || label);
        await page.reload();
        await expect(page.locator('h1')).toBeInViewport();
        await expect(page).toHaveTitle(/· Vibely$/);
        await expect(page.locator('meta[name="description"]')).not.toHaveAttribute('content', '');
    }
    await footer.getByRole('link', { name: 'Explore features' }).click();
    await expect(page.locator('#features')).toBeInViewport();
});

test('mobile policy contents, cross-links and print layout are usable', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 720 });
    await page.goto('/privacy-policy');
    await expect(page).toHaveURL('/privacy');
    const contents = page.getByRole('navigation', { name: 'On this page' });
    await contents.getByRole('button').click();
    await contents.getByRole('link', { name: 'Providers and international use' }).click();
    await expect(contents.getByRole('button')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#providers h2')).toBeInViewport();
    await page.locator('article').getByRole('link', { name: 'Cookies and storage' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cookies and storage');
    await page.goto('/terms-and-conditions');
    await expect(page).toHaveURL('/terms');
    await page.evaluate(() => { window.print = () => { window.printRequested = true; }; });
    await page.getByRole('button', { name: 'Print', exact: true }).click();
    expect(await page.evaluate(() => window.printRequested)).toBe(true);
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('footer')).toBeHidden();
    await expect(page.locator('.home-page')).toHaveCSS('overflow', 'visible');
    await expect(page.locator('#changes')).toContainText('general@vibely.com');
});

test('help search filters articles and opens the correct contact topic', async ({ page }) => {
    await page.goto('/help');
    const search = page.getByRole('searchbox');
    await search.fill('no such topic');
    await page.getByRole('button', { name: 'Show all articles' }).click();
    await expect(search).toBeFocused();
    await page.getByRole('button', { name: 'Account', exact: true }).click();
    await search.fill('delete my account');
    await expect(page.getByRole('status')).toHaveText('1 article');
    await page.getByText('How do I delete my account?').click();
    await page.getByRole('link', {name: 'Request account deletion'}).click();
    await expect(page.getByRole('combobox')).toHaveValue('privacy');
    const compose = page.getByRole('link', { name: 'Open email app' });
    await expect(compose).toHaveAttribute('href', /^mailto:general@vibely\.com\?subject=.*Privacy/);
    await page.getByRole('combobox').selectOption('copyright');
    await expect(compose).toHaveAttribute('href', /subject=.*Copyright/);
    await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text; } } });
    });
    await page.getByRole('button', { name: 'Copy email address' }).click();
    await expect(page.getByRole('status')).toHaveText('Email address copied.');
    expect(await page.evaluate(() => window.copied)).toBe('general@vibely.com');
});

test('signup opens independent policies without losing the form or accepting on behalf of the user', async ({ page }) => {
    await page.goto('/signup');
    await page.getByLabel('Full name').fill('Tara Roy');
    await expect(page.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
    await page.getByRole('button', { name: 'Terms and Conditions' }).click();
    const sheet = page.getByRole('dialog');
    const popup = page.waitForEvent('popup');
    await sheet.getByRole('link', { name: 'Open full page' }).click();
    const terms = await popup;
    await expect(terms.locator('h1')).toHaveText('Terms and Conditions');
    expect(await terms.locator('article section').allTextContents()).toEqual(await sheet.locator('article section').allTextContents());
    await terms.close();
    await page.keyboard.press('Escape');
    await expect(page.getByLabel('Full name')).toHaveValue('Tara Roy');
    await expect(page.getByRole('checkbox')).not.toBeChecked();
});

test('day and night transition both ways and keep the moon above the lake landscape', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/');
    const toggle = page.getByRole('button', { name: 'Night view' });
    const sky = page.locator('.home-night');
    const moon = page.locator('.tour-moon');
    await expect(moon).toHaveCSS('opacity', '0');
    await toggle.click();
    await expect(sky).toHaveCSS('opacity', '1');
    await expect(moon).toHaveCSS('opacity', '1');
    for (const width of [320, 390, 740, 790, 1440, 1920]) {
        await page.setViewportSize({ width, height: 800 });
        const disk = await moon.boundingBox();
        const lake = await page.locator('img.home-panorama').boundingBox();
        expect(Math.abs(disk.width - disk.height)).toBeLessThan(1);
        expect(disk.y + disk.height).toBeLessThan(lake.y + lake.height * .3);
    }
    await toggle.click();
    await expect(sky).toHaveCSS('opacity', '0');
    await expect(moon).toHaveCSS('opacity', '0');
});

test('a visitor can explore the weekend, reconfirm plans and try the map and wallpapers', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const night = page.getByRole('button', { name: 'Night view' });
    await night.click();
    await expect(night).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.tour-moon')).toHaveCSS('transition-duration', '0s');
    await expect(page.locator('.tour-moon')).toHaveCSS('opacity', '1');
    await page.getByRole('link', { name: 'See how it works' }).click();
    await page.getByRole('button', { name: 'Group plans' }).click();
    const preview = page.getByRole('group', { name: 'Feature preview' });
    const going = preview.getByRole('button', { name: 'Going', exact: true });
    await going.click();
    await preview.getByRole('button', { name: 'Try a time change' }).click();
    await expect(preview).toContainText('Sunday at 11 am');
    await expect(going).toHaveAttribute('aria-pressed', 'false');
    await expect(preview.getByRole('status')).toContainText('Can you still go?');
    await preview.getByRole('button', { name: 'Maybe' }).click();
    await expect(preview.getByRole('status')).toContainText('Maybe');

    const tour = page.getByRole('navigation', { name: 'Explore Vibely' });
    await tour.getByRole('link', { name: 'Calls' }).click();
    await expect(tour.getByRole('link', { name: 'Calls' })).toHaveAttribute('aria-current', 'location');
    const map = page.getByAltText(/Willow Lake trail map/);
    await expect.poll(() => map.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await page.getByRole('button', { name: '8×' }).click();
    await expect(map).toHaveCSS('transform', 'matrix(8, 0, 0, 8, 0, 0)');
    await page.getByRole('button', { name: '1×' }).click();
    await expect(map).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');

    await tour.getByRole('link', { name: 'Style' }).click();
    const sample = page.getByRole('button', { name: 'Cosmic Dreams' });
    await sample.click();
    await expect(sample).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Dark wallpaper preview' }).click();
    await expect(page.locator('.tour-chat')).toHaveCSS('background-color', 'rgb(224, 237, 245)');
    for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        expect(await page.locator('.home-page').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    const panorama = page.locator('.tour-invite img');
    await panorama.scrollIntoViewIfNeeded();
    await expect(panorama).toHaveAttribute('src', '/landing/bay-anime.webp');
    await expect.poll(() => panorama.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await page.getByRole('link', { name: 'Get started with Vibely' }).click();
    await expect(page).toHaveURL(/\/signup$/);
});
