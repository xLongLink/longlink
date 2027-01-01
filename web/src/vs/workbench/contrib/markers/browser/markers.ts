/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IView } from '@/vs/workbench/common/views.js';
import { MarkersViewMode } from '@/vs/workbench/contrib/markers/common/markers.js';
import { MarkerElement, ResourceMarkers } from '@/vs/workbench/contrib/markers/browser/markersModel.js';
import { MarkersFilters } from '@/vs/workbench/contrib/markers/browser/markersViewActions.js';

export interface IMarkersView extends IView {
    readonly filters: MarkersFilters;
    focusFilter(): void;
    clearFilterText(): void;
    getFilterStats(): { total: number; filtered: number };

    getFocusElement(): MarkerElement | undefined;
    getFocusedSelectedElements(): MarkerElement[] | null;
    getAllResourceMarkers(): ResourceMarkers[];

    collapseAll(): void;
    setMultiline(multiline: boolean): void;
    setViewMode(viewMode: MarkersViewMode): void;
}
