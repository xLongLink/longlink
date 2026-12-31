/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ModelOperations } from '@vscode/vscode-languagedetection';
import model from '@vscode/vscode-languagedetection/model/model.json';
import weights from '@vscode/vscode-languagedetection/model/group1-shard1of1.bin' with { type: 'file' };
import type { Reply } from './protocol';

let detector: ModelOperations | undefined;

export async function detect(sample: string): Promise<Reply> {
    detector ??= new ModelOperations({
        modelJsonLoaderFunc: async () => model,
        weightsLoaderFunc: async () => await Bun.file(weights).arrayBuffer()
    });
    const scores = await detector.runModel(sample);
    const result: string[] = [];
    if (!scores.length || scores[0].confidence < 0.2) return { result };
    let previous = 0;
    for (const { languageId, confidence } of scores) {
        let score = confidence;
        if (['js', 'html', 'json', 'ts', 'css', 'py', 'xml', 'php'].includes(languageId)) score += 0.05;
        if (['cpp', 'sh', 'java', 'cs', 'c'].includes(languageId)) score += 0.025;
        if (['bat', 'ini', 'makefile', 'sql', 'csv', 'toml'].includes(languageId)) score -= 0.5;
        if (previous - score >= 0.2) return { result };
        if (score < 0.2 || (previous && score === 0.2)) return { result: [] };
        result.push(languageId);
        previous = score;
    }
    return { result: [] };
}
