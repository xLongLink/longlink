/* SPDX-License-Identifier: MIT */

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { Position } from '@vswork/editor/common/core/position.js';
import { LocationLink } from '@vswork/editor/common/languages.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { ILanguageFeaturesService } from '@vswork/editor/common/services/languageFeatures.js';
import {
    getImplementationsAtPosition,
    getReferencesAtPosition
} from '@vswork/editor/contrib/gotoSymbol/browser/goToSymbol.js';
import { ReferencesModel } from '@vswork/editor/contrib/gotoSymbol/browser/referencesModel.js';

import { CallHierarchyDirection, CallHierarchyModel } from '@/vs/workbench/contrib/callHierarchy/common/callHierarchy.js';
import { TypeHierarchyDirection, TypeHierarchyModel } from '@/vs/workbench/contrib/typeHierarchy/common/typeHierarchy.js';
import { textMatches } from '@/vs/workbench/contrib/references/common/results.js';

export type SearchKind = 'references' | 'implementations' | CallHierarchyDirection | TypeHierarchyDirection;
export interface Query {
    readonly kind: SearchKind;
    readonly uri: URI;
    readonly position: Position;
}
export const titles = {
    references: localize('references', 'References'),
    implementations: localize('implementations', 'Implementations'),
    incomingCalls: localize('incoming', 'Incoming Calls'),
    outgoingCalls: localize('outgoing', 'Outgoing Calls'),
    supertypes: localize('super', 'Supertypes'),
    subtypes: localize('sub', 'Subtypes')
};

export async function search(
    features: ILanguageFeaturesService,
    model: ITextModel,
    { kind, position }: Query,
    token: CancellationToken,
    locations?: LocationLink[]
) {
    switch (kind) {
        case 'incomingCalls':
        case 'outgoingCalls':
            return CallHierarchyModel.create(model, position, token);
        case 'supertypes':
        case 'subtypes':
            return TypeHierarchyModel.create(model, position, token);
        case 'implementations':
            return new ReferencesModel(
                await getImplementationsAtPosition(features.implementationProvider, model, position, false, token),
                titles[kind]
            );
        case 'references': {
            if (locations) return new ReferencesModel([...locations], titles[kind]);
            if (features.referenceProvider.has(model)) {
                return new ReferencesModel(
                    await getReferencesAtPosition(features.referenceProvider, model, position, false, false, token),
                    titles[kind]
                );
            }
            return new ReferencesModel(textMatches(model, position), localize('text', 'Text matches in current file'));
        }
    }
}
