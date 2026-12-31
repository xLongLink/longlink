/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

import { builtinLanguages } from '../../../src/vs/workbench/services/language/common/builtinLanguages.ts';
import { addVSWorkIcons, type Icon } from './vswork-icons.mts';

type Mapping = { extensions?: string[]; fileNames?: string[]; filenamePatterns?: string[] };
type Associations = Record<string, string>;

// list of languagesId not shipped with VSCode. The information is used to associate an icon with a language association
// Please try and keep this list in alphabetical order! Thank you.
const nonBuiltInLanguages: Record<string, Mapping> = {
    argdown: { extensions: ['ad', 'adown', 'argdown', 'argdn'] },
    bicep: { extensions: ['bicep'] },
    elixir: { extensions: ['ex'] },
    elm: { extensions: ['elm'] },
    erb: { extensions: ['erb', 'rhtml', 'html.erb'] },
    'github-issues': { extensions: ['github-issues'] },
    gradle: { extensions: ['gradle'] },
    godot: { extensions: ['gd', 'godot', 'tres', 'tscn'] },
    haml: { extensions: ['haml'] },
    haskell: { extensions: ['hs'] },
    haxe: { extensions: ['hx'] },
    jinja: { extensions: ['jinja'] },
    kotlin: { extensions: ['kt'] },
    mustache: { extensions: ['mustache', 'mst', 'mu', 'stache'] },
    nunjucks: { extensions: ['nunjucks', 'nunjs', 'nunj', 'nj', 'njk', 'tmpl', 'tpl'] },
    ocaml: { extensions: ['ml', 'mli', 'mll', 'mly', 'eliom', 'eliomi'] },
    puppet: { extensions: ['puppet'] },
    r: { extensions: ['r', 'rhistory', 'rprofile', 'rt'] },
    rescript: { extensions: ['res', 'resi'] },
    sass: { extensions: ['sass'] },
    stylus: { extensions: ['styl'] },
    terraform: { extensions: ['tf', 'tfvars', 'hcl'] },
    todo: { fileNames: ['todo'] },
    vala: { extensions: ['vala'] },
    vue: { extensions: ['vue'] }
};

// list of languagesId that inherit the icon from another language
const inheritIconFromLanguage: Associations = {
    jsonc: 'json',
    jsonl: 'json',
    postcss: 'css',
    'django-html': 'html',
    blade: 'php',
    prompt: 'markdown',
    instructions: 'markdown',
    chatagent: 'markdown',
    skill: 'markdown'
};

const root = path.resolve(import.meta.dirname, '../../../src/vs/workbench/services/themes/media/theme-seti');
const checkout = path.resolve(import.meta.dirname, '../../../../seti-ui');
const remote = process.argv.includes('--github');

async function download(url: string) {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(url + ': ' + response.status);
    }
    return response;
}

function dictionary<T = string>() {
    const result: Record<string, T> = {};
    Object.setPrototypeOf(result, null);
    return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function getLanguages(manifest: unknown): unknown[] {
    if (!isRecord(manifest) || !isRecord(manifest.contributes)) {
        return [];
    }
    const { languages } = manifest.contributes;
    return Array.isArray(languages) ? languages : [];
}

async function getLanguageMappings() {
    const mappings = dictionary<Mapping>();
    const languages: unknown[] = builtinLanguages.flatMap((group) => group.languages);
    for (const dir of await fs.readdir(path.resolve(import.meta.dirname, '../../../extensions'))) {
        const file = path.resolve(import.meta.dirname, '../../../extensions', dir, 'package.json');
        const content = await fs.readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') {
                throw error;
            }
        });
        if (!content) {
            continue;
        }
        languages.push(...getLanguages(JSON.parse(content)));
    }
    for (const language of languages) {
        if (!isRecord(language) || typeof language.id !== 'string' || !language.id) {
            continue;
        }
        const mapping = (mappings[language.id] ??= {});
        for (const key of ['extensions', 'fileNames', 'filenamePatterns'] as const) {
            const entries = language[key === 'fileNames' ? 'filenames' : key];
            if (entries) {
                if (!Array.isArray(entries) || !entries.every((entry: unknown) => typeof entry === 'string')) {
                    throw new Error(`Invalid ${key} for ${language.id}`);
                }
                const values = entries.map((value) => (key === 'extensions' ? value.slice(1) : value).toLowerCase());
                const existing = (mapping[key] ??= []);
                if (language.configuration) {
                    existing.unshift(...values);
                } else {
                    existing.push(...values);
                }
            }
        }
    }
    return Object.assign(mappings, nonBuiltInLanguages);
}

