import { chromium } from 'playwright';

import { serve } from '../dev';

const token = Bun.env.VSWORK_TOKEN;
if (!token) throw new Error('Provide a test API token.');
const browser = await chromium.launch();
try {
    const server = serve(Number(Bun.env.WEB_TEST_PORT ?? 5173));
    try {
        const page = await browser.newPage({ colorScheme: 'dark' });
        const shutdownErrors: string[] = [];
        page.on('console', message => {
            if (message.type() === 'error' && /join\.(stopExtensionHosts|drainExtensionLocks)/.test(message.text())) {
                shutdownErrors.push(message.text());
            }
        });
        await page.addInitScript(() => {
            window.showDirectoryPicker = async () => {
                const root = await navigator.storage.getDirectory();
                const parent = await root.getDirectoryHandle(sessionStorage.getItem('fixture')!, { create: true });
                const folder = await parent.getDirectoryHandle('local', { create: true });
                await folder.getFileHandle(`${parent.name}.txt`, { create: true });
                return folder;
            };
            window.WebSocket = class extends WebSocket {
                constructor(url: string | URL, protocols?: string | string[]) {
                    super(url, protocols);
                    if (this.url.endsWith('/v1/workspace')) {
                        window.addEventListener('testDisconnect', () => this.close(), { once: true });
                    }
                }
            };
        });
        await page.goto(new URL('/editor/', server.url).href);
        const launcher = page.frameLocator('#projects-window');
        await launcher.getByRole('heading', { name: 'Projects' }).waitFor();
        if (await launcher.locator('.part.titlebar').isVisible()) throw new Error('Projects still has a title bar.');
        const background = () =>
            launcher.locator('.projects-view').evaluate((el) => getComputedStyle(el).backgroundColor);
        const dark = await background();
        await page.emulateMedia({ colorScheme: 'light' });
        if ((await background()) === dark) throw new Error('Projects did not follow the browser theme.');
        await launcher.getByRole('button', { name: 'Open Folder' }).waitFor();
        await launcher.getByRole('button', { name: 'Connect to Server' }).click();
        await launcher.getByRole('button', { name: 'Cancel' }).click();
        await launcher.getByRole('heading', { name: 'Projects' }).waitFor();
        async function connect(port: number, secret: string) {
            await launcher.getByRole('button', { name: 'Connect to Server' }).click();
            await launcher.getByLabel('API address').fill(`http://127.0.0.1:${port}`);
            await launcher.getByLabel('Access token').fill(secret);
            await launcher.getByRole('button', { name: 'Connect', exact: true }).click();
            return page.frameLocator(`iframe[title="project (127.0.0.1:${port})"]`);
        }
        const fixture = Bun.env.VSWORK_BROWSER_FIXTURE;
        const folders = ['src', 'lib'];
        if (fixture) {
            await Bun.write(`${fixture}/page.html`, 'ul>li*2');
            await Bun.write(`${fixture}/invalid.json`, '{"broken":}');
            await Bun.write(`${fixture}/package.json`, '{"name":"example","dependencies":{"local-lib":""}}');
            await Bun.write(`${fixture}/package-lock.json`, '{"packages":{"node_modules/local-lib":{"version":"1.2.3"}}}');
            for (const folder of folders) await Bun.write(`${fixture}/${folder}/initial.txt`, 'before');
        }
        const port = Number(Bun.env.API_TEST_PORT ?? 8787);
        const first = await connect(port, token);
        const example = first.getByRole('treeitem', { name: 'example.txt' });
        await example.waitFor();
        if (fixture) {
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
            await first.locator('.view-lines').filter({ hasText: /"dependencies".*"name"/s }).first().waitFor();
            await page.keyboard.press('Control+z');
            await first.locator('.view-lines').filter({ hasText: /"name".*"dependencies"/s }).first().waitFor();
            await first.getByRole('treeitem', { name: 'page.html' }).dblclick();
            const lines = first.locator('.view-lines').filter({ hasText: 'ul>li*2' }).first();
            await lines.click();
            await page.keyboard.press('Control+End');
            await page.keyboard.press('F1');
            await first.locator('.quick-input-widget input:visible').fill('>Emmet: Expand Abbreviation');
            await page.keyboard.press('Enter');
            await first.locator('.view-lines').filter({ hasText: /<ul>\s*<li><\/li>\s*<li><\/li>\s*<\/ul>/ }).first().waitFor();
            await page.keyboard.press('Control+z');
            await lines.waitFor();
            await page.keyboard.press('Control+a');
            await page.keyboard.type('<di');
            await page.keyboard.press('Control+Space');
            await first.locator('.suggest-widget .monaco-list-row').filter({ hasText: /^div\b/ }).first().waitFor();
            await page.keyboard.press('Escape');
            await page.keyboard.press('Control+z');
            await lines.waitFor();
            for (const folder of folders) await first.getByRole('treeitem', { name: folder, exact: true }).click();
            await first.getByRole('treeitem', { name: 'initial.txt' }).nth(1).waitFor();
        }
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
        await launcher.getByRole('heading', { name: 'Projects' }).waitFor();
        const second = await connect(8788, `${token}-second`);
        await second.getByRole('treeitem', { name: 'example.txt' }).dblclick();
        await second
            .locator('.view-lines')
            .filter({ hasText: /second\s+fixture/ })
            .first()
            .waitFor();
        await second.getByRole('tab', { name: /^Source Control/ }).click();
        await second.getByRole('treeitem', { name: /^example\.txt,/ }).click();
        const diff = second.locator('.monaco-diff-editor');
        await diff.locator('.editor.original .view-lines').filter({ hasText: 'original' }).waitFor();
        await diff.locator('.editor.modified .view-lines').filter({ hasText: /second\s+fixture/ }).waitFor();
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
        if (fixture) {
            await Bun.write(`${fixture}/offline.txt`, 'created offline');
            for (const folder of folders) await Bun.write(`${fixture}/${folder}/new.txt`, 'created offline');
        }
        await reconnect.click();
        if (fixture) {
            await first.getByRole('treeitem', { name: 'offline.txt' }).waitFor();
            await first.getByRole('treeitem', { name: 'new.txt' }).nth(1).waitFor();
        }
        await draft.first().waitFor();
        await first.getByRole('button', { name: 'Switch Project' }).click();
        for (const [parent, title] of [
            ['one', 'local'],
            ['two', 'local-1'],
            ['one', 'local']
        ]) {
            await page.evaluate((name) => sessionStorage.setItem('fixture', name), parent);
            await launcher.getByRole('button', { name: 'Open Folder' }).click();
            const local = page.frameLocator(`iframe[title="${title} (Local)"]`);
            await local.getByRole('treeitem', { name: `${parent}.txt` }).waitFor();
            await local.getByRole('button', { name: 'Switch Project' }).click();
        }
        if ((await page.locator('iframe[title$="(Local)"]').count()) !== 2) throw new Error('Duplicate local session.');
        await launcher.getByRole('button', { name: /8788.*Connected/ }).click();
        await page.keyboard.press('F1');
        await page.keyboard.type('VSWork: Disconnect');
        await second.locator('.quick-input-list .monaco-list-row').filter({ hasText: 'Disconnect' }).first().waitFor();
        page.once('dialog', (dialog) => dialog.accept());
        await page.keyboard.press('Enter');
        await launcher.getByRole('button', { name: /8788.*Sign in/ }).waitFor();
        if (await page.locator('iframe[title*="8788"]').count()) throw new Error('Disconnected session was retained.');
        if (await page.evaluate((secret) => JSON.stringify(localStorage).includes(secret), token)) {
            throw new Error('The launcher persisted credentials.');
        }
        await launcher.getByRole('button', { name: new RegExp(`${port}.*Connected`) }).click();
        await draft.first().click();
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
        await address.fill(`${url}?second`);
        await address.press('Enter');
        await first.getByRole('button', { name: 'Back', exact: true }).click();
        if (await address.inputValue() !== url) throw new Error('Browser did not restore the previous address.');
        await first.frameLocator('iframe[title="Simple Browser"]').getByText(/"status":"ok"/).waitFor();
        if (shutdownErrors.length) throw new Error(shutdownErrors.join('\n'));
    } finally {
        await server.stop(true);
    }
} finally {
    await browser.close();
}
