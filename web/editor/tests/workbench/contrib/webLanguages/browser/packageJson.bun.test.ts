/* SPDX-License-Identifier: MIT */

import { expect, spyOn, test } from 'bun:test';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { CompletionTriggerKind } from '@vswork/editor/common/languages.js';
import { LanguageFeaturesService } from '@vswork/editor/common/services/languageFeaturesService.js';
import { createTextModel } from '@vswork/editor/tests/common/testTextModel.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { registerPackageJson } from '@vswork/workbench/contrib/webLanguages/browser/packageJson.js';

test('npm suggestions and hovers use adjacent lockfiles; registry queries require opt-in', async () => {
    const store = new DisposableStore();
    const requests = spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
        'dist-tags': { latest: '2.0.0' }, description: 'A library'
    })));
    try {
        const features = new LanguageFeaturesService();
        const config = new TestConfigurationService();
        store.add(registerPackageJson(features, config, async folder => {
            expect(folder.path).toBe('/');
            return { '@org/lib': '1.0.0' };
        }));
        const model = store.add(createTextModel('', 'json', {}, URI.parse('mem:/package.json')));
        const [provider] = features.completionProvider.ordered(model);
        const complete = async (text: string) => {
            model.setValue(text.replace('|', ''));
            const list = await provider.provideCompletionItems(model, model.getPositionAt(text.indexOf('|')),
                { triggerKind: CompletionTriggerKind.Invoke }, CancellationToken.None);
            return list?.suggestions.map(item => item.insertText);
        };
        expect(await complete('{"scripts":{"|":""}}')).toBeUndefined();
        expect(await complete('{"dependencies":{|}}')).toEqual(['"@org/lib": "1.0.0"']);
        expect(await complete('{"dependencies":{"@org/|":"existing"}}')).toEqual(['"@org/lib"']);
        expect(await complete('{"devDependencies":{"@org/lib":"|"}}')).toContain('"^1.0.0"');
        const [hover] = features.hoverProvider.ordered(model);
        const result = await hover.provideHover(model, model.getPositionAt(model.getValue().indexOf('lib')), CancellationToken.None, {});
        expect(result?.contents[0].value).toContain('1.0.0');
        expect(requests).not.toHaveBeenCalled();
        await config.setUserConfiguration('npm.fetchOnlinePackageInfo', true);
        expect(await complete('{"dependencies":{"@org/lib":"|"}}')).toContain('"~2.0.0"');
        expect(requests.mock.calls[0][0]).toBe('https://registry.npmjs.org/%40org%2Flib');
    } finally {
        requests.mockRestore();
        store.dispose();
    }
});
