import { expect, test } from 'bun:test';
import { DisposableStore } from '@/base/common/lifecycle';
import { FindWidgetSearchHistory } from '@/editor/contrib/find/browser/findWidgetSearchHistory';
import { ReplaceWidgetHistory } from '@/editor/contrib/find/browser/replaceWidgetHistory';
import { InMemoryStorageService, StorageScope, StorageTarget } from '@/platform/storage/common/storage';

for (const [History, key] of [
    [FindWidgetSearchHistory, 'workbench.find.history'],
    [ReplaceWidgetHistory, 'workbench.replace.history']
] as const) {
    test(`${key} shares ordered changes within one storage service`, () => {
        const disposables = new DisposableStore();
        try {
            const storage = disposables.add(new InMemoryStorageService());
            const other = disposables.add(new InMemoryStorageService());
            storage.store(key, '["one","two"]', StorageScope.WORKSPACE, StorageTarget.USER);
            const editor = History.getOrCreate(storage);
            const notebook = History.getOrCreate(storage);
            const isolated = History.getOrCreate(other);
            const changes: string[][] = [];
            disposables.add(notebook.onDidChange((values) => changes.push(values)));

            editor.delete('one');
            editor.add('one');
            isolated.add('other');

            expect(changes).toEqual([
                ['two'],
                ['two', 'one']
            ]);
            expect(storage.get(key, StorageScope.WORKSPACE)).toBe('["two","one"]');
            expect(other.get(key, StorageScope.WORKSPACE)).toBe('["other"]');
            expect(notebook.has('other')).toBe(false);
        } finally {
            disposables.dispose();
        }
    });
}

test('find and replace keep separate histories on the same service', () => {
    const storage = new InMemoryStorageService();
    try {
        const find = FindWidgetSearchHistory.getOrCreate(storage);
        const replace = ReplaceWidgetHistory.getOrCreate(storage);

        find.add('needle');
        replace.replace(['first', 'second', 'first']);
        find.clear();

        expect(storage.get('workbench.find.history', StorageScope.WORKSPACE)).toBe('[]');
        expect(storage.get('workbench.replace.history', StorageScope.WORKSPACE)).toBe('["first","second"]');
        expect(replace.has('first')).toBe(true);
    } finally {
        storage.dispose();
    }
});
