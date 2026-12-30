/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from 'bun:test';
import { strict as assert } from 'node:assert';

import * as playwright from '@playwright/test';
import { getViolations, injectAxe } from 'axe-playwright';

import { serve } from './server.mts';

const server = serve(`${import.meta.dirname}/dist`);
const APP = new URL('core.html', server.url).href;

let browser: playwright.Browser;
let page: playwright.Page;

beforeAll(async () => {
    const browserType = process.env.BROWSER || 'chromium';
    if (browserType !== 'chromium' && browserType !== 'firefox' && browserType !== 'webkit') {
        throw new Error(`Unsupported browser: ${browserType}`);
    }
    console.log(`Starting browser: ${browserType}`);
    browser = await playwright[browserType].launch();
});

afterAll(async () => {
    await server.stop(true);
    await browser?.close();
});

const pageErrors: Error[] = [];
beforeEach(async () => {
    page = await browser.newPage({ viewport: { width: 800, height: 600 } });

    pageErrors.length = 0;
    page.on('pageerror', (e) => {
        console.log(e);
        pageErrors.push(e);
    });
});

afterEach(async () => {
    await page.close();
    for (const e of pageErrors) {
        throw e;
    }
});

describe('API Integration Tests', function (): void {
    beforeEach(async () => {
        await page.goto(APP);
    });

    it('`monaco` is not exposed as global', async () => {
        assert.strictEqual(await page.evaluate(`typeof monaco`), 'undefined');
    });

    it('Focus and Type', async () => {
        await page.evaluate(`
		(function () {
			instance.focus();
			instance.trigger('keyboard', 'cursorHome');
			instance.trigger('keyboard', 'type', {
				text: 'a'
			});
		})()
		`);
        assert.strictEqual(await page.evaluate(`instance.getModel().getLineContent(1)`), 'afrom banana import *');
    });

    it('Type and Undo', async () => {
        await page.evaluate(`
		(function () {
			instance.focus();
			instance.trigger('keyboard', 'cursorHome');
			instance.trigger('keyboard', 'type', {
				text: 'a'
			});
			instance.getModel().undo();
		})()
		`);
        assert.strictEqual(await page.evaluate(`instance.getModel().getLineContent(1)`), 'from banana import *');
    });

    it('Multi Cursor', async () => {
        await page.evaluate(`
		(function () {
			instance.focus();
			instance.trigger('keyboard', 'editor.action.insertCursorBelow');
			instance.trigger('keyboard', 'editor.action.insertCursorBelow');
			instance.trigger('keyboard', 'editor.action.insertCursorBelow');
			instance.trigger('keyboard', 'editor.action.insertCursorBelow');
			instance.trigger('keyboard', 'editor.action.insertCursorBelow');
			instance.trigger('keyboard', 'type', {
				text: '# '
			});
			instance.focus();
		})()
		`);

        await page.waitForTimeout(1000);

        assert.deepStrictEqual(
            await page.evaluate(`
			[
				instance.getModel().getLineContent(1),
				instance.getModel().getLineContent(2),
				instance.getModel().getLineContent(3),
				instance.getModel().getLineContent(4),
				instance.getModel().getLineContent(5),
				instance.getModel().getLineContent(6),
				instance.getModel().getLineContent(7),
			]
		`),
            [
                '# from banana import *',
                '# ',
                '# class Monkey:',
                '# 	# Bananas the monkey can eat.',
                '# 	capacity = 10',
                '# 	def eat(self, N):',
                `\t\t'''Make the monkey eat N bananas!'''`
            ]
        );
    });
    describe('Accessibility', function (): void {
        beforeEach(async () => {
            await page.goto(APP);
            await injectAxe(page);
            await page.evaluate(`
			(function () {
				instance.focus();
				instance.trigger('keyboard', 'cursorHome');
				instance.trigger('keyboard', 'type', {
					text: 'a'
				});
			})()
			`);
        });

        it('Editor should not have critical accessibility violations', async () => {
            const violations = await getViolations(page, undefined, {
                runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] }
            });
            assert.deepStrictEqual(
                violations.filter((v) => v.impact === 'critical'),
                []
            );
        });

        it('Editor should not have color contrast accessibility violations', async () => {
            const violations = await getViolations(page, undefined, {
                runOnly: { type: 'rule', values: ['color-contrast'] }
            });
            assert.deepStrictEqual(violations, []);
        });
        it('Monaco editor container should have an ARIA role', async () => {
            const role = await page.evaluate(() => {
                const container = document.querySelector('.monaco-editor');
                return container?.getAttribute('role');
            });
            assert.notEqual(role, undefined, 'Monaco editor container should have a role attribute');
        });

        it('Monaco editor should have an ARIA label', async () => {
            const ariaLabel = await page.evaluate(() => {
                const container = document.querySelector('.monaco-editor');
                return container?.getAttribute('aria-label');
            });
            assert.notEqual(ariaLabel, undefined, 'Monaco editor container should have an aria-label attribute');
        });

        it('All toolbar buttons should have accessible names', async () => {
            const buttonsWithoutLabel = await page.evaluate(() => {
                return Array.from(document.querySelectorAll('button'))
                    .filter((btn) => {
                        const label = btn.getAttribute('aria-label') || btn.textContent?.trim();
                        return !label;
                    })
                    .map((btn) => btn.outerHTML);
            });
            assert.deepEqual(buttonsWithoutLabel, [], 'All toolbar buttons should have accessible names');
        });
    });
});
