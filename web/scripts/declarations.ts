import path from 'node:path';

import { generateDtsBundle } from 'dts-bundle-generator';
import iconImports from 'lucide-react/dynamicIconImports.mjs';
import * as ts from 'typescript';

if (import.meta.main) await Bun.write('build/types/frontend.d.ts', await declarations());

export async function declarations() {
    const entry = path.join(import.meta.dirname, '../src/views/index.ts');
    const configPath = path.join(import.meta.dirname, '../tsconfig.json');
    const { config, error } = ts.readConfigFile(configPath, ts.sys.readFile);
    if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'));
    const { fileNames, options } = ts.parseJsonConfigFileContent(
        { ...config, files: [entry], include: [] },
        ts.sys,
        path.dirname(configPath)
    );
    const program = ts.createProgram(fileNames, options);

    const files = program.getSourceFiles();
    const libraries = new Set<string>();
    for (const file of files) {
        const name = file.fileName.match(/^.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\//u)?.[1];
        if (name && name !== 'lucide-react') libraries.add(name);
    }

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

    const native = nativeDeclarations(bundle, files);
    const globals = await Bun.file(new URL('../../sdk/shared/frontend.globals.d.ts', import.meta.url)).text();
    const icons = Object.keys(iconImports)
        .map((name) => JSON.stringify(name))
        .join(' | ');
    const declarations = [globals.trimEnd(), `type IconName = ${icons};`, frontendAliases(program, entry)].join('\n\n');
    return `import * as NativeFrontend from './frontend';\n\n${native}\n\ndeclare global {\n${declarations.replaceAll(/^.+$/gmu, '    $&')}\n}\n`;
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

function interfaces(files: readonly ts.SourceFile[], suffix: string) {
    const file = files.find((source) => source.fileName.endsWith(suffix));
    if (!file) throw new Error(`Missing interface declarations: ${suffix}`);
    return new Set(file.statements.filter(ts.isInterfaceDeclaration).map((node) => node.name.text));
}

function nativeDeclarations(bundle: string, files: readonly ts.SourceFile[]) {
    const dom = interfaces(files, '/lib.dom.d.ts');
    const fallbacks = interfaces(files, '/@types/react/global.d.ts');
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
