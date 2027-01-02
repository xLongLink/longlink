import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';

import { chromium, type Page, type Route } from 'playwright';
import { z } from 'zod';

const token = Bun.env.VSWORK_TOKEN!;
const fixture = Bun.env.VSWORK_BROWSER_FIXTURE!;
if (!token || !fixture) throw new Error('Run bash web/tests/editor/browser.sh');
const port = Number(Bun.env.API_TEST_PORT);
const other = Number(Bun.env.SECOND_TEST_PORT);
const development = Bun.env.WEB_DEV === '1';
const output = '../api/src/.static/web';

async function publishedSite() {
    const paths = z.array(z.string()).parse(await Bun.file(`${output}/spa.json`).json());
    const index = Bun.file(`${output}/index.html`);
    const routes: Bun.Serve.Routes<undefined, string> = { '/': index };
    for (const path of paths) {
        const route = path.replace('{organization}', ':organization');
        routes[route] = index;
        routes[`${route}/`] = index;
    }
    for (const path of new Bun.Glob('**/*').scanSync(output)) {
        if (path === 'index.html' || path === '404.html') continue;
        const file = Bun.file(`${output}/${path}`);
        routes[`/${path}`] = file;
        if (path.endsWith('/index.html')) routes[`/${path.slice(0, -'index.html'.length)}`] = file;
    }
    routes['/index.html'] = (request: Request) => Response.redirect(`/${new URL(request.url).search}`, 308);
    return {
        hostname: '127.0.0.1',
        development: false,
        routes,
        fetch: () => new Response(Bun.file(`${output}/404.html`), { status: 404, headers: { 'X-Robots-Tag': 'noindex' } })
    };
}

const site = development ? (await import('@web/server')).default : await publishedSite();
const server = Bun.serve<undefined, string>({
    ...site,
    port: Number(Bun.env.WEB_TEST_PORT)
});
const browser = await chromium.launch();
let page: Page;
const hostRequests: string[] = [];

beforeEach(async () => {
    page = await browser.newPage({ colorScheme: 'dark' });
    page.on('request', (request) => {
        if (/webWorkerExtensionHostIframe|extensionHostWorkerMain/.test(request.url())) {
            hostRequests.push(request.url());
        }
    });
    await page.route('**/api/v1/me', (route) =>
        route.fulfill({
            json: {
                id: '00000000-0000-4000-8000-000000000001',
                name: 'Editor User',
                email: 'editor@example.com',
                avatar: '',
                theme: 'system',
                administrator: false
            }
        })
    );
    await page.route('**/api/v1/me/organizations', (route) => route.fulfill({ json: [] }));
    const projects = [port, other].map(number => ({ name: `Project ${number}`, origin: `https://project-${number}.example` }));
    await page.route('**/api/v1/workstations', route => route.fulfill({ json: [{
        id: '00000000-0000-4000-8000-000000000002', name: 'Test workstation', online: true, status: 'online', projects
    }] }));
    await page.route('**/api/v1/workstations/*/access', route => route.fulfill({ json: 'ticket' }));
    for (const [index, project] of projects.entries()) {
        await page.route(`${project.origin}/v1/session`, route => route.fulfill({
            headers: { 'Access-Control-Allow-Origin': server.url.origin }, json: index ? `${token}-second` : token
        }));
    }
    // Forward the simulated tunnel origins to the two installed IDE processes.
    await page.addInitScript(([first, second]) => {
        function local(url: string) {
            return url.replace(new RegExp(`^(https|wss)://project-(${first}|${second})\\.example/`),
                (_, protocol, number) => `${protocol === 'wss' ? 'ws' : 'http'}://127.0.0.1:${number}/`);
        }
        window.fetch = new Proxy(window.fetch, {
            apply(request, receiver, args) {
                const url = String(args[0]);
                if (!url.endsWith('/v1/session') && local(url) !== url) args[0] = local(url);
                return Reflect.apply(request, receiver, args);
            }
        });
        window.WebSocket = class extends WebSocket {
            constructor(url: string | URL, protocols?: string | string[]) {
                super(local(String(url)), protocols);
                if (this.url === `ws://127.0.0.1:${first}/v1/workspace`) {
                    const disconnect = () => this.close();
                    window.addEventListener('testDisconnect', disconnect, { once: true });
                    this.addEventListener('close', () => window.removeEventListener('testDisconnect', disconnect), { once: true });
                }
            }
        };
    }, [port, other]);
});

afterEach(async () => {
    await page.close();
    if (hostRequests.length)
        throw new Error(`Unexpected extension host requests: ${hostRequests.splice(0).join(', ')}`);
});

afterAll(async () => {
    await server.stop(true);
    await browser.close();
});

function trackAccountRequests() {
    const requests: string[] = [];
    page.on('request', request => {
        const path = new URL(request.url()).pathname;
        if (path === '/api/v1/me' || path === '/api/v1/me/organizations') requests.push(path);
    });
    return requests;
}

function projectButton(number: number) {
    return page.getByRole('button', { name: `Project ${number}`, exact: true });
}

async function connect(port: number) {
    await page.getByRole('link', { name: 'Open project' }).click();
    await page.getByRole('button', { name: 'View projects on Test workstation' }).click();
    await projectButton(port).click();
    const project = page.frameLocator(`iframe[title="project (project-${port}.example)"]`);
    const explorer = project.getByRole('tab', { name: /^Explorer/ });
    await explorer.waitFor();
    if ((await explorer.getAttribute('aria-selected')) !== 'true') await explorer.click();
    return project;
}

if (Bun.env.WEB_BENCH === '1') {
    for (let run = 1; run <= 5; run++) {
        test(`workspace startup ${run}`, async () => {
            await page.goto(server.url.href);
            const workerRequests: string[] = [];
            page.on('requestfinished', request => {
                const url = new URL(request.url());
                if (url.pathname.startsWith('/editor/out/') && /worker.*\.js$/i.test(url.pathname)) {
                    workerRequests.push(`${url.pathname.split('/').pop()}: ${Math.round(request.timing().responseEnd)}ms`);
                }
            });
            await page.addInitScript(() => performance.setResourceTimingBufferSize(1000));
            const project = await connect(port);
            await project.getByRole('treeitem', { name: 'example.txt' }).dblclick();
            const line = project.locator('.view-lines .view-line').filter({ hasText: 'browser fixture' }).first();
            await line.click();
            await page.keyboard.press('Home');
            await page.keyboard.type('x');
            await line.filter({ hasText: 'xbrowser' }).waitFor({ timeout: 3000 });
            const metrics = await line.evaluate(() => {
                const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
                const css = resources.filter(r => new URL(r.name).pathname.endsWith('.css'));
                return {
                    editMs: Math.round(performance.now()),
                    requests: resources.length,
                    bytes: resources.reduce((sum, r) => sum + r.transferSize, 0),
                    css: css.length,
                    cssMs: css.length ? Math.round(Math.max(...css.map(r => r.responseEnd)) - Math.min(...css.map(r => r.startTime))) : 0
                };
            });
            console.log({ run, ...metrics, workerRequests });
            await page.keyboard.press('Control+z');
        });
    }
}

test('the activity bar separates paired servers from open projects', async () => {
    // Arrange
    await page.goto(server.url.href);
    const bar = page.getByRole('navigation', { name: 'Activity bar' });
    const panel = page.getByRole('navigation', { name: 'Sidebar options' });
    await panel.getByText('No open projects').waitFor();

    // Act
    await bar.getByRole('button', { name: 'Servers' }).click();
    await panel.getByText('Test workstation').click();
    await page.getByRole('main').getByRole('heading', { name: 'Test workstation' }).waitFor();
    await projectButton(port).waitFor();
    expect(await panel.getByRole('link', { name: /Test workstation/ }).getAttribute('aria-current')).toBe('page');
    await page.goBack();

    // Assert
    await panel.getByRole('link', { name: 'Open project' }).waitFor();
    expect(await panel.getByText('Test workstation').count()).toBe(0);
    expect(await bar.getByRole('button', { name: 'Projects' }).getAttribute('aria-expanded')).toBe('true');
});

test.each(['VSWork: Connect in New Window', 'New Window'])('%s opens the canonical home route directly', async action => {
    // Arrange
    await page.goto(server.url.href);
    const project = await connect(port);
    await page.keyboard.press('F1');
    await project.locator('.quick-input-widget input:visible').fill(`>${action}`);
    const opened = page.context().waitForEvent('page');

    // Act
    await page.keyboard.press('Enter');
    const next = await opened;

    // Assert
    try {
        await next.waitForURL(server.url.href, { waitUntil: 'domcontentloaded' });
        expect(new URL(await next.evaluate(() => performance.getEntriesByType('navigation')[0].name)).pathname).toBe('/');
        expect(await next.evaluate(() => window.opener === null)).toBe(true);
    } finally {
        await next.close();
    }
});

test('reopening a workstation project reuses the editor without requesting credentials', async () => {
    // Arrange
    await page.goto(server.url.href);
    const project = await connect(port);
    await project.getByRole('treeitem', { name: 'example.txt' }).dblclick();
    await project.getByRole('tab', { name: 'example.txt' }).waitFor();
    await project.getByRole('button', { name: 'Switch Project' }).click();
    const requests: string[] = [];
    page.on('request', request => {
        const path = new URL(request.url()).pathname;
        if (path.endsWith('/access') || path === '/v1/session' || path === '/v1/workspace') requests.push(path);
    });

    // Act
    await connect(port);

    // Assert
    await project.getByRole('tab', { name: 'example.txt' }).waitFor();
    expect(requests).toEqual([]);
});

const laptop = '00000000-0000-4000-8000-000000000002';
const desktop = '00000000-0000-4000-8000-000000000003';

async function pairedWorkstations() {
    const project = { name: `Project ${port}`, origin: `https://project-${port}.example` };
    await page.route('**/api/v1/workstations', route => route.fulfill({ json: [
        { id: laptop, name: 'Test workstation', online: true, status: 'online',
            projects: [project, { ...project, name: 'Renamed' }] },
        { id: desktop, name: 'Desktop', online: true, status: 'online', projects: [project] }
    ] }));
}

test('a different device or advertised name at the same address cannot replace an open draft', async () => {
    // Arrange
    await pairedWorkstations();
    await page.goto(server.url.href);
    const project = await connect(port);
    await project.getByRole('treeitem', { name: 'example.txt' }).dblclick();
    await project.locator('.view-lines .view-line').filter({ hasText: 'browser fixture' }).first().click();
    await page.keyboard.type('original draft');
    const draft = project.locator('.view-lines').filter({ hasText: /original\s+draft/ }).first();
    await draft.waitFor();
    await project.getByRole('button', { name: 'Switch Project' }).click();

    // Act
    await page.getByRole('link', { name: 'Open project' }).click();
    await page.getByRole('button', { name: 'View projects on Desktop' }).click();
    await projectButton(port).click();
    const conflict = page.getByRole('alert').filter({ hasText: 'already in use' });
    await conflict.waitFor();
    await page.getByRole('button', { name: 'Back to workstations' }).click();
    await page.getByRole('button', { name: 'View projects on Test workstation' }).click();
    await page.getByRole('button', { name: 'Renamed' }).click();

    // Assert
    await conflict.waitFor();
    await projectButton(port).click();
    await draft.waitFor();
    expect(await page.locator('iframe[data-workspace]').count()).toBe(1);
});