function darkenColor(color: string) {
    return color.replace(/[a-f\d]{2}/gi, (pair) =>
        Math.round(parseInt(pair, 16) * 0.9)
            .toString(16)
            .padStart(2, '0')
    );
}

async function getRevision() {
    let revision: unknown;
    if (remote) {
        const response = await download('https://api.github.com/repos/jesseweed/seti-ui/commits/master');
        const commit: unknown = await response.json();
        revision = isRecord(commit) ? commit.sha : undefined;
    } else {
        revision = execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    }
    if (typeof revision !== 'string' || !/^[a-f0-9]{40}$/.test(revision)) {
        throw new Error('Invalid Seti revision');
    }
    return revision;
}

const sha = await getRevision();

async function readStyle(file: string) {
    if (!remote) {
        return fs.readFile(path.join(checkout, 'styles', file));
    }
    const response = await download('https://raw.githubusercontent.com/jesseweed/seti-ui/' + sha + '/styles/' + file);
    return Buffer.from(await response.arrayBuffer());
}

const [font, glyphs, associations, colors, langMappings] = await Promise.all([
    readStyle('_fonts/seti/seti.woff'),
    readStyle('_fonts/seti.less'),
    readStyle('components/icons/mapping.less'),
    readStyle('ui-variables.less'),
    getLanguageMappings()
]);
const licensePath = path.resolve(import.meta.dirname, '../../../../../LICENSE.editor');
const license = await fs.readFile(licensePath, 'utf8');
const section = /^(seti-ui \S+ https:\/\/github\.com\/jesseweed\/seti-ui )[a-f0-9]{40}/m;
if (!section.test(license)) {
    throw new Error('Missing Seti commit in LICENSE');
}

