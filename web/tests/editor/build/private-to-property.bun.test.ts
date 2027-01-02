/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { suite, test } from 'node:test';
import { Script } from 'node:vm';

import { convertPrivateFields } from '@web/scripts/editor/workbench/private-to-property.ts';

function runTransformed(code: string): unknown {
    return new Script(`(function () {\n${code}\n})()`).runInNewContext();
}

suite('convertPrivateFields', () => {
    test('no # characters — quick bail-out', () => {
        const result = convertPrivateFields('const x = 1; function foo() { return x; }', 'test.js');
        assert.strictEqual(result.code, 'const x = 1; function foo() { return x; }');
        assert.strictEqual(result.editCount, 0);
        assert.strictEqual(result.classCount, 0);
        assert.strictEqual(result.fieldCount, 0);
    });

    test('class without private fields — identity', () => {
        const code = 'class Plain { x = 1; get() { return this.x; } }';
        const result = convertPrivateFields(code, 'test.js');
        assert.strictEqual(result.code, code);
        assert.strictEqual(result.editCount, 0);
    });

    test('basic private field', () => {
        const code = 'class Foo { #x = 1; get() { return this.#x; } }';
        const result = convertPrivateFields(code, 'test.js');
        assert.ok(!result.code.includes('#x'), 'should not contain #x');
        assert.ok(result.code.includes('$a'), 'should contain replacement $a');
        assert.strictEqual(result.classCount, 1);
        assert.strictEqual(result.fieldCount, 1);
        assert.strictEqual(result.editCount, 2);
    });

    test('multiple private fields in one class', () => {
        const code = 'class Foo { #x = 1; #y = 2; get() { return this.#x + this.#y; } }';
        const result = convertPrivateFields(code, 'test.js');
        assert.ok(!result.code.includes('#x'));
        assert.ok(!result.code.includes('#y'));
        assert.strictEqual(result.fieldCount, 2);
        assert.strictEqual(result.editCount, 4);
    });

    test('inheritance — same private name in parent and child get different replacements', () => {
        const code = [
            'class Parent { #a = 1; getA() { return this.#a; } }',
            'class Child extends Parent { #a = 2; getChildA() { return this.#a; } }'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        assert.ok(!result.code.includes('#a'));
        assert.ok(result.code.includes('$a'), 'Parent should get $a');
        assert.ok(result.code.includes('$b'), 'Child should get $b');
    });

    test('static private field — no clash with inherited public property', () => {
        const code = [
            'class MyError extends Error {',
            '  static #name = "MyError";',
            '  check(data) { return data.name !== MyError.#name; }',
            '}'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        assert.ok(!result.code.includes('#name'));
        assert.ok(result.code.includes('$a'));
        assert.ok(result.code.includes('data.name'), 'public property should be preserved');
    });

    test('private method', () => {
        const code = [
            'class Bar {',
            '  #normalize(s) { return s.toLowerCase(); }',
            '  process(s) { return this.#normalize(s); }',
            '}'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        assert.ok(!result.code.includes('#normalize'));
        assert.strictEqual(result.fieldCount, 1);
    });

    test('getter/setter pair', () => {
        const code = [
            'class WithAccessors {',
            '  #_val;',
            '  get #val() { return this.#_val; }',
            '  set #val(v) { this.#_val = v; }',
            '  init() { this.#val = 42; }',
            '}'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        assert.ok(!result.code.includes('#_val'));
        assert.ok(!result.code.includes('#val'));
        assert.strictEqual(result.fieldCount, 2);
    });

    test('nested classes — separate scopes', () => {
        const code = [
            'class Outer {',
            '  #x = 1;',
            '  method() {',
            '    class Inner {',
            '      #y = 2;',
            '      foo() { return this.#y; }',
            '    }',
            '    return this.#x;',
            '  }',
            '}'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        assert.ok(!result.code.includes('#x'));
        assert.ok(!result.code.includes('#y'));
        assert.strictEqual(result.classCount, 2);
    });

    test('nested class accessing outer private field', () => {
        const code = [
            'class Outer {',
            '  #x = 1;',
            '  method() {',
            '    class Inner {',
            '      foo(o) { return o.#x; }',
            '    }',
            '    return this.#x;',
            '  }',
            '}'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        assert.ok(!result.code.includes('#x'));
        const matches = result.code.match(/\$a/g);
        assert.strictEqual(matches?.length, 3, 'decl + this.#x + o.#x = 3');
    });

    test('nested classes — same private name get different replacements', () => {
        const code = [
            'class Outer {',
            '  #x = 1;',
            '  m() {',
            '    class Inner {',
            '      #x = 2;',
            '      f() { return this.#x; }',
            '    }',
            '    return this.#x;',
            '  }',
            '}'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        assert.ok(!result.code.includes('#x'));
        assert.ok(result.code.includes('$a'), 'Outer.#x → $a');
        assert.ok(result.code.includes('$b'), 'Inner.#x → $b');
    });

    test('unrelated classes with same private name', () => {
        const code = [
            'class A { #data = 1; get() { return this.#data; } }',
            'class B { #data = 2; get() { return this.#data; } }'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        assert.ok(!result.code.includes('#data'));
        assert.ok(result.code.includes('$a'));
        assert.ok(result.code.includes('$b'));
    });

    test('cross-instance access', () => {
        const code = [
            'class Foo {',
            '  #secret = 42;',
            '  equals(other) { return this.#secret === other.#secret; }',
            '}'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        assert.ok(!result.code.includes('#secret'));
        const matches = result.code.match(/\$a/g);
        assert.strictEqual(matches?.length, 3);
    });

    test('string containing # is not modified', () => {
        const code = [
            'class Foo {',
            '  #x = 1;',
            '  label = "use #x for private";',
            '  get() { return this.#x; }',
            '}'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        assert.ok(result.code.includes('"use #x for private"'), 'string preserved');
        assert.ok(!result.code.includes('this.#x'), 'usage replaced');
    });

    test('#field in expr — brand check uses quoted string', () => {
        const code = 'class Foo { #brand; static check(x) { if (#brand in x) return true; } }';
        const result = convertPrivateFields(code, 'test.js');
        assert.ok(!result.code.includes('#brand'));
        assert.ok(result.code.includes("'$a' in x"), 'quoted string for in-check');
    });

    test('string #brand in obj is not treated as private field', () => {
        const code = 'class Foo { #brand = true; isFoo(obj) { return "#brand" in obj; } }';
        const result = convertPrivateFields(code, 'test.js');
        assert.ok(result.code.includes('"#brand" in obj'), 'string literal preserved');
    });

    test('transformed code is valid JavaScript', () => {
        const code = [
            'class Base { #id = 0; getId() { return this.#id; } }',
            'class Derived extends Base { #name; constructor(n) { super(); this.#name = n; } getName() { return this.#name; } }'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        assert.doesNotThrow(() => new Script(result.code));
    });

    test('transformed code executes correctly', () => {
        const code = [
            'class Counter {',
            '  #count = 0;',
            '  increment() { this.#count++; }',
            '  get value() { return this.#count; }',
            '}',
            'const c = new Counter();',
            'c.increment(); c.increment(); c.increment();',
            'return c.value;'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        assert.strictEqual(runTransformed(result.code), 3);
    });

    test('transformed code executes correctly with inheritance', () => {
        const code = [
            'class Animal {',
            '  #sound;',
            '  constructor(s) { this.#sound = s; }',
            '  speak() { return this.#sound; }',
            '}',
            'class Dog extends Animal {',
            '  #tricks = [];',
            '  constructor() { super("woof"); }',
            '  learn(trick) { this.#tricks.push(trick); }',
            '  show() { return this.#tricks.join(","); }',
            '}',
            'const d = new Dog();',
            'd.learn("sit"); d.learn("shake");',
            'return d.speak() + ":" + d.show();'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        assert.strictEqual(runTransformed(result.code), 'woof:sit,shake');
    });

    suite('name generation', () => {
        test('generates $a through $Z for 52 fields', () => {
            const fields = [];
            const usages = [];
            for (let i = 0; i < 52; i++) {
                fields.push(`#f${i};`);
                usages.push(`this.#f${i}`);
            }
            const code = `class Big { ${fields.join(' ')} get() { return ${usages.join(' + ')}; } }`;
            const result = convertPrivateFields(code, 'test.js');
            assert.ok(result.code.includes('$a'));
            assert.ok(result.code.includes('$Z'));
            assert.strictEqual(result.fieldCount, 52);
        });

        test('wraps to $aa after $Z', () => {
            const fields = [];
            const usages = [];
            for (let i = 0; i < 53; i++) {
                fields.push(`#f${i};`);
                usages.push(`this.#f${i}`);
            }
            const code = `class Big { ${fields.join(' ')} get() { return ${usages.join(' + ')}; } }`;
            const result = convertPrivateFields(code, 'test.js');
            assert.ok(result.code.includes('$aa'));
        });
    });

    test('async private method — replacement must not merge with async keyword', async () => {
        // In minified output, there is no space between `async` and `#method`:
        //   class Foo{async#run(){await Promise.resolve(1)}}
        // Replacing `#run` with `$a` naively produces `async$a()` which is a
        // single identifier, not `async $a()`. The `await` inside then becomes
        // invalid because the method is no longer async.
        const code = 'class Foo{async#run(){return await Promise.resolve(1)}call(){return this.#run()}}';
        const result = convertPrivateFields(code, 'test.js');
        assert.ok(!result.code.includes('#run'), 'should replace #run');
        // The replacement must NOT fuse with `async` into a single token
        assert.doesNotThrow(() => new Script(result.code), 'transformed code must be valid JS');
        // Verify it actually executes (the async method should still work)
        const val = await runTransformed(`${result.code}\nreturn new Foo().call();`);
        assert.strictEqual(val, 1);
    });

    test('async private method — space inserted in declaration and not in usage', () => {
        // More readable version: ensure that `async #method()` becomes
        // `async $a()` (with space), while `this.#method()` becomes
        // `this.$a()` (no extra space needed since `.` separates tokens).
        const code = [
            'class Foo {',
            '  async #doWork() { return await 42; }',
            '  run() { return this.#doWork(); }',
            '}'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        assert.ok(!result.code.includes('#doWork'), 'should replace #doWork');
        assert.doesNotThrow(() => new Script(result.code), 'transformed code must be valid JS');
    });

    test('static async private method — no token fusion', async () => {
        const code = 'class Foo{static async#init(){return await Promise.resolve(1)}static go(){return Foo.#init()}}';
        const result = convertPrivateFields(code, 'test.js');
        assert.doesNotThrow(
            () => new Script(result.code),
            'static async private method must produce valid JS, got:\n' + result.code
        );
        const value = await runTransformed(`${result.code}\nreturn Foo.go();`);
        assert.strictEqual(value, 1);
    });

    test('heritage clause — extends expression resolves outer private field, not inner', () => {
        const code = [
            'class Outer {',
            '  #x = "outer";',
            '  method() {',
            '    return class extends (this.#x, Object) {',
            '      #x = "inner";',
            '    };',
            '  }',
            '}'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        // Outer.#x → $a (first class scanned), Inner.#x → $b (second)
        // this.#x in the extends clause lexically refers to Outer.#x,
        // so it must become this.$a, NOT this.$b
        assert.ok(
            result.code.includes('this.$a, Object'),
            'heritage clause should reference outer replacement ($a), got:\n' + result.code
        );
    });

    test('heritage clause runtime — extends uses correct outer private field', () => {
        const code = [
            'class Base { }',
            'class Outer {',
            '  #Base = Base;',
            '  createInner() {',
            '    return class extends this.#Base {',
            '      #Base = null;',
            '    };',
            '  }',
            '}',
            'const o = new Outer();',
            'const Inner = o.createInner();',
            'const inst = new Inner();',
            'return inst instanceof Base;'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        // With the bug, this.#Base in extends resolves to Inner's replacement
        // ($b) instead of Outer's ($a). Since the Outer instance has no $b
        // property, `class extends undefined` throws TypeError.
        assert.strictEqual(
            runTransformed(result.code),
            true,
            'inner class should extend Base via outer private field, code:\n' + result.code
        );
    });

    test('generated name must not collide with existing public property', () => {
        const code = [
            'class Foo {',
            '  $a = "public";',
            '  #x = "private";',
            '  getPublic() { return this.$a; }',
            '  getPrivate() { return this.#x; }',
            '}'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        // #x must not be renamed to $a since the class already has a public $a
        const fieldDecls = result.code.match(/\$a\s*=/g);
        assert.ok(
            !fieldDecls || fieldDecls.length <= 1,
            'should not produce duplicate $a property declarations, got:\n' + result.code
        );
    });

    test('collision with existing property — runtime correctness', () => {
        const code = [
            'class Foo {',
            '  $a = "public";',
            '  #x = "private";',
            '  getPublic() { return this.$a; }',
            '  getPrivate() { return this.#x; }',
            '}',
            'const f = new Foo();',
            'return f.getPublic() + "," + f.getPrivate();'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        // Original: getPublic() → "public", getPrivate() → "private"
        // With the bug: both return "private" because $a overwrites $a
        assert.strictEqual(
            runTransformed(result.code),
            'public,private',
            'public and private properties must remain distinct, code:\n' + result.code
        );
    });

    test('collision avoidance — string-literal public property name', () => {
        const code = [
            'class Foo {',
            '  \'$a\' = "public";',
            '  #x = "private";',
            "  getPublic() { return this['$a']; }",
            '  getPrivate() { return this.#x; }',
            '}',
            'const f = new Foo();',
            'return f.getPublic() + "," + f.getPrivate();'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        assert.strictEqual(
            runTransformed(result.code),
            'public,private',
            'string-literal public property must not collide, code:\n' + result.code
        );
    });

    test('collision avoidance — computed string-literal public property name', () => {
        const code = [
            'class Foo {',
            '  [\'$a\'] = "public";',
            '  #x = "private";',
            "  getPublic() { return this['$a']; }",
            '  getPrivate() { return this.#x; }',
            '}',
            'const f = new Foo();',
            'return f.getPublic() + "," + f.getPrivate();'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        assert.strictEqual(
            runTransformed(result.code),
            'public,private',
            'computed string-literal public property must not collide, code:\n' + result.code
        );
    });

    test('brand check in heritage clause resolves to outer scope', () => {
        const code = [
            'class Outer {',
            '  #brand;',
            '  createChecked(obj) {',
            '    return class extends (#brand in obj ? Object : Object) {',
            '      #brand;',
            '    };',
            '  }',
            '}'
        ].join('\n');
        const result = convertPrivateFields(code, 'test.js');
        // #brand in the extends clause should resolve to Outer.#brand ($a),
        // not Inner.#brand ($b)
        assert.ok(
            result.code.includes("'$a' in obj"),
            'brand check in heritage clause should use outer replacement, got:\n' + result.code
        );
    });
});
