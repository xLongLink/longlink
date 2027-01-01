/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import os from 'os';
import path from 'path';

const root = path.resolve(import.meta.dirname, '../../../src/vs');
const apiDeclarations = path.join(root, 'workbench/api/vscode-dts');
const registry = path.join(root, 'platform/extensions/common/extensionsApiProposals.ts');

function getApiProposalName(filePath: string): string | undefined {
    return /vscode\.proposed\.(?<name>[a-zA-Z\d]+)\.d\.ts$/.exec(path.basename(filePath))?.groups?.name;
}

function generateApiProposalNames(eol: string): string {
    const proposals = new Set<string>();
    for (const filePath of fs.globSync('**/*.d.ts', { cwd: apiDeclarations })) {
        const proposalName = getApiProposalName(filePath);
        if (!proposalName) continue;
        fs.accessSync(path.join(apiDeclarations, filePath), fs.constants.R_OK);
        proposals.add(proposalName);
    }
    if (!proposals.size) throw new Error(`No API proposal declarations found in ${apiDeclarations}.`);
    return [
        '/*---------------------------------------------------------------------------------------------',
        ' *  Copyright (c) Microsoft Corporation. All rights reserved.',
        ' *  Licensed under the MIT License. See License.txt in the project root for license information.',
        ' *--------------------------------------------------------------------------------------------*/',
        '',
        '// THIS IS A GENERATED FILE. DO NOT EDIT DIRECTLY.',
        '',
        'const _allApiProposals = {',
        [...proposals].sort()
            .map((name) => {
                const url = `https://raw.githubusercontent.com/microsoft/vscode/main/src/vscode-dts/vscode.proposed.${name}.d.ts`;
                return `\t${name}: {${eol}\t\tproposal: '${url}',${eol}\t}`;
            })
            .join(`,${eol}`),
        '};',
        'export const allApiProposals = Object.freeze<{ [proposalName: string]: Readonly<{ proposal: string }> }>(_allApiProposals);',
        'export type ApiProposalName = keyof typeof _allApiProposals;',
        ''
    ].join(eol);
}

if (import.meta.main) {
    const existing = fs.existsSync(registry) ? fs.readFileSync(registry, 'utf8') : '';
    const contents = generateApiProposalNames(existing.match(/\r?\n/)?.[0] ?? os.EOL);
    if (contents !== existing) {
        if (process.argv.includes('--check')) {
            throw new Error('API proposal registry is out of date. Run "bun web/scripts/editor/platform/apiProposalNames.ts" from the repository root.');
        }
        fs.mkdirSync(path.dirname(registry), { recursive: true });
        fs.writeFileSync(registry, contents);
    }
}
