import type { FilterNode, FilterQuery } from '@xlonglink/core/ui';

function isJsonValue(value: unknown, depth: number, budget: { remaining: number }): boolean {
    if (depth > 16) return false;
    budget.remaining -= 1;
    if (budget.remaining < 0) return false;
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
    if (typeof value === 'number') return Number.isFinite(value);
    if (Array.isArray(value)) {
        const items: unknown[] = value;
        return [...items].every((item) => isJsonValue(item, depth + 1, budget));
    }
    if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return false;
    return Object.values(value).every((item) => isJsonValue(item, depth + 1, budget));
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
}

function isFilterNode(node: unknown, depth: number, ids: Set<string>): node is FilterNode {
    if (depth > 8 || ids.size >= 128 || !isRecord(node)) return false;
    const allowed =
        node.type === 'group'
            ? ['id', 'type', 'combinator', 'rules']
            : ['id', 'type', 'path', 'operator', 'value', 'negated'];
    if (!Object.keys(node).every((key) => allowed.includes(key))) return false;
    if (typeof node.id !== 'string' || !node.id || node.id.length > 256 || ids.has(node.id)) return false;
    ids.add(node.id);
    if (node.type === 'group') {
        return (
            (node.combinator === 'and' || node.combinator === 'or') &&
            Array.isArray(node.rules) &&
            node.rules.every((rule) => isFilterNode(rule, depth + 1, ids))
        );
    }
    return isFilterRule(node);
}

function isFilterRule(node: Record<string, unknown>) {
    return (
        node.type === 'rule' &&
        Array.isArray(node.path) &&
        node.path.length <= 16 &&
        node.path.every((part) => typeof part === 'string' && part.length <= 256) &&
        typeof node.operator === 'string' &&
        node.operator.length <= 256 &&
        (node.negated === undefined || typeof node.negated === 'boolean') &&
        (node.value === undefined || isJsonValue(node.value, 0, { remaining: 1024 }))
    );
}

export function parseFilterQuery(value: string | null): FilterQuery | null {
    if (value === null || value.length > 8192) return null;
    try {
        const query: unknown = JSON.parse(value);
        if (!isFilterNode(query, 0, new Set()) || query.type !== 'group') return null;
        return query;
    } catch {
        return null;
    }
}

export function serializeFilterQuery(query: FilterQuery): string | null {
    if (!isFilterNode(query, 0, new Set())) return null;
    try {
        const serialized = JSON.stringify(query);
        return serialized.length <= 8192 ? serialized : null;
    } catch {
        return null;
    }
}
