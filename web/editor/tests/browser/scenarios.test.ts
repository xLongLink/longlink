import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';

import { chromium, type Page } from 'playwright';

import { serve } from './server';

const token = Bun.env.VSWORK_TOKEN!;
const fixture = Bun.env.VSWORK_BROWSER_FIXTURE!;
if (!token || !fixture) throw new Error('Run bash web/editor/tests/browser.sh');
const port = Number(Bun.env.API_TEST_PORT);
const other = Number(Bun.env.SECOND_TEST_PORT);
const browser = await chromium.launch();
const server = serve(Number(Bun.env.WEB_TEST_PORT));
let page: Page;
const hostRequests: string[] = [];

beforeEach(async () => {
    page = await browser.newPage({ colorScheme: 'dark' });
    page.on('request', (request) => {
        if (/webWorkerExtensionHostIframe|extensionHostWorkerMain/.test(request.url())) {
            hostRequests.push(request.url());
        }
    });
    await page.addInitScript(() => {
        window.WebSocket = class extends WebSocket {
            constructor(url: string | URL, protocols?: string | string[]) {
                super(url, protocols);
                if (this.url.endsWith('/v1/workspace')) {
                    window.addEventListener('testDisconnect', () => this.close(), { once: true });
                }
            }
        };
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
    await page.goto(new URL('/editor/', server.url).href);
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

async function connect(port: number, secret: string) {
    const launcher = page.locator('.editor-content');
    await launcher.getByRole('heading', { name: 'Connected editors' }).waitFor();
    await launcher.getByRole('button', { name: 'Connect to Server' }).click();
    await launcher.getByLabel('API address').fill(`http://127.0.0.1:${port}`);
    await launcher.getByLabel('Access token').fill(secret);
    await launcher.getByRole('button', { name: 'Connect', exact: true }).click();
    const project = page.frameLocator(`iframe[title="project (127.0.0.1:${port})"]`);
    const explorer = project.getByRole('tab', { name: /^Explorer/ });
    await explorer.waitFor();
    if ((await explorer.getAttribute('aria-selected')) !== 'true') await explorer.click();
    return project;
}

test('the activity bar creates a solution and links the returned ID to the originating workspace', async () => {
    // Arrange
    const organization = { id: '00000000-0000-4000-8000-000000000002', name: 'Acme', status: 'running' };
    const base = `**/api/v1/organizations/${organization.id}`;
    const id = '00000000-0000-4000-8000-000000000003';
    const image = 'ghcr.io/longlink/dashboard:latest';
    const created = { name: 'Dashboard', status: 'creating', deployment_pending: true, desired_revision_id: null };
    let deployed = false;
    await page.route('**/api/v1/me/organizations', (route) => route.fulfill({ json: [{ organization, role: 'owner' }] }));
    await page.route(`${base}/image?*`, (route) => route.fulfill({ json: { image } }));
    await page.route(`${base}/solutions`, (route) => {
        if (route.request().method() === 'POST') {
            deployed = true;
            return route.fulfill({
                status: 204,
                headers: { 'X-Solution-Id': id, 'Access-Control-Expose-Headers': 'X-Solution-Id' }
            });
        }
        return route.fulfill({ json: [{ ...created, id: organization.id },
            ...(deployed ? [{ ...created, id, status: 'running', deployment_pending: false }] : [])] });
    });
    await page.route(`**/api/v1/solutions/${id}/proxy/solution.json`, route => route.fulfill({ json: {
        views: [{ id: 'overview', title: 'Overview', page: 'views/overview.html' }]
    } }));
    await page.route(`**/api/v1/solutions/${id}/proxy/views/overview.html`, route => route.fulfill({ body: '<h1>Deployed</h1>' }));
    await page.reload();
    await page.locator('select[aria-label="Switch organization"] option:checked').filter({ hasText: 'Acme' }).waitFor({ state: 'attached' });
    const project = await connect(port, token);

    // Act
    const add = project.getByRole('button', { name: 'Add solution' });
    await add.click();
    await project.getByText('Create solution', { exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Image', { exact: true }).fill(image);
    await dialog.getByRole('button', { name: 'Inspect' }).click();
    const name = dialog.getByLabel('Name', { exact: true });
    await name.waitFor();
    expect(await name.inputValue()).toBe('project');
    await name.fill(created.name);
    const request = page.waitForRequest((req) => req.method() === 'POST' && req.url().endsWith('/solutions'));
    await dialog.getByRole('button', { name: 'Create', exact: true }).click();

    // Assert
    expect((await request).postDataJSON()).toEqual({ image, name: created.name, description: null, envs: {} });
    await dialog.waitFor({ state: 'hidden' });
    await project.frameLocator('iframe[title="Overview"]').getByRole('heading', { name: 'Deployed' }).waitFor();
    await project.getByRole('button', { name: 'Switch Project' }).click();
    const shortcut = page.getByRole('link', { name: created.name });
    await shortcut.waitFor();
    expect(await shortcut.getAttribute('href')).toBe(`/editor/orgs/${organization.id}/solutions/${id}`);
    await page.reload();
    await page.locator('select[aria-label="Switch organization"] option:checked').filter({ hasText: 'Acme' }).waitFor({ state: 'attached' });
    const different = await connect(other, `${token}-second`);
    await different.getByRole('button', { name: 'Switch Project' }).click();
    expect(await shortcut.count()).toBe(0);
});

test('an existing solution contributes a sidebar and isolated HTML tabs', async () => {
    // Arrange
    const organization = { id: '00000000-0000-4000-8000-000000000002', name: 'Acme', status: 'running' };
    const id = '00000000-0000-4000-8000-000000000005';
    await page.route('**/api/v1/me/organizations', route => route.fulfill({ json: [{ organization, role: 'owner' }] }));
    await page.route(`**/api/v1/organizations/${organization.id}/solutions`, route => route.fulfill({
        json: [{ id, name: 'Sales', status: 'running', deployment_pending: false, desired_revision_id: null }]
    }));
    const base = `**/api/v1/solutions/${id}/proxy`;
    await page.route(`${base}/solution.json`, route => route.fulfill({ json: { views: [
        { id: 'orders', title: 'Orders', page: 'views/orders.html' },
        { id: 'stocks', title: 'Stocks', page: 'api/views/stocks' }
    ] } }));
    await page.route(`${base}/views/orders.html`, route => route.fulfill({
        body: '<h1>Open orders</h1><script>document.body.textContent="unsafe"</script>'
    }));
    let saved = false;
    await page.route(`${base}/api/views/stocks`, route => route.fulfill({ body: saved ? '<h1>In stock</h1>' :
        '<h1>Inventory</h1><form method="post" action="/api/stocks"><input name="item" required><button>Save</button></form>' }));
    await page.route(`${base}/api/stocks`, route => {
        saved = route.request().method() === 'POST' && route.request().postDataJSON().item === 'Book';
        return route.fulfill({ status: 204 });
    });
    await page.reload();
    await page.locator('select[aria-label="Switch organization"] option:checked').filter({ hasText: 'Acme' }).waitFor({ state: 'attached' });
    const project = await connect(port, token);

    // Act
    await project.getByRole('button', { name: 'Add solution' }).click();
    await project.getByText('Sales', { exact: true }).first().click();
    await project.frameLocator('iframe[title="Orders"]').getByRole('heading', { name: 'Open orders' }).waitFor();
    await project.getByRole('button', { name: 'Stocks' }).click();

    // Assert
    const stocks = project.frameLocator('iframe[title="Stocks"]');
    await stocks.getByRole('heading', { name: 'Inventory' }).waitFor();
    expect(await project.locator('iframe[title="Stocks"]').getAttribute('sandbox')).not.toContain('allow-same-origin');
    await stocks.getByRole('textbox').fill('Book');
    await stocks.getByRole('button', { name: 'Save' }).click();
    await stocks.getByRole('heading', { name: 'In stock' }).waitFor();
    await project.getByRole('button', { name: 'Orders' }).click();
    expect(await project.locator('.tabs-container .tab').filter({ hasText: 'Orders' }).count()).toBe(1);
});

test('a public solution opens in the workbench without connecting to an IDE', async () => {
    // Arrange
    const organization = { id: '00000000-0000-4000-8000-000000000002', name: 'Acme' };
    const id = '00000000-0000-4000-8000-000000000005';
    const base = `**/api/v1/public/solutions/${id}`;
    await page.route(base, route => route.fulfill({ json: {
        id, organization, name: 'Sales', public: true, status: 'running', description: null, deployed_version: null
    } }));
    await page.route(`${base}/proxy/solution.json`, route => route.fulfill({ json: {
        views: [{ id: 'orders', title: 'Orders', page: 'views/orders.html' }]
    } }));
    await page.route(`${base}/proxy/views/orders.html`, route => route.fulfill({ body: '<h1>Public orders</h1>' }));

    // Act
    await page.goto(`http://127.0.0.1:${server.port}/${organization.id}/${id}`);
    const workbench = page.frameLocator('iframe[title="Sales"]');

    // Assert
    await workbench.frameLocator('iframe[title="Orders"]').getByRole('heading', { name: 'Public orders' }).waitFor();
    await workbench.getByRole('button', { name: 'Orders' }).waitFor();
    expect(await workbench.getByRole('tab', { name: /^Explorer/ }).count()).toBe(0);
    expect(await workbench.getByRole('button', { name: 'Previous Conflict' }).count()).toBe(0);
    expect(await workbench.getByRole('button', { name: 'Add solution' }).count()).toBe(0);
});

test('recent servers survive invalid entries and forgetting a server persists across reloads', async () => {
    // Arrange
    await page.evaluate(() => {
        const servers = ['bad address', 'https://work.example', 'https://work.example'];
        localStorage.setItem('vswork.recentServers', JSON.stringify(servers));
    });
    await page.reload();

    // Act
    await page.getByRole('button', { name: 'Forget work.example' }).click();
    await page.reload();

    // Assert
    await page.getByRole('heading', { name: 'Connected editors' }).waitFor();
    expect(await page.getByText('work.example').count()).toBe(0);
});

test('organization members can browse solutions and return from image inspection', async () => {
    // Arrange
    const organization = { id: '00000000-0000-4000-8000-000000000002', name: 'Acme', status: 'running' };
    const membership = { organization, role: 'owner' };
    const base = `**/api/v1/organizations/${organization.id}`;
    const id = '00000000-0000-4000-8000-000000000003';
    const solution = { id, name: 'Orders', status: 'running', deployment_pending: false, desired_revision_id: null };
    await page.route('**/api/v1/me/organizations', route => route.fulfill({ json: [membership] }));
    await page.route(base, route => route.fulfill({ json: membership }));
    await page.route(`${base}/tags`, route => route.fulfill({ json: [{ id, name: 'All', kind: 'all', icon: 'app-window' }] }));
    await page.route(`${base}/solutions`, route => route.fulfill({ json: [solution] }));
    await page.route(`${base}/image?*`, route => route.fulfill({ json: { image: 'sample' } }));

    // Act
    await page.goto(new URL(`/editor/orgs/${organization.id}`, server.url).href);
    await page.getByRole('button', { name: 'New Solution' }).click();
    await page.getByRole('button', { name: 'Use sample image' }).click();
    await page.getByRole('button', { name: 'Inspect' }).click();
    await page.getByRole('button', { name: 'Back', exact: true }).click();

    // Assert
    expect(await page.getByLabel('Image', { exact: true }).evaluate(input => input === document.activeElement)).toBe(true);
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    expect(await page.getByRole('link', { name: 'Orders' }).getAttribute('href')).toBe(`/editor/orgs/${organization.id}/solutions/${id}`);
});

test('workbench account navigation opens settings and returns to the live project', async () => {
    // Arrange
    const project = await connect(port, token);
    await project.locator('[data-initials="EU"]').click();
    expect(await project.getByText('Administration', { exact: true }).count()).toBe(0);

    // Act
    await project.getByRole('menuitem', { name: 'Personal settings', exact: true }).press('ArrowRight');
    await project.getByRole('menuitem', { name: 'Account', exact: true }).press('Enter');
    await page.getByLabel('Username').waitFor();
    await page.getByRole('button', { name: 'Editors', exact: true }).click();
    await page.getByRole('link', { name: 'Connected editors' }).click();
    await page.getByRole('button', { name: new RegExp(`${port}.*Connected`) }).click();

    // Assert
    await project.getByRole('tab', { name: /^Explorer/ }).waitFor();
    expect(await page.locator('iframe[data-workspace]').count()).toBe(1);
});

test('switching organizations from the workbench keeps the original project scoped to its organization', async () => {
    // Arrange
    const organization = { id: '00000000-0000-4000-8000-000000000002', name: 'Acme', status: 'running' };
    await page.route('**/api/v1/me/organizations', route => route.fulfill({ json: [{ organization, role: 'owner' }] }));
    await page.reload();
    const selector = page.getByLabel('Switch organization');
    await selector.locator('option:checked').filter({ hasText: 'Acme' }).waitFor({ state: 'attached' });
    const project = await connect(port, token);

    // Act
    await project.locator('[data-initials="EU"]').click();
    await project.getByRole('menuitem', { name: 'Switch organization', exact: true }).hover();
    await project.getByRole('menuitem', { name: 'This device', exact: true }).click({ delay: 150 });

    // Assert
    await page.getByText('No connected editors', { exact: true }).waitFor();
    expect(await selector.inputValue()).toBe('');
    await selector.selectOption(organization.id);
    await page.getByRole('button', { name: new RegExp(`${port}.*Connected`) }).click();
    await project.getByRole('tab', { name: /^Explorer/ }).waitFor();
});

test('signing out in one workspace updates the other without closing either editor', async () => {
    // Arrange
    const first = await connect(port, token);
    await first.locator('[data-initials="EU"]').waitFor();
    await first.getByRole('button', { name: 'Switch Project' }).click();
    const second = await connect(other, `${token}-second`);
    await page.route('**/api/v1/auth/logout', (route) => route.fulfill({ status: 204 }));
    await page.route('**/api/v1/me', (route) => route.fulfill({ status: 401 }));

    // Act
    await second.locator('[data-initials="EU"]').click();
    await second.getByText('Sign Out', { exact: true }).click();

    // Assert
    await second.locator('[data-initials="EU"]').waitFor({ state: 'detached' });
    await second.getByRole('button', { name: 'Switch Project' }).click();
    await page.getByRole('link', { name: 'Sign in' }).waitFor();
    await page.getByRole('button', { name: new RegExp(`${port}.*Connected`) }).click();
    await first.getByRole('tab', { name: /^Explorer/ }).waitFor();
    expect(await first.locator('[data-initials="EU"]').count()).toBe(0);
    expect(await page.locator('iframe[data-workspace]').count()).toBe(2);
});

test('a failed workspace load can be retried from recent servers', async () => {
    // Arrange
    await page.route('**/editor/workspace.html', route => route.fulfill({ contentType: 'text/html', body: '' }), { times: 1 });
    await page.getByRole('button', { name: 'Connect to Server' }).click();
    await page.getByLabel('API address').fill(`http://127.0.0.1:${port}`);
    await page.getByLabel('Access token').fill(token);

    // Act
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Could not load the workspace' }).waitFor();
    await page.getByRole('button', { name: new RegExp(`${port}.*Sign in`) }).click();
    expect(await page.getByLabel('Access token').inputValue()).toBe('');
    await page.getByLabel('Access token').fill(token);
    await page.getByRole('button', { name: 'Connect', exact: true }).click();

    // Assert
    await page.frameLocator('iframe[data-workspace]').getByRole('tab', { name: /^Explorer/ }).waitFor();
    expect(await page.locator('iframe[data-workspace]').count()).toBe(1);
});

test('canceling discovery discards the pending connection and clears the token', async () => {
    // Arrange
    const address = `http://127.0.0.1:${port}`;
    const discovery = `${address}/v1/workspace?chats`;
    const pending = page.waitForRequest(discovery);
    await page.route(discovery, () => {});
    await page.getByRole('link', { name: 'New connection' }).click();
    await page.getByLabel('API address').fill(address);
    await page.getByLabel('Access token').fill('temporary');

    // Act
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    const request = await pending;
    const aborted = page.waitForEvent('requestfailed', (failed) => failed === request);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await aborted;
    await page.getByRole('button', { name: 'Connect to Server' }).click();

    // Assert
    expect(await page.getByLabel('Access token').inputValue()).toBe('');
    expect(await page.locator('iframe[data-workspace]').count()).toBe(0);
});

test('anonymous users can retry a rejected connection without reloading the app', async () => {
    // Arrange
    await page.route('**/api/v1/me', (route) => route.fulfill({ status: 401 }));
    await page.reload();
    await page.getByRole('link', { name: 'Sign in' }).waitFor();
    await page.getByRole('link', { name: 'New connection' }).click();
    await page.getByLabel('API address').fill(`http://127.0.0.1:${port}`);

    // Act
    await page.getByLabel('Access token').fill('incorrect');
    await page.getByRole('button', { name: 'Connect', exact: true }).click();

    // Assert
    await page.getByRole('alert').filter({ hasText: 'Check your access token' }).waitFor();
    if (await page.locator('iframe').count()) throw new Error('Rejected credentials started a workbench.');
    await page.getByLabel('Access token').fill(token);
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await page
        .frameLocator('iframe[data-workspace]')
        .getByRole('tab', { name: /^Explorer/ })
        .waitFor();
});

test('workspace drafts reach IDE recovery without saving the project file', async () => {
    const path = `${fixture}/draft.txt`;
    await Bun.write(path, 'original');
    const project = await connect(port, token);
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
    const restored = await connect(port, token);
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

test('merge actions apply the selected side and undo restores the unsaved conflict', async () => {
    await Bun.write(
        `${fixture}/merge.txt`,
        '<<<<<<< HEAD\nlocal\n||||||| base\nancestor\n=======\nremote\n>>>>>>> other\n'
    );
    const project = await connect(port, token);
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
    await Bun.write(`${fixture}/page.html`, 'ul>li*2');
    await Bun.write(`${fixture}/invalid.json`, '{"broken":}');
    await Bun.write(`${fixture}/package.json`, '{"name":"example","dependencies":{"local-lib":""}}');
    await Bun.write(`${fixture}/package-lock.json`, '{"packages":{"node_modules/local-lib":{"version":"1.2.3"}}}');
    const first = await connect(port, token);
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
    const launcher = page.locator('.editor-content');
    await launcher.getByRole('heading', { name: 'Connected editors' }).waitFor();
    if (await launcher.locator('iframe').count()) throw new Error('Editor started before opening a workspace.');
    const background = () => launcher.evaluate((el) => getComputedStyle(el).backgroundColor);
    const dark = await background();
    await page.emulateMedia({ colorScheme: 'light' });
    if ((await background()) === dark) throw new Error('Projects did not follow the browser theme.');
    if (await launcher.getByRole('button', { name: 'Open Folder' }).count())
        throw new Error('Local project available.');
    await launcher.getByRole('button', { name: 'Connect to Server' }).click();
    await launcher.getByRole('button', { name: 'Cancel' }).click();
    await launcher.getByRole('heading', { name: 'Connected editors' }).waitFor();
    const folders = ['src', 'lib'];
    for (const folder of folders) await Bun.write(`${fixture}/${folder}/initial.txt`, 'before');
    const first = await connect(port, token);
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
    await launcher.getByRole('heading', { name: 'Connected editors' }).waitFor();
    const firstEditor = launcher.getByRole('button', { name: new RegExp(`${port}.*Connected`) });
    await firstEditor.waitFor();
    await page.getByRole('button', { name: 'Personal settings' }).click();
    await page.getByRole('link', { name: 'Account', exact: true }).click();
    await page.getByLabel('Username').waitFor();
    await page.getByRole('button', { name: 'Editors', exact: true }).click();
    await page.getByRole('link', { name: 'Connected editors' }).click();
    await firstEditor.waitFor();
    const second = await connect(other, `${token}-second`);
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
    await launcher.getByRole('button', { name: new RegExp(`${port}.*Connected`) }).click();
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
    await launcher.getByRole('button', { name: new RegExp(`${other}.*Connected`) }).click();
    await page.keyboard.press('F1');
    await page.keyboard.type('VSWork: Disconnect');
    await second.locator('.quick-input-list .monaco-list-row').filter({ hasText: 'Disconnect' }).first().waitFor();
    page.once('dialog', (dialog) => dialog.accept());
    await page.keyboard.press('Enter');
    await launcher.getByRole('button', { name: new RegExp(`${other}.*Sign in`) }).waitFor();
    if (await page.locator(`iframe[title*=":${other}"]`).count()) throw new Error('Disconnected session was retained.');
    if (await page.evaluate((secret) => JSON.stringify(localStorage).includes(secret), token)) {
        throw new Error('The launcher persisted credentials.');
    }
    await launcher.getByRole('button', { name: new RegExp(`${port}.*Connected`) }).click();
    await draft.first().click();
});

test('terminal state survives a reload and appears in the process manager', async () => {
    const first = await connect(port, token);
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
    await shell('export VSWORK_TEST=retained; touch ready');
    await first.getByRole('treeitem', { name: 'ready' }).waitFor();
    await page.reload();
    await connect(port, token);
    await shell('touch "restored-$VSWORK_TEST"');
    await first.getByRole('treeitem', { name: 'restored-retained' }).waitFor();
    await page.keyboard.press('F1');
    await first.locator('.quick-input-widget input:visible').fill('>Manage Workspace Processes');
    await first.getByRole('option', { name: /Manage Workspace Processes/ }).click();
    await first.getByRole('option', { name: /Attached.*PID/ }).waitFor();
    await page.keyboard.press('Escape');
});

test('editor components support keyboard selection, dialog dismissal and tree navigation', async () => {
    // Arrange
    const project = await connect(port, token);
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
    const first = await connect(port, token);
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
