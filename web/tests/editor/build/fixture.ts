/* SPDX-License-Identifier: MIT */
import assert from 'node:assert/strict';

import type { RawSourceMap } from 'source-map';

export function parseSourceMap(text: string): RawSourceMap {
    const map: unknown = JSON.parse(text);
    assert.ok(map && typeof map === 'object');
    assert.ok('sources' in map && Array.isArray(map.sources));
    assert.ok('mappings' in map && typeof map.mappings === 'string');
    return map as RawSourceMap;
}
