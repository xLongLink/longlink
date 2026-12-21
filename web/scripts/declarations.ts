import path from 'node:path';
import * as ts from 'typescript';
import { readFile } from 'node:fs/promises';
import { generateDtsBundle } from 'dts-bundle-generator';
import iconImports from 'lucide-react/dynamicIconImports.mjs';

export async function declarations() {
    const entry = path.join(import.meta.dirname, 'frontend.ts');
    const configPath = path.join(import.meta.dirname, '../tsconfig.json');
    const config = ts.readConfigFile(configPath, (file) => ts.sys.readFile(file));
    const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, path.dirname(configPath));
    const program = ts.createProgram([entry], options);

    const bundle = frontendBundle(entry, configPath, program);
    const native = nativeDeclarations(bundle, program);
    const aliases = frontendAliases(program, entry);
    const globalDeclarations = await frontendGlobals(aliases);
    return `import * as NativeFrontend from './frontend';\n\n${native}\n\ndeclare global {\n${globalDeclarations.replaceAll(/^.+$/gmu, '    $&')}\n}\n`;
}

async function frontendGlobals(aliases: string) {
    const globals = await readFile(path.join(import.meta.dirname, 'frontend.globals.d.ts'), 'utf8');
    const icons = Object.keys(iconImports)
        .map((name) => JSON.stringify(name))
        .join(' | ');
    return `${globals.trimEnd().replaceAll(/^declare /gmu, '')}\n\ntype IconName = ${icons};\n\n${aliases}`;
}

function frontendAliases(program: ts.Program, entry: string) {
    const checker = program.getTypeChecker();
    const source = program.getSourceFile(entry);
    const symbol = source && checker.getSymbolAtLocation(source);
    if (!symbol) throw new Error('Frontend declaration entry could not be resolved.');
    const exports = checker.getExportsOfModule(symbol);

    return exports
        .map(({ name }) => name)
        .filter((name) => !['Image', 'Text', 'Map', 'FrontendElement'].includes(name))
        .toSorted()
        .map((name) => `export import ${name} = NativeFrontend.${name};`)
        .join('\n');
}

function frontendBundle(entry: string, configPath: string, program: ts.Program) {
    const libraries = collectLibraries(program);

    const [bundle] = generateDtsBundle(
        [
            {
                filePath: entry,
                libraries: { inlinedLibraries: [...libraries], allowedTypesLibraries: [] },
                output: { noBanner: true, umdModuleName: 'NativeFrontend', exportReferencedTypes: false }
            }
        ],
        { preferredConfigPath: configPath }
    );
    if (!bundle) throw new Error('Frontend declaration bundle is empty.');

    return bundle;
}

function nativeDeclarations(bundle: string, program: ts.Program) {
    const dom = new Set(
        program
            .getSourceFiles()
            .filter((file) => file.hasNoDefaultLib && file.fileName.endsWith('/lib.dom.d.ts'))
            .flatMap((file) => file.statements.filter(ts.isInterfaceDeclaration).map((node) => node.name.text))
    );
    const reactDom = program.getSourceFiles().find((file) => file.fileName.endsWith('/@types/react/global.d.ts'));
    if (!reactDom) throw new Error('React DOM fallback declarations could not be resolved.');
    const fallbacks = new Set(reactDom.statements.filter(ts.isInterfaceDeclaration).map((node) => node.name.text));
    const nativeFile = ts.createSourceFile('frontend.native.d.ts', bundle, ts.ScriptTarget.Latest, true);
    const statements = nativeFile.statements.filter((node) => {
        if (ts.isImportDeclaration(node)) {
            if (
                ts.isStringLiteral(node.moduleSpecifier) &&
                node.moduleSpecifier.text === 'lucide-react/dynamic' &&
                node.importClause?.namedBindings?.getText() === '{ IconName }'
            )
                return false;
            throw new Error(`Unbundled SDK dependency: ${node.getText()}`);
        }
        return !(
            ts.isInterfaceDeclaration(node) &&
            node.members.length === 0 &&
            dom.has(node.name.text) &&
            fallbacks.has(node.name.text)
        );
    });
    return statements
        .map((node) => node.getFullText(nativeFile))
        .join('')
        .replaceAll(/[ \t]+$/gmu, '')
        .trim();
}

function collectLibraries(program: ts.Program) {
    const libraries = new Set<string>();
    for (const file of program.getSourceFiles()) {
        const name = file.fileName.split('/node_modules/').at(-1);
        if (name !== undefined && name !== '' && name !== file.fileName) {
            const pkg = name
                .split('/')
                .slice(0, name.startsWith('@') ? 2 : 1)
                .join('/');
            if (pkg !== 'lucide-react') libraries.add(pkg);
        }
    }

    return libraries;
}