const def2Content = dictionary();
const ext2Def = dictionary();
const fileName2Def = dictionary();
const def2ColorId = dictionary();
const colorId2Value = dictionary();
const lang2Def = dictionary();
const contents = dictionary();
for (const [, name, code] of glyphs.toString().matchAll(/@([\w-]+):\s*'(\\E[0-9A-F]+)';/g)) {
    contents[name] = code;
}
for (const [, name, color] of colors.toString().matchAll(/(@[\w-]+):\s*(#[0-9a-z]+)/g)) {
    colorId2Value[name] = color;
}
for (const match of associations
    .toString()
    .matchAll(/\.icon-(?:set|partial)\(['"]([\w-.+]+)['"],\s*['"]([\w-]+)['"],\s*(@[\w-]+)\)/g)) {
    const pattern = match[1];
    let def = '_' + match[2];
    const colorId = match[3];
    let storedColorId = def2ColorId[def];
    let i = 1;
    while (storedColorId && colorId !== storedColorId) {
        // different colors for the same def?
        def = `_${match[2]}_${i}`;
        storedColorId = def2ColorId[def];
        i++;
    }
    if (!def2ColorId[def]) {
        def2ColorId[def] = colorId;
        const glyph = contents[match[2]];
        if (!glyph) {
            throw new Error(
                'Missing Seti glyph: ' + match[2] + '. Rebuild seti-ui locally with npm run prepublishOnly.'
            );
        }
        def2Content[def] = glyph;
    }

    if (def === '_default') {
        continue; // no need to assign default color.
    }
    if (pattern[0] === '.') {
        ext2Def[pattern.slice(1).toLowerCase()] = def;
    } else {
        fileName2Def[pattern.toLowerCase()] = def;
    }
}

if (!def2Content._default || !Object.keys(colorId2Value).length || !font.length) {
    throw new Error('Incomplete Seti theme data');
}

for (const [lang, { extensions = [], fileNames = [], filenamePatterns = [] }] of Object.entries(langMappings)) {
    const names = [...fileNames];
    for (const pattern of filenamePatterns) {
        names.push(...Object.keys(fileName2Def).filter((name) => path.matchesGlob(name, pattern)));
    }
    const preferred =
        extensions.map((ext) => ext2Def[ext]).find(Boolean) ?? names.map((name) => fileName2Def[name]).find(Boolean);
    if (!preferred) {
        continue;
    }
    lang2Def[lang] = preferred;
    if (nonBuiltInLanguages[lang] || inheritIconFromLanguage[lang]) {
        continue;
    }
    for (const ext of extensions) {
        if (ext2Def[ext] === preferred || ext === 'properties') {
            delete ext2Def[ext];
        }
    }
    for (const name of names) {
        if (fileName2Def[name] === preferred) {
            delete fileName2Def[name];
        }
    }
}
for (const [lang, parent] of Object.entries(inheritIconFromLanguage)) {
    if (lang2Def[parent]) {
        lang2Def[lang] = lang2Def[parent];
    }
}

const iconDefinitions: Record<string, Icon> = {};
for (const def of Object.keys(def2Content).sort()) {
    const fontCharacter = def2Content[def];
    const fontColor = colorId2Value[def2ColorId[def]];
    if (fontColor) {
        iconDefinitions[def + '_light'] = { fontCharacter, fontColor: darkenColor(fontColor) };
    }
    iconDefinitions[def] = { fontCharacter, fontColor };
}

function getInvertSet(input: Associations) {
    const result: Associations = {};
    for (const assoc in input) {
        const invertDef = input[assoc] + '_light';
        if (iconDefinitions[invertDef]) {
            result[assoc] = invertDef;
        }
    }
    return result;
}

const res = {
    information_for_contributors: [
        'This file has been generated from data in https://github.com/jesseweed/seti-ui',
        '- icon definitions: https://github.com/jesseweed/seti-ui/blob/master/styles/_fonts/seti.less',
        '- icon colors: https://github.com/jesseweed/seti-ui/blob/master/styles/ui-variables.less',
        '- file associations: https://github.com/jesseweed/seti-ui/blob/master/styles/components/icons/mapping.less',
        'If you want to provide a fix or improvement, please create a pull request against the jesseweed/seti-ui repository.',
        'Once accepted there, we are happy to receive an update request.'
    ],
    fonts: [
        { id: 'seti', src: [{ path: './seti.woff', format: 'woff' }], weight: 'normal', style: 'normal', size: '150%' }
    ],
    iconDefinitions,
    file: '_default',
    fileExtensions: ext2Def,
    fileNames: fileName2Def,
    languageIds: lang2Def,
    light: {
        file: '_default_light',
        fileExtensions: getInvertSet(ext2Def),
        languageIds: getInvertSet(lang2Def),
        fileNames: getInvertSet(fileName2Def)
    },
    version: 'https://github.com/jesseweed/seti-ui/commit/' + sha
};

addVSWorkIcons(res);
await fs.writeFile(path.join(root, 'icons/seti.woff'), font);
await fs.writeFile(path.join(root, 'icons/vs-seti-icon-theme.json'), JSON.stringify(res, null, '\t'));
await fs.writeFile(
    licensePath,
    license.replace(section, (_, prefix: string) => prefix + sha)
);
console.log('Updated to jesseweed/seti-ui@' + sha.slice(0, 7));
