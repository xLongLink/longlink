/* SPDX-License-Identifier: MIT */

import { LitElement } from '@/ui/base/lit.js';
import '@/ui/styles.css';

export abstract class EditorElement extends LitElement {
    protected override createRenderRoot() {
        return this;
    }
}
