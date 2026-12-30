/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import * as fs from 'fs';

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import * as path from '@vswork/core/common/path.js';
import * as pfs from '@vswork/core/node/pfs.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { asTextOrError } from '@vswork/platform/request/common/request.js';
import { RequestService } from '@vswork/platform/request/node/requestService.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import {
    asCssVariableName,
    ColorContribution,
    Extensions,
    IColorRegistry
} from '@vswork/platform/theme/common/colorRegistry.js';
import {
    asCssVariableName as asSizeCssVariableName,
    Extensions as SizeExtensions,
    ISizeRegistry
} from '@vswork/platform/theme/common/sizeUtils.js';
import '../../../../../src/vs/workbench/workbench.desktop.main.js';
import { FileAccess } from '@vswork/core/common/network.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { INativeEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';

interface ColorInfo {
    description: string;
    offset: number;
    length: number;
}

interface DescriptionDiff {
    docDescription: string;
    specDescription: string;
}

export const experimental: string[] = []; // 'settings.modifiedItemForeground', 'editorUnnecessary.foreground' ];

const knwonVariablesFileName = 'vscode-known-variables.json';

suite('Color Registry', function () {
    test(`update colors in ${knwonVariablesFileName}`, async function () {
        const varFilePath = FileAccess.asFileUri(`vs/../../build/lib/stylelint/${knwonVariablesFileName}`).fsPath;
        const content = (await fs.promises.readFile(varFilePath)).toString();

        const variablesInfo = JSON.parse(content) as { colors: string[]; sizes?: string[] };

        const colorsArray = variablesInfo.colors;

        assert.ok(colorsArray && colorsArray.length > 0, '${knwonVariablesFileName} contains no color descriptions');

        const colors = new Set(colorsArray);

        const updatedColors = [];
        const missing = [];
        const themingRegistry = Registry.as<IColorRegistry>(Extensions.ColorContribution);
        for (const color of themingRegistry.getColors()) {
            const id = asCssVariableName(color.id);

            if (!colors.has(id)) {
                if (!color.deprecationMessage) {
                    missing.push(id);
                }
            } else {
                colors.delete(id);
            }
            updatedColors.push(id);
        }

        const superfluousKeys = [...colors.keys()];

        let errorText = '';
        if (missing.length > 0) {
            errorText += `\nAdding the following colors:\n\n${JSON.stringify(missing, undefined, '\t')}\n`;
        }
        if (superfluousKeys.length > 0) {
            errorText += `\nRemoving the following colors:\n\n${superfluousKeys.join('\n')}\n`;
        }

        const sizesArray = variablesInfo.sizes || [];
        const sizes = new Set(sizesArray);
        const updatedSizes = [];
        const missingSizes = [];
        const sizeRegistry = Registry.as<ISizeRegistry>(SizeExtensions.SizeContribution);
        for (const size of sizeRegistry.getSizes()) {
            const id = asSizeCssVariableName(size.id);

            if (!sizes.has(id)) {
                if (!size.deprecationMessage) {
                    missingSizes.push(id);
                }
            } else {
                sizes.delete(id);
            }
            updatedSizes.push(id);
        }

        const superfluousSizes = [...sizes.keys()];

        if (missingSizes.length > 0) {
            errorText += `\nAdding the following sizes:\n\n${JSON.stringify(missingSizes, undefined, '\t')}\n`;
        }
        if (superfluousSizes.length > 0) {
            errorText += `\nRemoving the following sizes:\n\n${superfluousSizes.join('\n')}\n`;
        }

        if (errorText.length > 0) {
            updatedColors.sort();
            variablesInfo.colors = updatedColors;
            updatedSizes.sort();
            variablesInfo.sizes = updatedSizes;
            await pfs.Promises.writeFile(varFilePath, JSON.stringify(variablesInfo, undefined, '\t'));

            assert.fail(`\nUpdating ${path.normalize(varFilePath)}.\nPlease verify and commit.\n\n${errorText}\n`);
        }
    });

    test('all colors listed in theme-color.md', async function () {
        // avoid importing the TestEnvironmentService as it brings in a duplicate registration of the file editor input factory.
        const environmentService = new (class extends mock<INativeEnvironmentService>() {
            override args = { _: [] };
        })();

        const docUrl = 'https://raw.githubusercontent.com/microsoft/vscode-docs/vnext/api/references/theme-color.md';

        const reqContext = await new RequestService(
            'local',
            new TestConfigurationService(),
            environmentService,
            new NullLogService()
        ).request({ url: docUrl, callSite: 'colorRegistry.releaseTest' }, CancellationToken.None);
        const content = (await asTextOrError(reqContext))!;

        const expression = /-\s*`([\w.]+)`: (.*)/g;

        let m: RegExpExecArray | null;
        const colorsInDoc = Object.create(null) as Record<string, ColorInfo>;
        let nColorsInDoc = 0;
        while ((m = expression.exec(content))) {
            colorsInDoc[m[1]] = { description: m[2], offset: m.index, length: m.length };
            nColorsInDoc++;
        }
        assert.ok(nColorsInDoc > 0, 'theme-color.md contains to color descriptions');

        const missing = Object.create(null) as Record<string, string>;
        const descriptionDiffs = Object.create(null) as Record<string, DescriptionDiff>;

        const themingRegistry = Registry.as<IColorRegistry>(Extensions.ColorContribution);
        for (const color of themingRegistry.getColors()) {
            if (!colorsInDoc[color.id]) {
                if (!color.deprecationMessage) {
                    missing[color.id] = getDescription(color);
                }
            } else {
                const docDescription = colorsInDoc[color.id].description;
                const specDescription = getDescription(color);
                if (docDescription !== specDescription) {
                    descriptionDiffs[color.id] = { docDescription, specDescription };
                }
                delete colorsInDoc[color.id];
            }
        }
        const colorsInExtensions = await getColorsFromExtension();
        for (const colorId in colorsInExtensions) {
            if (!colorsInDoc[colorId]) {
                missing[colorId] = colorsInExtensions[colorId];
            } else {
                delete colorsInDoc[colorId];
            }
        }
        for (const colorId of experimental) {
            if (missing[colorId]) {
                delete missing[colorId];
            }
            if (colorsInDoc[colorId]) {
                assert.fail(
                    `Color ${colorId} found in doc but marked experimental. Please remove from experimental list.`
                );
            }
        }
        const superfluousKeys = Object.keys(colorsInDoc);
        const undocumentedKeys = Object.keys(missing).map((k) => `\`${k}\`: ${missing[k]}`);

        let errorText = '';
        if (undocumentedKeys.length > 0) {
            errorText += `\n\nAdd the following colors:\n\n${undocumentedKeys.join('\n')}\n`;
        }
        if (superfluousKeys.length > 0) {
            errorText += `\nRemove the following colors:\n\n${superfluousKeys.join('\n')}\n`;
        }

        if (errorText.length > 0) {
            assert.fail(
                `\n\nOpen https://github.dev/microsoft/vscode-docs/blob/vnext/api/references/theme-color.md#50${errorText}`
            );
        }
    });
});

function getDescription(color: ColorContribution) {
    let specDescription = color.description;
    if (color.deprecationMessage) {
        specDescription = specDescription + ' ' + color.deprecationMessage;
    }
    return specDescription;
}

async function getColorsFromExtension(): Promise<{ [id: string]: string }> {
    const extPath = FileAccess.asFileUri('vs/../../extensions').fsPath;
    const extFolders = await pfs.Promises.readDirsInDir(extPath);
    const result = Object.create(null) as Record<string, string>;
    for (const folder of extFolders) {
        try {
            const packageJSON = JSON.parse(
                (await fs.promises.readFile(path.join(extPath, folder, 'package.json'))).toString()
            ) as { contributes?: { colors?: { id: string; description: string }[] } };
            const contributes = packageJSON.contributes;
            if (contributes) {
                const colors = contributes.colors;
                if (colors) {
                    for (const color of colors) {
                        const colorId = color.id;
                        if (colorId) {
                            result[colorId] = color.description;
                        }
                    }
                }
            }
        } catch {
            // ignore
        }
    }
    return result;
}