test('switching workstation links aborts pending discovery and shows the requested device', async () => {
    // Arrange
    await pairedWorkstations();
    const discovery = `http://127.0.0.1:${port}/v1/workspace`;
    await page.route(discovery, () => {});
    await page.goto(`${server.url.href}#connect/${laptop}`);
    const pending = page.waitForRequest(discovery);
    await projectButton(port).click();
    const request = await pending;
    const aborted = page.waitForEvent('requestfailed', { predicate: failed => failed === request, timeout: 5000 });

    // Act
    await page.getByRole('link', { name: /Desktop/ }).click();

    // Assert
    await aborted;
    await page.getByRole('main').getByRole('heading', { name: 'Desktop' }).waitFor();
    expect(await page.getByRole('dialog').count()).toBe(0);
    expect(await projectButton(port).isEnabled()).toBe(true);
    expect(await page.locator('iframe[data-workspace]').count()).toBe(0);
});

test('workstation progress keeps projects disabled until the tunnel is online', async () => {
    // Arrange
    await page.clock.install();
    let status = 'provisioning';
    await page.route('**/api/v1/workstations', route => route.fulfill({ json: [{
        id: '00000000-0000-4000-8000-000000000002', name: 'Laptop', status, online: status === 'online',
        projects: [{ name: 'Notes', origin: 'https://notes.example' }]
    }] }));
    await page.goto(server.url.href);
    await page.getByRole('link', { name: 'Open project' }).click();
    const machines = page.getByRole('dialog', { name: 'Workstations' });
    const laptop = machines.getByRole('button', { name: 'View projects on Laptop' });
    await laptop.waitFor();
    expect(await machines.getByText('Notes').count()).toBe(0);
    await laptop.click();
    const dialog = page.getByRole('dialog', { name: 'Projects' });
    const notes = dialog.getByRole('button', { name: 'Notes' });
    await dialog.getByText('provisioning', { exact: true }).waitFor();
    expect(await notes.isDisabled()).toBe(true);

    // Act
    status = 'connecting';
    await page.clock.fastForward(11000);
    await dialog.getByText('connecting', { exact: true }).waitFor();
    expect(await notes.isDisabled()).toBe(true);
    status = 'online';
    await page.clock.fastForward(11000);

    // Assert
    await dialog.getByText('online', { exact: true }).waitFor();
    expect(await notes.isEnabled()).toBe(true);
    await dialog.getByRole('button', { name: 'Back to workstations' }).click();
    await laptop.waitFor();
    expect(await machines.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test('the Servers add action shows pairing without existing workstation controls', async () => {
    // Arrange
    await page.route('**/api/v1/workstations', route => route.fulfill({ json: [{
        id: crypto.randomUUID(), name: 'Laptop', status: 'online', online: true, projects: []
    }] }));
    await page.route('**/api/v1/workstations/code', route => route.fulfill({ json: 'test-pairing-code' }));
    await page.goto(server.url.href);
    await page.getByRole('button', { name: 'Servers', exact: true }).click();
    await page.getByText('Laptop', { exact: true }).waitFor();

    // Act
    await page.getByRole('link', { name: 'Add workstation' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add workstation' });
    await dialog.getByLabel('Name').fill('Office');
    await dialog.getByRole('button', { name: 'Create' }).click();

    // Assert
    await dialog.getByText('test-pairing-code').waitFor();
    expect(await dialog.getByText('Laptop', { exact: true }).count()).toBe(0);
});

test('adding a workstation displays a private pairing code without manual credentials', async () => {
    // Arrange
    await page.route('**/api/v1/workstations', route => route.fulfill({ json: [] }));
    await page.route('**/api/v1/workstations/code', route => route.fulfill({ json: 'test-pairing-code' }));
    await page.goto(server.url.href);

    // Act
    await page.getByRole('link', { name: 'Open project' }).click();
    await page.getByRole('button', { name: 'Add workstation' }).click();

    // Assert
    const dialog = page.getByRole('dialog', { name: 'Add workstation' });
    await dialog.getByLabel('Name').fill('Desktop');
    await dialog.getByRole('button', { name: 'Create' }).click();
    await dialog.getByText('test-pairing-code').waitFor();
    expect(await dialog.locator('input').count()).toBe(0);
    expect(await dialog.evaluate(element => element.getBoundingClientRect().width)).toBeCloseTo(Math.min(1400, page.viewportSize()!.width * 0.8), 1);
    await page.setViewportSize({ width: 320, height: 640 });
    expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test('the activity bar collapses to icons and keeps account actions accessible', async () => {
    // Arrange
    await page.goto(server.url.href);
    const bar = page.getByRole('navigation', { name: 'Activity bar' });
    const editors = bar.getByRole('button', { name: 'Projects', exact: true });
    const options = page.getByRole('navigation', { name: 'Sidebar options' });
    await options.getByRole('link', { name: 'Open project' }).waitFor();

    // Act
    await editors.click();
    await options.waitFor({ state: 'hidden' });
    const account = bar.getByRole('button', { name: 'Account', exact: true });
    await account.press('Enter');
    await page.getByRole('button', { name: 'Sign out' }).waitFor();
    await page.keyboard.press('Escape');

    // Assert
    await page.getByRole('button', { name: 'Sign out' }).waitFor({ state: 'hidden' });
    expect(await account.evaluate(button => button === document.activeElement)).toBe(true);
    await page.setViewportSize({ width: 390, height: 720 });
    await editors.click();
    await options.getByRole('link', { name: 'Open project' }).click();
    await page.getByRole('button', { name: 'View projects on Test workstation' }).click();
    await projectButton(port).waitFor();
    expect(await editors.getAttribute('aria-expanded')).toBe('false');
});

test('workbench account navigation opens settings and returns to the live project', async () => {
    // Arrange
    await page.goto(server.url.href);
    const project = await connect(port);
    const avatar = project.locator('img.accounts-avatar');
    await avatar.waitFor();
    expect(await avatar.getAttribute('src')).toBe(await page.locator('[popovertarget="editor-account"] img').first().getAttribute('src'));
    await project.locator('.action-label.has-avatar').click();
    expect(await page.getByText('Administration', { exact: true }).count()).toBe(0);

    // Act
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await project.getByRole('button', { name: 'Account', exact: true }).click();
    await project.getByLabel('Username').press('Escape');
    await project.getByLabel('Username').waitFor({state:'hidden'});

    // Assert
    await project.getByRole('tab', { name: /^Explorer/ }).waitFor();
    expect(await page.locator('iframe[data-workspace]').count()).toBe(1);
});

test('back from organizations restores the active editor without restarting the session', async () => {
    // Arrange
    await page.goto(server.url.href);
    const project = await connect(port);
    await project.getByRole('treeitem', { name: 'example.txt' }).dblclick();
    const line = project.locator('.view-lines .view-line').filter({ hasText: 'browser fixture' }).first();
    await line.click();
    await page.keyboard.press('Home');
    await page.keyboard.type('draft-');
    await page.keyboard.press('Shift+Home');
    const selection = project.locator('.part.statusbar').getByText(/6 selected/);
    await selection.waitFor();
    await page.route('**/api/v1/me/invitations', route => route.fulfill({ json: [] }));
    const loads: string[] = [];
    page.on('request', request => {
        const path = new URL(request.url()).pathname;
        if (['/editor/workspace.html', '/api/v1/me', '/api/v1/me/organizations'].includes(path)) loads.push(path);
    });

    // Act
    await project.locator('.action-label.has-avatar').click();
    await page.locator('#editor-account').getByRole('link', { name: 'Organizations', exact: true }).click();
    await page.getByRole('button', { name: 'Create organization' }).click();
    const creation = page.getByRole('dialog', { name: 'Create organization' });
    await creation.getByRole('button', { name: 'Cancel' }).click();
    expect(await page.locator('main[data-editor-settings]').count()).toBe(0);
    await line.waitFor();
    await page.goBack();

    // Assert
    await line.waitFor();
    await selection.waitFor();
    await page.keyboard.press('Control+z');
    await project.locator('.view-lines .view-line').filter({ hasText: /^browser\s+fixture$/ }).first().waitFor();
    expect(loads).toEqual([]);
});

test('Explorer leaves space between file icons and filenames', async () => {
    // Arrange
    await page.goto(server.url.href);
    const project = await connect(port);

    // Act
    const row = project.getByRole('treeitem', { name: 'example.txt' });
    const icon = await row.locator('.monaco-icon-label').boundingBox();
    const name = await row.locator('.label-name').boundingBox();

    // Assert
    if (!icon || !name) throw new Error('Missing Explorer file label');
    expect(name.x - icon.x).toBeGreaterThan(16);
});

test('account and editor settings share a dialog without a connected project', async () => {
    // Arrange
    await page.goto(server.url.href);
    const originalUrl = page.url();
    await page.getByRole('button', {name:'Account', exact:true}).click();
    await page.getByRole('button', {name:'Settings', exact:true}).click();
    const dialog = page.frameLocator('iframe[title="Settings"]');
    await dialog.getByRole('button', { name: 'Account', exact: true }).click();
    await dialog.getByLabel('Username').waitFor();
    expect(page.url()).toBe(originalUrl);
    expect(await page.locator('iframe[data-workspace]').count()).toBe(0);
    const palette = await dialog.locator('.monaco-workbench').evaluate(element => {
        const style = getComputedStyle(element);
        const sample = document.createElement('span').style;
        return ['--vscode-editor-background', '--vscode-sideBar-background'].map(key => {
            sample.color = style.getPropertyValue(key);
            return sample.color;
        });
    });
    const saved = page.waitForRequest(request => request.url().endsWith('/api/v1/me') && request.method() === 'PATCH');

    // Act
    await dialog.getByLabel('Username').fill('Edited name');
    await dialog.getByLabel('Username').press('Tab');
    expect((await saved).postDataJSON()).toEqual({name: 'Edited name', theme: 'system'});
    await dialog.getByRole('treeitem', { name: /^Commonly Used/ }).first().click();

    // Assert
    await dialog.locator('[data-key="editor.fontSize"] input').first().waitFor();
    await page.keyboard.press('Escape');
    await page.locator('iframe[title="Settings"]').waitFor({state:'detached'});
    expect(await page.locator('.editor-content').evaluate(node => getComputedStyle(node).backgroundColor)).toBe(palette[0]);
    expect(await page.locator('x-editor-sidebar').evaluate(node => getComputedStyle(node).backgroundColor)).toBe(palette[1]);
});

test('editor settings load server overrides and patch only changed preferences', async () => {
    // Arrange
    const user = {
        id: '00000000-0000-4000-8000-000000000001',
        name: 'Editor User', email: 'editor@example.com', avatar: '', theme: 'system', administrator: false,
        preferences: { 'editor.fontSize': 19, 'editor.wordWrap': 'on' }
    };
    await page.route('**/api/v1/me', route => route.fulfill({json: user}));
    await page.goto(server.url.href);
    await page.getByRole('button', { name: 'Account', exact: true }).click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const dialog = page.frameLocator('iframe[title="Settings"]');
    const size = dialog.locator('[data-key="editor.fontSize"] input').first();
    expect(await size.inputValue()).toBe('19');

    // Act
    const saved = page.waitForRequest(request => request.url().endsWith('/api/v1/me') && request.method() === 'PATCH');
    await size.fill('21');
    await size.press('Tab');

    // Assert
    expect((await saved).postDataJSON()).toEqual({preferences: {'editor.fontSize': 21}});
    expect((await saved).headers()['x-longlink-account']).toBe(user.id);
});

test('account menu settings opens editor preferences in the active workspace', async () => {
    // Arrange
    await page.goto(server.url.href);
    const project = await connect(port);
    await project.locator('.action-label.has-avatar').click();

    // Act
    await page.getByRole('button', { name: 'Settings', exact: true }).click();

    // Assert
    await project.getByText('Search settings', { exact: true }).waitFor();
    await project.getByRole('button', { name: 'Account', exact: true }).waitFor();
    expect(await page.locator('#editor-account:popover-open').count()).toBe(0);
});

test('account navigation closes the menu and accepting an invitation reloads memberships', async () => {
    // Arrange
    const organization = { id: crypto.randomUUID(), name: 'Acme', status: 'running' };
    const invitation = { id: crypto.randomUUID(), organization, role: 'read' };
    let joined = false;
    await page.route('**/api/v1/me/invitations', route => route.fulfill({ json: joined ? [] : [invitation] }));
    await page.route(`**/api/v1/me/invitations/${invitation.id}/accept`, route => {
        joined = true;
        return route.fulfill({ status: 204 });
    });
    await page.route('**/api/v1/me/organizations', route => route.fulfill({ json: joined ? [invitation] : [] }));
    await page.goto(server.url.href);
    await page.getByRole('button', { name: 'Account', exact: true }).click();

    // Act
    await page.locator('#editor-account').getByRole('link', { name: 'Organizations' }).click();
    await page.getByRole('heading', { name: 'Invitations' }).waitFor();
    expect(await page.locator('#editor-account').isVisible()).toBe(false);
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Accept' }).click();

    // Assert
    const link = page.locator('x-editor-sidebar').getByRole('link', { name: 'Acme' });
    expect(await link.getAttribute('href')).toBe(`/orgs/${organization.id}/settings`);
});

test('overlapping acceptances refresh the organization list as well as the switcher', async () => {
    // Arrange
    const invitations = ['First team', 'Second team'].map(name => ({
        id: crypto.randomUUID(), role: 'read', organization: { id: crypto.randomUUID(), name, status: 'running' }
    }));
    const pending = invitations.map(() => Promise.withResolvers<Route>());
    const declined = { ...invitations[0], id: crypto.randomUUID(), organization: { ...invitations[0].organization, name: 'Declined team' } };
    const deletion = Promise.withResolvers<Route>();
    const owners = new Set<string | undefined>();
    await page.route('**/api/v1/me/invitations', route => {
        owners.add(route.request().headers()['x-longlink-account']);
        return route.fulfill({ json: [...invitations, declined] });
    });
    await page.route(`**/api/v1/me/invitations/${declined.id}`, route => deletion.resolve(route));
    for (const [index, invitation] of invitations.entries()) {
        await page.route(`**/api/v1/me/invitations/${invitation.id}/accept`, route => pending[index].resolve(route));
    }
    await page.goto(new URL('/user/organizations', server.url).href);
    await page.getByRole('heading', { name: 'Invitations' }).waitFor();
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Decline' }).last().click();
    const remove = await deletion.promise;
    for (const button of (await page.getByRole('button', { name: 'Accept' }).all()).slice(0, 2)) {
        page.once('dialog', dialog => dialog.accept());
        await button.click();
    }

    // Act
    const held = Promise.withResolvers<Route>();
    await page.route('**/api/v1/me/organizations', route => held.resolve(route), { times: 1 });
    await (await pending[0].promise).fulfill({ status: 204 });
    const first = await held.promise;
    await page.route('**/api/v1/me/organizations', route => route.fulfill({ json: invitations }));
    await (await pending[1].promise).fulfill({ status: 204 });
    await page.getByLabel('Switch organization').locator('option').filter({ hasText: 'Second team' }).waitFor({ state: 'attached' });
    await first.fulfill({ json: invitations.slice(0, 1) });

    // Assert
    for (const { organization } of invitations) {
        await page.locator('x-editor-sidebar').getByRole('link', { name: organization.name }).waitFor();
    }
    await page.route('**/api/v1/me/invitations', route => route.fulfill({ json: [] }));
    await remove.fulfill({ status: 204 });
    await page.getByRole('heading', { name: 'Invitations' }).waitFor({ state: 'hidden' });
    for (const action of [remove, ...await Promise.all(pending.map(item => item.promise))]) {
        owners.add(action.request().headers()['x-longlink-account']);
    }
    expect([...owners]).toEqual(['00000000-0000-4000-8000-000000000001']);
});

test('detached invitation refreshes survive further navigation and ignore stale memberships', async () => {
    // Arrange
    const existing = { id: crypto.randomUUID(), name: 'Existing', status: 'running' };
    const membership = { organization: existing, role: 'owner' };
    const organization = { id: crypto.randomUUID(), name: 'Acme', status: 'running' };
    const invitation = { id: crypto.randomUUID(), organization, role: 'read' };
    const pending = Promise.withResolvers<Route>();
    const second = { id: crypto.randomUUID(), organization: { ...organization, id: crypto.randomUUID(), name: 'Second' }, role: 'read' };
    const pendingSecond = Promise.withResolvers<Route>();
    await page.route('**/api/v1/me/organizations', route => route.fulfill({ json: [membership] }));
    await page.route(`**/api/v1/organizations/${existing.id}`, route => route.fulfill({ json: membership }));
    await page.route(`**/api/v1/organizations/${existing.id}/registries`, route => route.fulfill({ json: [] }));
    await page.route('**/api/v1/me/invitations', route => route.fulfill({ json: [invitation, second] }));
    await page.route(`**/api/v1/me/invitations/${invitation.id}/accept`, route => pending.resolve(route));
    await page.route(`**/api/v1/me/invitations/${second.id}/accept`, route => pendingSecond.resolve(route));
    await page.goto(server.url.href);
    await page.getByRole('button', { name: 'Account', exact: true }).click();
    await page.locator('#editor-account').getByRole('link', { name: 'Organizations' }).click();
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Accept' }).first().click();
    const accept = await pending.promise;
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Accept' }).last().click();
    const acceptSecond = await pendingSecond.promise;

    // Act
    await page.locator('x-editor-sidebar').getByRole('link', { name: 'Existing' }).click();
    const delayed = Promise.withResolvers<Route>();
    await page.route('**/api/v1/me/organizations', route => delayed.resolve(route), { times: 1 });
    await accept.fulfill({ status: 204 });
    const stale = await delayed.promise;
    const latest = Promise.withResolvers<Route>();
    await page.route('**/api/v1/me/organizations', route => latest.resolve(route), { times: 1 });
    await acceptSecond.fulfill({ status: 204 });
    const current = await latest.promise;
    await page.getByRole('link', { name: 'Private registries' }).click();
    const credential = page.locator('input[name="credential"]');
    await credential.fill('unsaved');
    await current.fulfill({ json: [membership, invitation, second] });
    const option = page.getByLabel('Switch organization').locator(`option[value="${second.organization.id}"]`);
    await option.waitFor({ state: 'attached', timeout: 5000 });
    const finished = page.waitForEvent('requestfinished', request => request === stale.request());
    await stale.fulfill({ json: [membership, invitation] });
    await finished;

    // Assert
    await page.getByLabel('Switch organization').locator(`option[value="${organization.id}"]`).waitFor({ state: 'attached' });
    expect(await credential.inputValue()).toBe('unsaved');
    await page.getByLabel('Switch organization').selectOption(second.organization.id, { timeout: 3000 });
    expect(new URL(page.url()).searchParams.get('organization')).toBe(second.organization.id);
});

test('capacity polling and usage retries reuse the loaded account', async () => {
    // Arrange
    const organization = { id: crypto.randomUUID(), name: 'Acme', status: 'running' };
    const base = `**/api/v1/organizations/${organization.id}`;
    let polls = 0;
    await page.clock.install();
    await page.route(base, route => route.fulfill({ json: { organization, role: 'owner' } }));
    await page.route(`${base}/usage`, route => route.fulfill({ json: {
        status: ++polls === 1 ? 'creating' : 'running',
        database_state: 'available', solutions: 0, max_solutions: 2,
        stripe_enabled: true, has_payment_method: true,
        compute_cpu_millicores: 500, database_cpu_millicores: 250,
        compute_ram_bytes: 536870912, database_ram_bytes: 268435456,
        database_storage_bytes: 1073741824, storage_bytes: 2147483648
    } }));
    await page.route(`${base}/database`, route => route.fulfill({ json: { space_used: 0, quota_bytes: 1073741824 } }));
    await page.route(`${base}/storage`, route => route.fulfill({ json: { space_used: 0, quota_bytes: 2147483648 } }));
    await page.goto(new URL(`/orgs/${organization.id}/settings#usage`, server.url).href);
    await page.getByText('Applying capacity changes…').waitFor();
    await page.getByText('0.000 / 2 GiB used').waitFor();
    await page.route(`${base}/storage`, route => route.fulfill({ status: 503 }), { times: 1 });
    const requests = trackAccountRequests();

    // Act
    await page.clock.fastForward(5000);
    await page.getByText('Edit capacity', { exact: true }).first().click();
    const allocation = page.locator('details[open] input').first();
    await allocation.fill('4');
    await page.getByRole('button', { name: 'Usage unavailable. Retry' }).click();

    // Assert
    await page.getByText('0.000 / 2 GiB used').waitFor();
    expect(polls).toBe(2);
    expect(await allocation.inputValue()).toBe('4');
    expect(requests).toEqual([]);
});

test('mobile project links follow the selected organization', async () => {
    // Arrange
    const organization = { id: crypto.randomUUID(), name: 'Acme', status: 'running' };
    await page.setViewportSize({ width: 390, height: 720 });
    await page.route('**/api/v1/me/organizations', route => route.fulfill({ json: [{ organization, role: 'owner' }] }));
    await page.goto(server.url.href);
    await page.getByRole('button', { name: 'Projects', exact: true }).click();

    // Act
    await page.getByLabel('Switch organization').selectOption(organization.id);
    await page.getByRole('link', { name: 'Open project' }).click();

    // Assert
    expect(page.url()).toBe(`${server.url.origin}/?organization=${organization.id}#connect`);
});

test('switching organizations from the workbench keeps the original project scoped to its organization', async () => {
    // Arrange
    const organization = { id: '00000000-0000-4000-8000-000000000002', name: 'Acme', status: 'running' };
    await page.route('**/api/v1/me/organizations', route => route.fulfill({ json: [{ organization, role: 'owner' }] }));
    await page.goto(server.url.href);
    const selector = page.getByLabel('Switch organization');
    await selector.locator('option').filter({ hasText: 'Acme' }).waitFor({ state: 'attached' });
    expect((await selector.locator('option:checked').textContent())?.trim()).toBe('Your account');
    await selector.selectOption(organization.id);
    const project = await connect(port);

    // Act
    await project.getByRole('button', { name: 'Switch Project' }).click();
    await selector.selectOption('');

    // Assert
    await page.getByText('No open projects', { exact: true }).waitFor();
    expect(await selector.inputValue()).toBe('');
    await selector.selectOption(organization.id);
    await page.getByRole('button', { name: new RegExp(`${port}.*Connected`) }).click();
    await project.getByRole('tab', { name: /^Explorer/ }).waitFor();
});

test('lost membership keeps the project hidden until explicitly closed', async () => {
    const organization = { id: crypto.randomUUID(), name: 'Acme', status: 'running' };
    await page.route('**/api/v1/me/organizations', route => route.fulfill({ json: [{ organization, role: 'owner' }] }), { times: 1 });
    await page.goto(new URL(`/?organization=${organization.id}`, server.url).href);
    await page.getByLabel('Switch organization').locator('option:checked').filter({ hasText: 'Acme' }).waitFor({ state: 'attached' });
    await connect(port);
    await page.evaluate(() => document.querySelector('.editor-shell')!.dispatchEvent(new Event('unauthorized', { bubbles: true })));
    const close = page.getByRole('button', { name: /Close unavailable project/ });
    await close.waitFor();
    const frame = page.locator('iframe[data-workspace]');
    expect(await frame.isVisible()).toBe(false);
    page.once('dialog', dialog => dialog.dismiss());
    await close.click();
    expect(await frame.count()).toBe(1);
    await page.route('**/api/v1/me/organizations', route => route.fulfill({ json: [{ organization, role: 'owner' }] }), { times: 1 });
    await page.evaluate(() => document.querySelector('.editor-shell')!.dispatchEvent(new Event('unauthorized', { bubbles: true })));
    await close.waitFor({ state: 'detached' });
    await frame.waitFor();
    await page.evaluate(() => document.querySelector('.editor-shell')!.dispatchEvent(new Event('unauthorized', { bubbles: true })));
    await close.waitFor();
    page.once('dialog', dialog => dialog.accept());
    await close.click();
    await frame.waitFor({ state: 'detached' });
});

test('sign out can discard preferences after a failed sync', async () => {
    // Arrange
    await page.route('**/api/v1/me', route => route.request().method() === 'PATCH'
        ? route.fulfill({ status: 503 }) : route.fallback());
    await page.route('**/api/v1/auth/logout', route => route.fulfill({ status: 204 }));
    await page.goto(server.url.href);
    const account = page.getByRole('button', { name: 'Account', exact: true });
    await account.click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const settings = page.frameLocator('iframe[title="Settings"]');
    const size = settings.locator('[data-key="editor.fontSize"] input').first();
    await size.fill('23');
    await size.press('Tab');
    await page.keyboard.press('Escape');

    // Act
    await account.click();
    const prompt = page.waitForEvent('dialog');
    const logout = page.waitForRequest('**/api/v1/auth/logout');
    const click = page.getByRole('button', { name: 'Sign out' }).click();
    const dialog = await prompt;
    await dialog.accept();
    await click;

    // Assert
    expect(dialog.message()).toContain('Discard unsynced preferences');
    expect((await logout).method()).toBe('POST');
});

test('signing out removes connected projects before showing the sample editor', async () => {
    // Arrange
    await page.route('**/api/v1/me', route => route.fulfill({ json: {
        id: '00000000-0000-4000-8000-000000000001',
        name: 'Editor User', email: 'editor@example.com', avatar: '', theme: 'light', administrator: false
    } }));
    await page.goto(server.url.href);
    const first = await connect(port);
    expect(await page.locator('html').getAttribute('data-theme')).toBe('light');
    expect(await page.evaluate(() => localStorage.getItem('longlink:appearance'))).toContain('light');
    await first.locator('img.accounts-avatar').waitFor();
    await first.getByRole('button', { name: 'Switch Project' }).click();
    const second = await connect(other);
    await page.route('**/api/v1/auth/logout', (route) => route.fulfill({ status: 204 }));
    await page.route('**/api/v1/me', (route) => route.fulfill({ status: 401 }));

    // Act
    await second.locator('.action-label.has-avatar').click();
    await page.getByRole('button', { name: 'Sign out' }).click();

    // Assert
    const sample = page.frameLocator('iframe[title="Sample project"]');
    await sample.getByRole('tab', { name: 'index.html' }).waitFor();
    expect(await page.locator('html').getAttribute('data-theme')).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem('longlink:appearance'))).toBeNull();
    expect(await page.locator('iframe[data-workspace]').count()).toBe(1);
    await sample.locator('.activitybar .codicon-info').waitFor();
    await sample.getByRole('treeitem', { name: 'favicon.svg' }).waitFor();
    await sample.getByRole('tab', { name: 'index.html' }).click();
    await page.keyboard.press('Control+r');
    const recent = sample.locator('.quick-input-widget:visible');
    await recent.waitFor();
    expect(await recent.innerText()).not.toMatch(/project-\d+\.example|\bproject\b/i);
});

test('pending logout blocks editor input and a failure restores it', async () => {
    // Arrange
    const pending = Promise.withResolvers<Route>();
    await page.route('**/api/v1/auth/logout', route => pending.resolve(route));
    await page.goto(server.url.href);
    const project = await connect(port);
    await project.getByRole('treeitem', { name: 'example.txt' }).dblclick();
    const line = project.locator('.view-lines .view-line').filter({ hasText: 'browser fixture' }).first();
    await line.click();
    await project.locator('.action-label.has-avatar').click();

    // Act
    await page.getByRole('button', { name: 'Sign out' }).click();
    const logout = await pending.promise;
    const frame = page.locator('iframe[data-workspace]');
    expect(await frame.evaluate(el => document.elementFromPoint(el.getBoundingClientRect().right - 10, 100) === el)).toBe(false);
    await logout.fulfill({ status: 503 });

    // Assert
    await line.click();
    await page.keyboard.press('End');
    await page.keyboard.insertText('stillEditing');
    await project.locator('.view-lines').filter({ hasText: 'stillEditing' }).first().waitFor();
});

test('canceling sign out keeps unsaved work open', async () => {
    // Arrange
    await page.goto(server.url.href);
    const project = await connect(port);
    await project.getByRole('treeitem', { name: 'example.txt' }).dblclick();
    await project.locator('.view-lines .view-line').filter({ hasText: 'browser fixture' }).first().click();
    await page.keyboard.type('keep this');
    await project.locator('.view-lines').filter({ hasText: /keep\s+this/ }).first().waitFor();
    const prompt = page.waitForEvent('dialog');
    await project.locator('.action-label.has-avatar').click();

    // Act
    const signOut = page.getByRole('button', { name: 'Sign out' }).click();
    const dialog = await prompt;
    await dialog.dismiss();
    await signOut;

    // Assert
    expect(dialog.message()).toContain('Unsaved changes');
    await project.locator('.view-lines').filter({ hasText: /keep\s+this/ }).first().waitFor();
    expect(await page.locator('iframe[title="Sample project"]').count()).toBe(0);
});

test('an iframe reload supersedes a pending startup and its dirty callback', async () => {
    // Arrange
    await page.route('**/editor/workspace.html', route => route.fulfill({
        contentType: 'text/html',
        body: `<script>
            window.startWorkspace = () => new Promise(resolve => {
                parent.finishPreviousStartup = () => resolve({ hasDirty: () => true });
            });
        </script>`
    }), { times: 1 });
    await page.goto(server.url.href);
    const opening = connect(port);
    await page.waitForFunction(() => 'finishPreviousStartup' in window);

    // Act
    await page.frameLocator('iframe[data-workspace]').locator('body').evaluate(() => location.reload());
    const project = await opening;
    await page.evaluate(() => Reflect.get(window, 'finishPreviousStartup')());
    await project.locator('.action-label.has-avatar').click();
    await page.route('**/api/v1/auth/logout', route => route.fulfill({ status: 204 }));
    await page.route('**/api/v1/me', route => route.fulfill({ status: 401 }));
    await page.getByRole('button', { name: 'Sign out' }).click();

    // Assert
    await page.frameLocator('iframe[title="Sample project"]').getByRole('tab', { name: 'index.html' }).waitFor();
});

test('a failed workspace load can be retried from saved workstations', async () => {
    // Arrange
    await page.goto(server.url.href);
    await page.route('**/editor/workspace.html', route => route.fulfill({ contentType: 'text/html', body: '' }), { times: 1 });
    await page.getByRole('link', { name: 'Open project' }).click();
    await page.getByRole('button', { name: 'View projects on Test workstation' }).click();

    // Act
    await projectButton(port).click();
    await page.getByRole('alert').filter({ hasText: 'Could not load the workspace' }).waitFor();
    await page.getByRole('link', { name: 'Open project' }).click();
    await page.getByRole('button', { name: 'View projects on Test workstation' }).click();
    await projectButton(port).click();

    // Assert
    await page.frameLocator('iframe[data-workspace]').getByRole('tab', { name: /^Explorer/ }).waitFor();
    expect(await page.locator('iframe[data-workspace]').count()).toBe(1);
});

test('canceling discovery discards the pending workstation connection', async () => {
    // Arrange
    await page.goto(server.url.href);
    const address = `http://127.0.0.1:${port}`;
    const discovery = `${address}/v1/workspace`;
    const pending = page.waitForRequest(discovery);
    await page.route(discovery, () => {});
    await page.getByRole('link', { name: 'Open project' }).click();
    await page.getByRole('button', { name: 'View projects on Test workstation' }).click();

    // Act
    await projectButton(port).click();
    const request = await pending;
    const aborted = page.waitForEvent('requestfailed', (failed) => failed === request);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await aborted;
    await page.getByRole('link', { name: 'Open project' }).click();
    await page.getByRole('button', { name: 'View projects on Test workstation' }).click();

    // Assert
    await projectButton(port).waitFor();
    expect(await page.locator('iframe[data-workspace]').count()).toBe(0);
});

test('the landing page retries a failed workspace without redirecting', async () => {
    // Arrange
    await page.route('**/api/v1/me', route => route.fulfill({ status: 401 }));
    await page.route('**/sample/index.html', route => route.fulfill({ status: 503 }), { times: 1 });
    await page.goto(server.url.href);
    await page.getByRole('alert').filter({ hasText: 'Could not load the sample workspace' }).waitFor();

    // Act
    await page.getByRole('button', { name: 'Retry' }).click();

    // Assert
    const sample = page.frameLocator('iframe[title="Sample project"]');
    await sample.getByRole('tab', { name: 'index.html' }).waitFor();
    expect(page.url()).toBe(server.url.href);
    expect(await page.locator('iframe[data-workspace]').count()).toBe(1);
});

async function openSettingsAsGuest() {
    const guest = (route: Route) => route.fulfill({ status: 401 });
    await page.route('**/api/v1/me', guest);
    await page.route('**/api/v1/auth/oauth', route => route.fulfill({ json: { github: true, google: false } }));
    await page.goto(new URL('/user/settings', server.url).href);
    await page.getByRole('dialog', { name: 'Sign in' }).getByLabel('Email').waitFor();
    await page.unroute('**/api/v1/me', guest);
}

test('returning focus after sign-in loads the account and organizations once', async () => {
    // Arrange
    await openSettingsAsGuest();
    const requests = trackAccountRequests();

    // Act
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));

    // Assert
    await page.getByRole('dialog', { name: 'Settings' }).waitFor();
    expect(requests).toEqual(['/api/v1/me', '/api/v1/me/organizations']);
});

test('sign-in after leaving settings refreshes the editor alias without reopening settings', async () => {
    // Arrange
    await openSettingsAsGuest();
    await page.evaluate(() => {
        history.pushState(null, '', '/');
        window.dispatchEvent(new PopStateEvent('popstate'));
        history.pushState(null, '', '/editor/?tab=projects#files');
    });
    const requests = trackAccountRequests();

    // Act
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));

    // Assert
    await page.getByRole('link', { name: 'Open project' }).waitFor();
    expect(page.url()).toBe(new URL('/?tab=projects#files', server.url).href);
    expect(requests).toEqual(['/api/v1/me', '/api/v1/me/organizations']);
    expect(await page.getByRole('dialog').count()).toBe(0);
});

test('legacy organization settings replace the current entry and retain the query', async () => {
    // Arrange
    await page.route('**/api/v1/me/invitations', route => route.fulfill({ json: [] }));
    await page.goto(server.url.href);
    await page.getByRole('link', { name: 'Open project' }).waitFor();

    // Act
    await page.evaluate(() => {
        history.pushState(null, '', '/user/settings/?tab=teams#organizations');
        window.dispatchEvent(new PopStateEvent('popstate'));
    });

    // Assert
    await page.getByRole('button', { name: 'Create organization' }).waitFor();
    expect(page.url()).toBe(new URL('/user/organizations?tab=teams', server.url).href);
    await page.goBack();
    expect(page.url()).toBe(server.url.href);
});

test('word suggestions include unsaved plain text from the active IDE session', async () => {
    // Arrange
    await page.goto(server.url.href);
    const project = await connect(port);
    await project.getByRole('treeitem', { name: 'example.txt' }).dblclick();
    await project.locator('.view-line').filter({ hasText: 'browser fixture' }).first().click();
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText(' distinctiveWord dist');

    // Act
    await page.keyboard.press('Control+Space');

    // Assert
    await project.locator('.suggest-widget .monaco-list-row').filter({ hasText: 'distinctiveWord' }).first().waitFor();
    expect(await Bun.file(`${fixture}/example.txt`).text()).not.toContain('distinctiveWord');
});

async function dirtySession() {
    await page.goto(server.url.href);
    const project = await connect(port);
    await project.getByRole('treeitem', { name: 'example.txt' }).dblclick();
    await project.locator('.view-line').filter({ hasText: 'browser fixture' }).first().click();
    await page.keyboard.insertText('privateDraft');
    const draft = project.locator('.view-lines').filter({ hasText: 'privateDraft' }).first();
    await draft.waitFor();
    await page.route('**/api/v1/auth/oauth', route => route.fulfill({ json: { github: true, google: false } }));
    return draft;
}

test('canceling history navigation to login preserves the active draft', async () => {
    // Arrange
    const draft = await dirtySession();
    const url = page.url();
    await page.evaluate(() => {
        const current = location.href;
        history.replaceState(null, '', '/login');
        history.pushState(null, '', current);
    });

    // Act
    const prompt = page.waitForEvent('dialog');
    const back = page.goBack();
    await (await prompt).dismiss();
    await back;

    // Assert
    await page.waitForURL(url);
    expect(await draft.isVisible()).toBe(true);
    await page.route('**/api/v1/me', route => route.fulfill({ status: 401 }));
    const confirm = page.waitForEvent('dialog');
    const retry = page.goBack();
    await (await confirm).accept();
    await retry;
    await page.getByLabel('Password', { exact: true }).waitFor();
    expect(new URL(page.url()).pathname).toBe('/login');
});

test('profile expiry in detached settings locks dirty editors', async () => {
    // Arrange
    const draft = await dirtySession();
    await page.frameLocator('iframe[data-workspace]').locator('.action-label.has-avatar').click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.route('**/api/v1/me', route => route.fulfill({ status: 401 }));

    // Act
    const project = page.frameLocator('iframe[data-workspace]');
    await project.getByRole('button', { name: 'Account', exact: true }).click();
    const name = project.getByLabel('Username');
    await name.fill('Changed name');
    await name.press('Tab');

    // Assert
    await page.getByRole('dialog', { name: 'Sign in' }).waitFor();
    expect(await draft.isVisible()).toBe(false);
});

test('account retry stays clickable above a ready sample workspace', async () => {
    // Arrange
    await page.route('**/api/v1/me', route => route.fulfill({ status: 503 }), { times: 1 });
    await page.goto(server.url.href);
    const sample = page.locator('iframe[title="Sample project"]');
    await sample.waitFor();

    // Act
    await page.getByRole('button', { name: 'Unable to load account or organizations. Retry' }).click();

    // Assert
    await sample.waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Projects', exact: true }).waitFor();
});

test('expired sign-in keeps drafts hidden until the original account returns', async () => {
    // Arrange
    await page.clock.install();
    const draft = await dirtySession();
    await page.evaluate(() => { location.hash = '#connect'; });
    const machines = page.getByRole('dialog', { name: 'Workstations' });
    await machines.waitFor();
    const url = page.url();
    const requests = trackAccountRequests();
    const slow = Promise.withResolvers<Route>();
    await page.route('**/api/v1/workstations', route => route.fulfill({ status: 401 }), { times: 3 });
    await page.route('**/api/v1/me', route => route.fulfill({ status: 401 }), { times: 1 });
    await page.route('**/api/v1/me', route => slow.resolve(route), { times: 1 });

    // Act
    await page.clock.fastForward(11000);
    const pending = await slow.promise;
    const nextPoll = await page.locator('#root').evaluateHandle(root => ({
        received: new Promise<void>(resolve => root.addEventListener('unauthorized', () => resolve(), { once: true }))
    }));
    await page.clock.fastForward(11000);
    await nextPoll.evaluate(poll => poll.received);
    await nextPoll.dispose();
    await pending.fulfill({ status: 503 });
    await page.getByText('Unable to load account or organizations. Retry').waitFor();
    expect(requests).toEqual(['/api/v1/me']);
    await page.clock.fastForward(11000);
    await page.getByRole('dialog', { name: 'Sign in' }).getByLabel('Email').waitFor();
    let polls = 0;
    page.on('request', request => {
        if (request.url().endsWith('/api/v1/workstations')) polls++;
    });
    await page.route('**/api/v1/me', route => route.fulfill({ json: {
        id: '00000000-0000-4000-8000-000000000002',
        name: 'New User', email: 'new@example.com', avatar: '', theme: 'system', administrator: false
    } }), { times: 1 });

    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.getByText('This is a different account.', { exact: false }).waitFor();
    await page.clock.fastForward(21000);
    await page.locator('#root').dispatchEvent('unauthorized');
    page.once('dialog', dialog => dialog.dismiss());
    await page.keyboard.press('Escape');

    // Assert
    expect(polls).toBe(0);
    expect(await page.locator('x-editor-sidebar, dialog[aria-label="Workstations"]').count()).toBe(0);
    expect(await page.locator('iframe[data-workspace]').isVisible()).toBe(false);
    expect(await page.getByRole('dialog', { name: 'Sign in' }).count()).toBe(1);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await machines.getByRole('button', { name: 'View projects on Test workstation' }).waitFor();
    expect(polls).toBe(1);
    expect(page.url()).toBe(url);
    await page.keyboard.press('Escape');
    await draft.waitFor();
    expect(await page.getByRole('dialog').count()).toBe(0);
});

test('a stalled organization refresh does not suppress renewed session expiry', async () => {
    // Arrange
    const draft = await dirtySession();
    const pending = Promise.withResolvers<Route>();
    await page.route('**/api/v1/me/organizations', route => pending.resolve(route), { times: 1 });
    const root = page.locator('#root');
    await root.dispatchEvent('unauthorized');
    const organizations = await pending.promise;

    // Act
    await page.route('**/api/v1/me', route => route.fulfill({ status: 401 }));
    await root.dispatchEvent('unauthorized');

    // Assert
    await page.getByRole('dialog', { name: 'Sign in' }).waitFor();
    await organizations.abort();
    expect(await draft.isVisible()).toBe(false);
});

test('a failed form can retry a stalled account check while editors are dirty', async () => {
    // Arrange
    const draft = await dirtySession();
    await page.route('**/api/v1/me/invitations', route => route.fulfill({ json: [] }));
    await page.frameLocator('iframe[data-workspace]').locator('.action-label.has-avatar').click();
    await page.locator('#editor-account').getByRole('link', { name: 'Organizations', exact: true }).click();
    await page.getByRole('button', { name: 'Create organization' }).click();
    const pending = Promise.withResolvers<Route>();
    await page.route('**/api/v1/me', route => route.fulfill({ status: 401 }));
    await page.route('**/api/v1/me', route => pending.resolve(route), { times: 1 });
    await page.route('**/api/v1/organizations', route => route.fulfill({ status: 401 }));
    const form = page.getByRole('dialog', { name: 'Create organization' });
    await form.getByLabel('Name').fill('Example');
    await page.locator('#root').dispatchEvent('unauthorized');
    const stalled = await pending.promise;

    // Act
    await form.getByRole('button', { name: 'Create', exact: true }).click();

    // Assert
    await page.getByRole('dialog', { name: 'Sign in' }).waitFor();
    await stalled.abort();
    expect(await draft.isVisible()).toBe(false);
});

test('closing expired sign-in closes editors only after confirmation', async () => {
    // Arrange
    await dirtySession();
    await page.route('**/api/v1/me', route => route.fulfill({ status: 401 }));
    await page.locator('#root').dispatchEvent('unauthorized');
    await page.getByRole('dialog', { name: 'Sign in' }).getByLabel('Email').waitFor();
    page.once('dialog', dialog => dialog.accept());

    // Act
    await page.getByRole('dialog', { name: 'Sign in' }).getByRole('button', { name: 'Close' }).click();

    // Assert
    await page.locator('iframe[title="Sample project"]').waitFor();
    expect(await page.locator('iframe[data-workspace]').count()).toBe(1);
});

test('only the latest overlapping focus can complete sign-in', async () => {
    // Arrange
    await openSettingsAsGuest();
    const first = Promise.withResolvers<Route>();
    const second = Promise.withResolvers<Route>();
    const probes = [first, second];
    await page.route('**/api/v1/me', route => probes.shift()!.resolve(route));
    const requests = trackAccountRequests();

    // Act
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    const older = await first.promise;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    const latest = await second.promise;
    await older.fallback();
    await (await older.request().response())!.finished();
    await latest.fulfill({ json: {
        id: '00000000-0000-4000-8000-000000000002',
        name: 'New User', email: 'new@example.com', avatar: '', theme: 'system', administrator: false
    } });

    // Assert
    const settings = page.frameLocator('iframe[title="Settings"]');
    await settings.getByRole('button', { name: 'Account', exact: true }).click();
    expect(await settings.getByLabel('Username').inputValue()).toBe('New User');
    expect(requests).toEqual(['/api/v1/me', '/api/v1/me', '/api/v1/me/organizations']);
});

test('dismissing sign-in from settings returns to the guest editor', async () => {
    await page.route('**/api/v1/me', route => route.fulfill({ status: 401 }));
    await page.route('**/api/v1/auth/oauth', route => route.fulfill({ json: { github: false, google: false } }));
    await page.goto(new URL('/user/settings', server.url).href);
    await page.getByRole('dialog', { name: 'Sign in' }).waitFor();
    await page.keyboard.press('Escape');
    await page.frameLocator('iframe[title="Sample project"]').getByRole('tab', { name: 'index.html' }).waitFor();
    expect(new URL(page.url()).pathname).toBe('/');
});

test('the landing page opens the sign-in dialog', async () => {
    // Arrange
    await page.route('**/api/v1/me', route => route.fulfill({ status: 401 }));
    await page.route('**/api/v1/auth/oauth', route => route.fulfill({ json: { github: false, google: false } }));
    await page.goto(server.url.href);
    const sample = page.frameLocator('iframe[title="Sample project"]');

    // Act
    const landing = sample.frameLocator('iframe[title="HTML preview"]');
    await landing.getByRole('link', { name: 'Sign in to LongLink' }).click();

    // Assert
    await page.getByRole('dialog', { name: 'Sign in' }).getByLabel('Email').waitFor();
});

test('the landing page previews unsaved HTML without running scripts', async () => {
    // Arrange
    await page.route('**/api/v1/me', route => route.fulfill({ status: 401 }));
    await page.goto(server.url.href);
    const sample = page.frameLocator('iframe[title="Sample project"]');
    const landing = sample.frameLocator('iframe[title="HTML preview"]');
    await landing.getByRole('heading', { level: 1 }).waitFor();
    const toggle = sample.getByRole('button', { name: 'Toggle Preview' });

    // Act
    await toggle.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText('<h1>Draft</h1><script>document.querySelector("h1").remove()</script>');
    await toggle.click();

    // Assert
    await landing.getByRole('heading', { name: 'Draft' }).waitFor();
    page.once('dialog', dialog => dialog.accept());
    await page.evaluate(() => {
        history.pushState(null, '', '/user/organizations');
        window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await page.getByRole('dialog', { name: 'Sign in' }).waitFor();
    await page.keyboard.press('Escape');
    await page.goBack();
    await landing.getByRole('heading', { name: 'Draft' }).waitFor();
});

test('the landing page links to an editable README', async () => {
    // Arrange
    await page.route('**/api/v1/me', route => route.fulfill({ status: 401 }));
    await page.goto(server.url.href);
    const sample = page.frameLocator('iframe[title="Sample project"]');
    const landing = sample.frameLocator('iframe[title="HTML preview"]');
    await landing.getByRole('link', { name: 'README.md' }).click();
    const toggle = sample.getByRole('button', { name: 'Toggle Preview' });
    await sample.getByRole('heading', { level: 1 }).waitFor();
    const logo = sample.locator('.sample-preview img');
    await logo.evaluate(async (image: HTMLImageElement) => image.decode());
    expect(await logo.getAttribute('data-src')).toBe('vswork://samples/longlink/favicon.svg');

    // Act
    await toggle.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText('# Draft\n\n1. First\n2. Second');
    await toggle.click();

    // Assert
    await sample.getByRole('heading', { name: 'Draft' }).waitFor();
    expect(await sample.locator('.sample-preview img').count()).toBe(0);
    expect(await sample.locator('.sample-preview li').first().evaluate(item => getComputedStyle(item).listStyleType)).toBe('decimal');
    expect(await sample.getByRole('textbox', { name: 'README.md' }).isVisible()).toBe(false);
});

test('a guest can sign in and connect an IDE to edit a project', async () => {
    // Arrange
    let authenticated = false;
    await page.route('**/api/v1/me', route => authenticated ? route.fallback() : route.fulfill({ status: 401 }));
    await page.route('**/api/v1/auth/oauth', route => route.fulfill({ json: { github: false, google: false } }));
    await page.route('**/api/v1/auth/password/login', route => {
        authenticated = true;
        return route.fulfill({ status: 204 });
    });
    await page.goto(server.url.href);

    // Act
    await page.frameLocator('iframe[title="Sample project"]').getByRole('button', { name: 'Sign in to connect an IDE' }).click();
    const dialog = page.getByRole('dialog', { name: 'Sign in' });
    await dialog.getByLabel('Email').fill('editor@example.com');
    await dialog.getByLabel('Password').fill('test');
    await dialog.getByRole('button', { name: 'Sign in' }).click();
    const project = await connect(port);

    // Assert
    await project.getByRole('treeitem', { name: 'example.txt' }).waitFor();
    expect(await page.locator('iframe[title="Sample project"]').count()).toBe(0);
});

test('signed-in users can retry a rejected connection without reloading the app', async () => {
    // Arrange
    await page.goto(server.url.href);
    await page.getByRole('link', { name: 'Open project' }).click();
    await page.getByRole('button', { name: 'View projects on Test workstation' }).click();

    // Act
    await page.route('**/api/v1/workstations/*/access', route => route.fulfill({ status: 403 }), { times: 1 });
    await projectButton(port).click();

    // Assert
    await page.getByRole('alert').filter({ hasText: 'Could not open project' }).waitFor();
    if (await page.locator('iframe').count()) throw new Error('Rejected credentials started a workbench.');
    await projectButton(port).click();
    await page
        .frameLocator('iframe[data-workspace]')
        .getByRole('tab', { name: /^Explorer/ })
        .waitFor();
});

test('a failed video preview can reopen the workspace file as text', async () => {
    await page.goto(server.url.href);
    await page.addInitScript(() => {
        if (location.hostname.endsWith('.vscode-cdn.net') && location.pathname.endsWith('/pre/index.html')) {
            history.replaceState(null, '', location.href + '&disableServiceWorker=true');
        }
    });
    for (const file of ['index.html', 'fake.html']) {
        await page.route(`https://*.vscode-cdn.net/**/pre/${file}*`, route =>
            route.fulfill({ path: `${development ? 'src' : `${output}/editor/out`}/workbench/contrib/webview/browser/pre/${file}` })
        );
    }
    await page.route('https://*.vscode-resource.vscode-cdn.net/**', route => route.abort());
    await Bun.write(`${fixture}/broken.webm`, 'unplayable video');
    const project = await connect(port);
    await project.getByRole('treeitem', { name: 'broken.webm' }).dblclick();
    const preview = project.frameLocator('iframe.webview').frameLocator('iframe#active-frame');
    await preview.getByRole('link', { name: 'Open in Text Editor' }).click({ timeout: 10000 });
    await project.locator('.view-lines').filter({ hasText: /unplayable\s+video/ }).first().waitFor();
});

test('browser copy, cut and paste edit the draft without saving', async () => {
    await page.goto(server.url.href);
    const path = `${fixture}/clipboard.txt`;
    await Bun.write(path, 'alpha beta');
    const project = await connect(port);
    await project.getByRole('treeitem', { name: 'clipboard.txt' }).dblclick();
    const line = project.locator('.view-lines .view-line').first();
    await line.click();

    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Control+v');
    await line.filter({ hasText: /alpha\s+betaalpha\s+beta/ }).waitFor();

    await page.keyboard.press('Control+End');
    await page.keyboard.press('Control+Shift+ArrowLeft');
    await page.keyboard.press('Control+x');
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('Control+v');
    await line.filter({ hasText: /betaalpha\s+betaalpha/ }).waitFor();
    expect(await Bun.file(path).text()).toBe('alpha beta');
});

test('opening a notebook reads cell sources from the IDE without changing the file', async () => {
    // Arrange
    await page.goto(server.url.href);
    const path = `${fixture}/cells.ipynb`;
    const notebook = JSON.stringify({
        nbformat: 4, nbformat_minor: 5, metadata: {},
        cells: [
            { id: 'intro', cell_type: 'markdown', metadata: {}, source: ['Notebook heading'] },
            { id: 'example', cell_type: 'code', metadata: {}, execution_count: null, outputs: [], source: ['print(123)'] }
        ]
    }, null, 2);
    await Bun.write(path, notebook);
    const project = await connect(port);

    // Act
    await project.getByRole('treeitem', { name: 'cells.ipynb' }).dblclick();

    // Assert
    const editor = project.locator('.view-lines');
    await editor.filter({ hasText: /Notebook\s+heading/ }).first().waitFor({ timeout: 10000 });
    await editor.filter({ hasText: 'print(123)' }).first().waitFor({ timeout: 10000 });
    expect(await Bun.file(path).text()).toBe(notebook);
});

test('the same account can claim an earlier IDE recovery client after an upgrade', async () => {
    // Arrange
    const backup = page.waitForResponse(response =>
        response.url().includes('/v1/recovery?') && response.request().method() === 'PUT' && response.ok()
    );
    await dirtySession();
    const client = new URL((await backup).url()).searchParams.get('client')!;
    await page.evaluate(({ client, origin }) => {
        const legacy = `vswork.recovery:${origin}/project/00000000-0000-4000-8000-000000000001`;
        for (const storage of [sessionStorage, localStorage]) {
            for (const key of Object.keys(storage)) {
                if (key.startsWith('vswork.recovery:') && storage.getItem(key) === client) storage.removeItem(key);
            }
            storage.setItem(legacy, client);
        }
    }, { client, origin: `https://project-${port}.example` });

    // Act
    await page.reload();
    const prompt = page.waitForEvent('dialog');
    const opening = connect(port);
    const dialog = await prompt;
    await dialog.accept();
    const project = await opening;

    // Assert
    expect(dialog.message()).toContain(`project-${port}.example`);
    await project.locator('.view-lines').filter({ hasText: 'privateDraft' }).first().waitFor();
    expect(await Bun.file(`${fixture}/example.txt`).text()).not.toContain('privateDraft');
});

test('workspace drafts reach IDE recovery without saving the project file', async () => {
    await page.goto(server.url.href);
    const path = `${fixture}/draft.txt`;
    await Bun.write(path, 'original');
    const project = await connect(port);
    await project.getByRole('treeitem', { name: 'draft.txt' }).dblclick();
    await project.locator('.view-lines .view-line').filter({ hasText: 'original' }).first().click();
    const backup = page.waitForResponse(response =>
        response.url().includes('/v1/recovery?') && response.request().method() === 'PUT' && response.ok()
    );
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' unsaved');
    await project.locator('.view-lines').filter({ hasText: /original\s+unsaved/ }).first().waitFor({ timeout: 3000 });
    const response = await backup;
    expect(response.request().postDataBuffer()?.toString()).toContain('original unsaved');
    await page.reload();
    const restored = await connect(port);
    await restored.locator('.view-lines').filter({ hasText: /original\s+unsaved/ }).first().waitFor();
    expect(await Bun.file(path).text()).toBe('original');
    const saved = page.waitForResponse(response =>
        response.url().includes('/v1/file?path=draft.txt') && response.request().method() === 'PUT' && response.ok()
    );
    await restored.locator('.view-lines .view-line').first().click();
    await page.keyboard.press('Control+s');
    await saved;
    expect(await Bun.file(path).text()).toBe('original unsaved');
});

test('reconnecting backs up an offline edit without further typing or saving', async () => {
    // Arrange
    const draft = await dirtySession();
    const project = page.frameLocator('iframe[data-workspace]');
    await project.locator('body').evaluate(() => window.dispatchEvent(new Event('testDisconnect')));
    const reconnect = project.getByRole('button', { name: 'Reconnect', exact: true });
    await reconnect.waitFor();
    await draft.click();
    await page.keyboard.press('Control+End');
    const failed = page.waitForEvent('console', message => message.text().includes('Workspace disconnected'));
    await page.keyboard.insertText('offlineChange');
    await failed;

    // Act
    const backup = page.waitForResponse(response =>
        response.url().includes('/v1/recovery?') && response.request().method() === 'PUT' &&
        response.ok() && !!response.request().postDataBuffer()?.toString().includes('offlineChange')
    );
    await reconnect.click();
    await backup;

    // Assert
    expect(await Bun.file(`${fixture}/example.txt`).text()).not.toContain('offlineChange');
    await page.reload();
    const restored = await connect(port);
    await restored.locator('.view-lines').filter({ hasText: 'offlineChange' }).first().waitFor();
});

test('saving a recovered draft detects an equal-length external edit', async () => {
    // Arrange
    const backup = page.waitForResponse(response =>
        response.url().includes('/v1/recovery?') && response.request().method() === 'PUT' && response.ok()
    );
    await dirtySession();
    await backup;
    await page.reload();
    const path = `${fixture}/example.txt`;
    const original = await Bun.file(path).text();
    const external = original.replace('browser fixture', 'outside changes');
    expect(external).not.toBe(original);
    await Bun.write(path, external);
    try {
        const project = await connect(port);
        const draft = project.locator('.view-lines .view-line').filter({ hasText: 'privateDraft' }).first();
        await draft.click();

        // Act
        await page.keyboard.press('Control+s');

        // Assert
        await project.getByText('Overwrite', { exact: true }).first().waitFor();
        expect(await Bun.file(path).text()).toBe(external);
        expect(await draft.isVisible()).toBe(true);
    } finally {
        await Bun.write(path, original);
    }
});

test('merge actions apply the selected side and undo restores the unsaved conflict', async () => {
    await page.goto(server.url.href);
    await Bun.write(
        `${fixture}/merge.txt`,
        '<<<<<<< HEAD\nlocal\n||||||| base\nancestor\n=======\nremote\n>>>>>>> other\n'
    );
    const project = await connect(port);
    await project.getByRole('treeitem', { name: 'merge.txt' }).dblclick();
    const accept = project.getByText('Accept Both Changes', { exact: true }).first();
    await accept.click();
    const lines = project.locator('.view-lines').first();
    await lines.filter({ hasText: /local\s*remote/ }).waitFor();
    await page.keyboard.press('Control+z');
    await accept.waitFor();
    await lines.filter({ hasText: 'ancestor' }).waitFor();
});

test('JSON and HTML diagnostics, lockfile suggestions and Emmet', async () => {
    await page.goto(server.url.href);
    await Bun.write(`${fixture}/page.html`, 'ul>li*2');
    await Bun.write(`${fixture}/invalid.json`, '{"broken":}');
    await Bun.write(`${fixture}/package.json`, '{"name":"example","dependencies":{"local-lib":""}}');
    await Bun.write(`${fixture}/package-lock.json`, '{"packages":{"node_modules/local-lib":{"version":"1.2.3"}}}');
    const first = await connect(port);
    const example = first.getByRole('treeitem', { name: 'example.txt' });
    await example.waitFor();
    await first.getByRole('treeitem', { name: 'invalid.json' }).dblclick();
    await first.locator('.monaco-editor .squiggly-error').first().waitFor();
    await first.getByRole('treeitem', { name: 'package.json', exact: true }).dblclick();
    const manifest = first.locator('.view-lines').filter({ hasText: 'local-lib' }).first();
    await manifest.click();
    await page.keyboard.press('Control+End');
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Control+Space');
    await first.locator('.suggest-widget .monaco-list-row').filter({ hasText: '^1.2.3' }).first().waitFor();
    await page.keyboard.press('Escape');
    await page.keyboard.press('F1');
    await first.locator('.quick-input-widget input:visible').fill('>JSON: Sort Document');
    await page.keyboard.press('Enter');
    await first
        .locator('.view-lines')
        .filter({ hasText: /"dependencies".*"name"/s })
        .first()
        .waitFor();
    await page.keyboard.press('Control+z');
    await first
        .locator('.view-lines')
        .filter({ hasText: /"name".*"dependencies"/s })
        .first()
        .waitFor();
    await first.getByRole('treeitem', { name: 'page.html' }).dblclick();
    const lines = first.locator('.view-lines').filter({ hasText: 'ul>li*2' }).first();
    await lines.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('F1');
    await first.locator('.quick-input-widget input:visible').fill('>Emmet: Expand Abbreviation');
    await page.keyboard.press('Enter');
    await first
        .locator('.view-lines')
        .filter({ hasText: /<ul>\s*<li><\/li>\s*<li><\/li>\s*<\/ul>/ })
        .first()
        .waitFor();
    await page.keyboard.press('Control+z');
    await lines.waitFor();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('<di');
    await page.keyboard.press('Control+Space');
    await first
        .locator('.suggest-widget .monaco-list-row')
        .filter({ hasText: /^div\b/ })
        .first()
        .waitFor();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    await lines.waitFor();
});

test('launcher, Git commit, project switching and reconnect preserve a draft', async () => {
    await page.goto(server.url.href);
    const launcher = page.locator('.editor-content');
    await page.getByRole('link', { name: 'Open project' }).waitFor();
    expect(await launcher.innerText()).toBe('');
    if (await launcher.locator('iframe').count()) throw new Error('Editor started before opening a workspace.');
    const background = () => launcher.evaluate((el) => getComputedStyle(el).backgroundColor);
    const dark = await background();
    await page.emulateMedia({ colorScheme: 'light' });
    if ((await background()) === dark) throw new Error('Projects did not follow the browser theme.');
    if (await launcher.getByRole('button', { name: 'Open Folder' }).count())
        throw new Error('Local project available.');
    await page.getByRole('link', { name: 'Open project' }).click();
    await launcher.getByRole('button', { name: 'Cancel' }).click();
    await launcher.getByRole('dialog').waitFor({ state: 'detached' });
    const folders = ['src', 'lib'];
    for (const folder of folders) await Bun.write(`${fixture}/${folder}/initial.txt`, 'before');
    const first = await connect(port);
    const example = first.getByRole('treeitem', { name: 'example.txt' });
    await example.waitFor();
    for (const folder of folders) await first.getByRole('treeitem', { name: folder, exact: true }).click();
    await first.getByRole('treeitem', { name: 'initial.txt' }).nth(1).waitFor();
    if (
        await first
            .locator('.part.sidebar .pane-header')
            .filter({ hasText: /^(Outline|Timeline)$/i })
            .count()
    ) {
        throw new Error('Explorer still contains Outline or Timeline.');
    }
    if (await first.getByRole('tab', { name: /^Welcome\b/ }).count()) {
        throw new Error('Welcome opened when connecting to a project.');
    }
    await example.dblclick();
    if (await first.locator('.part.titlebar').isVisible()) throw new Error('Editor still has a title bar.');
    await first.locator('.monaco-workbench.vs').waitFor();
    await page.emulateMedia({ colorScheme: 'dark' });
    await first.locator('.monaco-workbench.vs-dark').waitFor();
    await first
        .locator('.view-lines')
        .filter({ hasText: /browser\s+fixture/ })
        .first()
        .waitFor();
    await first.locator('.view-lines .view-line').first().click();
    await page.keyboard.press('Control+p');
    await page.keyboard.type('xmptxt');
    await first.locator('.quick-input-list .monaco-list-row').filter({ hasText: 'example.txt' }).first().waitFor();
    await page.keyboard.press('Escape');
    await first.locator('.view-lines .view-line').first().click();
    await page.keyboard.press('Home');
    await page.keyboard.type('draft ');
    const draft = first.locator('.view-lines').filter({ hasText: /draft\s+browser/ });
    await draft.first().waitFor();
    await first.locator('.part.statusbar').getByRole('button', { name: 'Switch Project' }).click();
    const firstEditor = page.getByRole('button', { name: new RegExp(`${port}.*Connected`) });
    await firstEditor.waitFor();
    await page.getByRole('button', { name: 'Account', exact: true }).click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const settings = page.frameLocator('iframe[title="Settings"]');
    await settings.getByRole('button', { name: 'Account', exact: true }).click();
    await settings.getByLabel('Username').press('Escape');
    await page.locator('iframe[title="Settings"]').waitFor({state:'detached'});
    await firstEditor.waitFor();
    const second = await connect(other);
    await second.getByRole('treeitem', { name: 'example.txt' }).dblclick();
    await second
        .locator('.view-lines')
        .filter({ hasText: /second\s+fixture/ })
        .first()
        .waitFor();
    await second.getByRole('tab', { name: /^Source Control/ }).click();
    const comparison = page.waitForResponse((response) => response.url().endsWith('/v1/diff') && response.ok());
    await second.getByRole('treeitem', { name: /^example\.txt,/ }).click();
    const diff = second.locator('.monaco-diff-editor');
    await diff.locator('.editor.original .view-lines').filter({ hasText: 'original' }).waitFor();
    await diff
        .locator('.editor.modified .view-lines')
        .filter({ hasText: /second\s+fixture/ })
        .waitFor();
    await comparison;
    await diff.locator('.editor.modified .char-insert').first().waitFor();
    await second.getByRole('button', { name: 'Stage Changes', exact: true }).click();
    await second.getByRole('treeitem', { name: 'Staged Changes', exact: true }).waitFor();
    await second.locator('.part.sidebar .view-line').first().click();
    await page.keyboard.type('Browser commit');
    await second.getByRole('button', { name: 'Commit Staged Changes' }).click();
    await second.getByRole('treeitem', { name: /^example\.txt,/ }).waitFor({ state: 'hidden' });
    await second.getByRole('button', { name: 'Switch Project' }).click();
    await firstEditor.click();
    await draft.first().waitFor();
    await first.locator('body').evaluate(() => window.dispatchEvent(new Event('testDisconnect')));
    const reconnect = first.getByRole('button', { name: 'Reconnect', exact: true });
    await reconnect.waitFor();
    await Bun.write(`${fixture}/offline.txt`, 'created offline');
    for (const folder of folders) await Bun.write(`${fixture}/${folder}/new.txt`, 'created offline');
    await reconnect.click();
    await first.getByRole('treeitem', { name: 'offline.txt' }).waitFor();
    await first.getByRole('treeitem', { name: 'new.txt' }).nth(1).waitFor();
    await draft.first().waitFor();
    await first.getByRole('button', { name: 'Switch Project' }).click();
    await page.getByRole('button', { name: new RegExp(`${other}.*Connected`) }).click();
    await page.keyboard.press('F1');
    await page.keyboard.type('VSWork: Disconnect');
    await second.locator('.quick-input-list .monaco-list-row').filter({ hasText: 'Disconnect' }).first().waitFor();
    page.once('dialog', (dialog) => dialog.accept());
    await page.keyboard.press('Enter');
    await page.getByRole('link', { name: 'Open project' }).click();
    await page.getByRole('button', { name: 'View projects on Test workstation' }).click();
    await projectButton(other).waitFor();
    await page.keyboard.press('Escape');
    if (await page.locator(`iframe[title*="project-${other}.example"]`).count()) throw new Error('Disconnected session was retained.');
    if (await page.evaluate((secret) => JSON.stringify(localStorage).includes(secret), token)) {
        throw new Error('The launcher persisted credentials.');
    }
    await firstEditor.click();
    await draft.first().click();
});

test('terminal state survives a reload and appears in the process manager', async () => {
    await page.goto(server.url.href);
    const first = await connect(port);
    const example = first.getByRole('treeitem', { name: 'example.txt' });
    await example.waitFor();
    await example.dblclick();
    await first.locator('.view-lines .view-line').first().click();
    await page.keyboard.press('Control+Backquote');
    async function shell(command: string) {
        await first.locator('.xterm-screen:visible').first().click();
        await page.keyboard.type(command);
        await page.keyboard.press('Enter');
    }
    await shell('export VSWORK_TEST=retained; echo "state:$VSWORK_TEST"; touch ready');
    await first.getByRole('treeitem', { name: 'ready' }).waitFor();
    await page.keyboard.press('Control+f');
    const find = first.locator('.simple-find-part.visible');
    await find.locator('input').first().fill('state:retained');
    await find.locator('.matchesCount').filter({ hasText: '1 of 1' }).waitFor();
    await page.keyboard.press('Escape');
    await page.reload();
    await connect(port);
    await shell('touch "restored-$VSWORK_TEST"');
    await first.getByRole('treeitem', { name: 'restored-retained' }).waitFor();
    await page.keyboard.press('F1');
    await first.locator('.quick-input-widget input:visible').fill('>Manage Workspace Processes');
    await first.getByRole('option', { name: /Manage Workspace Processes/ }).click();
    await first.getByRole('option', { name: /Attached.*PID/ }).waitFor();
    await page.keyboard.press('Escape');
    await page.keyboard.press('F1');
    await first.locator('.quick-input-widget input:visible').fill('>Relaunch Active Terminal');
    const relaunched = page.waitForEvent('websocket', socket => socket.url().endsWith('/v1/terminal'));
    await first.getByRole('option', { name: /Relaunch Active Terminal/ }).click();
    await relaunched;
    await shell('touch "relaunched-${VSWORK_TEST:-fresh}"');
    await first.getByRole('treeitem', { name: 'relaunched-fresh' }).waitFor();
    await page.keyboard.press('Control+Shift+5');
    await first.locator('.xterm-screen:visible').nth(1).click();
    await page.keyboard.type('touch split-ready');
    await page.keyboard.press('Enter');
    await first.getByRole('treeitem', { name: 'split-ready' }).waitFor();
});

test('editor components support keyboard selection, dialog dismissal and tree navigation', async () => {
    // Arrange
    await page.goto(server.url.href);
    const project = await connect(port);
    await project.locator('.monaco-workbench').first().evaluate(workbench => {
        const panel = document.createElement('div');
        const dropdown = Object.assign(document.createElement('x-dropdown'), {
            label: 'Actions',
            actions: [
                { label: 'Unavailable', disabled: true, run() {} },
                { label: 'Rename', run() { output.textContent = 'Renamed'; } }
            ]
        });
        const output = document.createElement('output');
        const tree = Object.assign(document.createElement('x-tree'), {
            label: 'Files',
            items: [{ id: 'folder', label: 'Folder', children: [{ id: 'file', label: 'Child' }] }]
        });
        tree.addEventListener('change', (event) => {
            if (event instanceof CustomEvent) output.textContent = event.detail?.label;
        });
        const tabs = Object.assign(document.createElement('x-tabs'), {
            label: 'Views',
            tabs: [{ label: 'Commands', content: dropdown }, { label: 'Documents', content: tree }]
        });
        panel.append(tabs, output);
        const dialog = Object.assign(document.createElement('x-dialog'), { heading: 'Component test', content: panel });
        workbench.append(dialog);
        return dialog.showModal();
    });

    // Act
    const dialog = project.getByRole('dialog', { name: 'Component test' });
    const actions = dialog.getByRole('button', { name: 'Actions' });
    await actions.press('ArrowDown');
    await dialog.getByRole('menuitem', { name: 'Rename' }).waitFor();
    const [trigger, menu] = await Promise.all([actions.boundingBox(), dialog.getByRole('menu').boundingBox()]);
    if (!trigger || !menu) throw new Error('Dropdown is not visible.');
    expect(menu.x).toBeCloseTo(trigger.x);
    expect(menu.y).toBeCloseTo(trigger.y + trigger.height);
    await page.keyboard.press('Enter');
    await dialog.getByText('Renamed').waitFor();
    await dialog.getByRole('tab', { name: 'Commands' }).press('ArrowRight');
    const tree = dialog.getByRole('tree', { name: 'Files' });
    const folder = tree.getByRole('treeitem', { name: 'Folder' });
    await folder.click();
    await page.keyboard.press('ArrowRight');
    await tree.getByRole('treeitem', { name: 'Child' }).click();

    // Assert
    expect(await dialog.locator('output').textContent()).toBe('Child');
    await page.keyboard.press('Escape');
    expect(await dialog.locator('output').textContent()).toBe('');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
});

test('references and simple browser history', async () => {
    await page.goto(server.url.href);
    const first = await connect(port);
    await first.getByRole('treeitem', { name: 'example.txt' }).dblclick();
    await first.locator('.view-lines .view-line').first().click();
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('Shift+Alt+F12');
    await first.getByRole('status').filter({ hasText: 'Text matches in current file' }).waitFor();
    await first.getByRole('treeitem', { name: /in example\.txt on line 1 at column 1/ }).click();
    await first.getByRole('button', { name: 'Clear', exact: true }).first().click();
    await first.getByRole('status').filter({ hasText: 'No results.' }).waitFor();
    await page.keyboard.press('F1');
    await first.locator('.quick-input-widget input:visible').fill('>Simple Browser: Show');
    await first.getByRole('option', { name: /Simple Browser: Show/ }).click();
    const url = `http://127.0.0.1:${port}/v1/health`;
    await first.locator('.quick-input-widget input:visible').fill(url);
    await page.keyboard.press('Enter');
    const address = first.getByRole('textbox', { name: 'Address', exact: true });
    await first.locator(`iframe[title="Simple Browser"][src="${url}"]`).waitFor();
    const back = first.getByRole('button', { name: 'Back', exact: true });
    const forward = first.getByRole('button', { name: 'Forward', exact: true });
    expect(await back.isDisabled()).toBe(true);
    expect(await forward.isDisabled()).toBe(true);
    await first.getByRole('button', { name: 'Reload', exact: true }).press('ArrowLeft');
    const external = first.getByRole('button', { name: 'Open in Browser', exact: true });
    expect(await external.evaluate(button => button.matches(':focus'))).toBe(true);
    await address.fill('file:///private');
    await address.press('Enter');
    expect(await address.evaluate((input: HTMLInputElement) => input.validity.customError)).toBe(true);
    await address.fill(`${url}?second`);
    await address.press('Enter');
    await first.locator(`iframe[title="Simple Browser"][src="${url}?second"]`).waitFor();
    await back.click();
    if ((await address.inputValue()) !== url) throw new Error('Browser did not restore the previous address.');
    await address.fill(`${url}?draft`);
    await first.getByRole('button', { name: 'Reload', exact: true }).click();
    expect(await address.inputValue()).toBe(url);
    await forward.click();
    expect(await address.inputValue()).toBe(`${url}?second`);
    expect(await forward.isDisabled()).toBe(true);
    await first
        .frameLocator('iframe[title="Simple Browser"]')
        .getByText(/"status":"ok"/)
        .waitFor();
});
