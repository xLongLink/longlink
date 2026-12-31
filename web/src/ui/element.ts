/* SPDX-License-Identifier: MIT */

import { LitElement } from '@vswork/core/browser/lit.js';
import './styles.css';

export abstract class EditorElement extends LitElement {
    protected override createRenderRoot() {
        return this;
    }
}
