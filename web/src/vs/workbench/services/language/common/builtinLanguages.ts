/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ILanguageExtensionPoint } from '@vswork/editor/common/languages/language.js';

import type { ITMSyntaxExtensionPoint } from '@/vs/workbench/services/textMate/common/TMGrammars.js';

interface BuiltinLanguage {
    folder: string;
    languages: (Omit<ILanguageExtensionPoint, 'configuration' | 'icon'> & { configuration?: string })[];
    grammars: ITMSyntaxExtensionPoint[];
    semanticTokenScopes?: { language: string; scopes: Record<string, string[]> }[];
    configurationDefaults?: Record<string, unknown>;
}

export const builtinLanguages: BuiltinLanguage[] = [
    {
        folder: 'css',
        languages: [
            {
                id: 'css',
                aliases: ['CSS', 'css'],
                extensions: ['.css'],
                mimetypes: ['text/css'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [
            {
                language: 'css',
                scopeName: 'source.css',
                path: './syntaxes/css.tmLanguage.json',
                tokenTypes: { 'meta.function.url string.quoted': 'other' }
            }
        ]
    },
    {
        folder: 'dart',
        languages: [
            { id: 'dart', extensions: ['.dart'], aliases: ['Dart'], configuration: './language-configuration.json' }
        ],
        grammars: [{ language: 'dart', scopeName: 'source.dart', path: './syntaxes/dart.tmLanguage.json' }]
    },
    {
        folder: 'diff',
        languages: [
            {
                id: 'diff',
                aliases: ['Diff', 'diff'],
                extensions: ['.diff', '.patch', '.rej'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [{ language: 'diff', scopeName: 'source.diff', path: './syntaxes/diff.tmLanguage.json' }]
    },
    {
        folder: 'dotenv',
        languages: [
            {
                id: 'dotenv',
                extensions: ['.env'],
                filenames: ['.env', '.flaskenv', 'user-dirs.dirs'],
                filenamePatterns: ['.env.*'],
                aliases: ['Dotenv'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [{ language: 'dotenv', scopeName: 'source.dotenv', path: './syntaxes/dotenv.tmLanguage.json' }]
    },
    {
        folder: 'hlsl',
        languages: [
            {
                id: 'hlsl',
                extensions: ['.hlsl', '.hlsli', '.fx', '.fxh', '.vsh', '.psh', '.cginc', '.compute'],
                aliases: ['HLSL', 'hlsl'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [{ language: 'hlsl', path: './syntaxes/hlsl.tmLanguage.json', scopeName: 'source.hlsl' }]
    },
    {
        folder: 'ini',
        languages: [
            {
                id: 'ini',
                extensions: ['.ini'],
                aliases: ['Ini', 'ini'],
                configuration: './ini.language-configuration.json'
            },
            {
                id: 'properties',
                extensions: [
                    '.conf',
                    '.properties',
                    '.cfg',
                    '.directory',
                    '.gitattributes',
                    '.gitconfig',
                    '.gitmodules',
                    '.editorconfig',
                    '.repo'
                ],
                filenames: ['gitconfig'],
                filenamePatterns: ['**/.config/git/config', '**/.git/config'],
                aliases: ['Properties', 'properties'],
                configuration: './properties.language-configuration.json'
            }
        ],
        grammars: [
            { language: 'ini', scopeName: 'source.ini', path: './syntaxes/ini.tmLanguage.json' },
            { language: 'properties', scopeName: 'source.ini', path: './syntaxes/ini.tmLanguage.json' }
        ]
    },
    {
        folder: 'json',
        languages: [
            {
                id: 'json',
                aliases: ['JSON', 'json'],
                extensions: [
                    '.json',
                    '.bowerrc',
                    '.jscsrc',
                    '.webmanifest',
                    '.js.map',
                    '.css.map',
                    '.ts.map',
                    '.har',
                    '.jslintrc',
                    '.jsonld',
                    '.geojson',
                    '.ipynb',
                    '.vuerc'
                ],
                filenames: ['composer.lock', '.watchmanconfig'],
                mimetypes: ['application/json', 'application/manifest+json'],
                configuration: './language-configuration.json'
            },
            {
                id: 'jsonc',
                aliases: ['JSON with Comments'],
                extensions: [
                    '.jsonc',
                    '.eslintrc',
                    '.eslintrc.json',
                    '.jsfmtrc',
                    '.jshintrc',
                    '.swcrc',
                    '.hintrc',
                    '.babelrc',
                    '.toolset.jsonc'
                ],
                filenames: ['babel.config.json', 'bun.lock', '.babelrc.json', '.ember-cli', 'typedoc.json'],
                filenamePatterns: ['**/.github/hooks/*.json'],
                configuration: './language-configuration.json'
            },
            {
                id: 'jsonl',
                aliases: ['JSON Lines'],
                extensions: ['.jsonl', '.ndjson'],
                filenames: [],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [
            { language: 'json', scopeName: 'source.json', path: './syntaxes/JSON.tmLanguage.json' },
            { language: 'jsonc', scopeName: 'source.json.comments', path: './syntaxes/JSONC.tmLanguage.json' },
            { language: 'jsonl', scopeName: 'source.json.lines', path: './syntaxes/JSONL.tmLanguage.json' }
        ]
    },
    {
        folder: 'latex',
        languages: [
            {
                id: 'tex',
                aliases: ['TeX', 'tex'],
                extensions: ['.sty', '.cls', '.bbx', '.cbx'],
                configuration: 'latex-language-configuration.json'
            },
            {
                id: 'latex',
                aliases: ['LaTeX', 'latex'],
                extensions: ['.tex', '.ltx', '.ctx'],
                configuration: 'latex-language-configuration.json'
            },
            { id: 'bibtex', aliases: ['BibTeX', 'bibtex'], extensions: ['.bib'] },
            { id: 'cpp_embedded_latex', configuration: 'latex-cpp-embedded-language-configuration.json', aliases: [] },
            {
                id: 'markdown_latex_combined',
                configuration: 'markdown-latex-combined-language-configuration.json',
                aliases: []
            }
        ],
        grammars: [
            {
                language: 'tex',
                scopeName: 'text.tex',
                path: './syntaxes/TeX.tmLanguage.json',
                unbalancedBracketScopes: ['keyword.control.ifnextchar.tex', 'punctuation.math.operator.tex']
            },
            {
                language: 'latex',
                scopeName: 'text.tex.latex',
                path: './syntaxes/LaTeX.tmLanguage.json',
                unbalancedBracketScopes: ['keyword.control.ifnextchar.tex', 'punctuation.math.operator.tex'],
                embeddedLanguages: {
                    'source.cpp': 'cpp_embedded_latex',
                    'source.css': 'css',
                    'text.html': 'html',
                    'source.java': 'java',
                    'source.js': 'javascript',
                    'source.julia': 'julia',
                    'source.lua': 'lua',
                    'source.python': 'python',
                    'source.ruby': 'ruby',
                    'source.ts': 'typescript',
                    'text.xml': 'xml',
                    'source.yaml': 'yaml',
                    'meta.embedded.markdown_latex_combined': 'markdown_latex_combined'
                }
            },
            { language: 'bibtex', scopeName: 'text.bibtex', path: './syntaxes/Bibtex.tmLanguage.json' },
            {
                language: 'markdown_latex_combined',
                scopeName: 'text.tex.markdown_latex_combined',
                path: './syntaxes/markdown-latex-combined.tmLanguage.json'
            },
            {
                language: 'cpp_embedded_latex',
                scopeName: 'source.cpp.embedded.latex',
                path: './syntaxes/cpp-grammar-bailout.tmLanguage.json'
            }
        ]
    },
    {
        folder: 'log',
        languages: [{ id: 'log', extensions: ['.log', '*.log.?'], aliases: ['Log'] }],
        grammars: [{ language: 'log', scopeName: 'text.log', path: './syntaxes/log.tmLanguage.json' }]
    },
    {
        folder: 'lua',
        languages: [
            { id: 'lua', extensions: ['.lua'], aliases: ['Lua', 'lua'], configuration: './language-configuration.json' }
        ],
        grammars: [
            {
                language: 'lua',
                scopeName: 'source.lua',
                path: './syntaxes/lua.tmLanguage.json',
                tokenTypes: { 'comment.line.double-dash.doc.lua': 'other' }
            }
        ]
    },
    {
        folder: 'objective-c',
        languages: [
            {
                id: 'objective-c',
                extensions: ['.m'],
                aliases: ['Objective-C'],
                configuration: './language-configuration.json'
            },
            {
                id: 'objective-cpp',
                extensions: ['.mm'],
                aliases: ['Objective-C++'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [
            { language: 'objective-c', scopeName: 'source.objc', path: './syntaxes/objective-c.tmLanguage.json' },
            { language: 'objective-cpp', scopeName: 'source.objcpp', path: './syntaxes/objective-c++.tmLanguage.json' }
        ]
    },
    {
        folder: 'perl',
        languages: [
            {
                id: 'perl',
                aliases: ['Perl', 'perl'],
                extensions: ['.pl', '.pm', '.pod', '.t', '.PL', '.psgi'],
                firstLine: '^#!.*\\bperl\\b',
                configuration: './perl.language-configuration.json'
            },
            {
                id: 'raku',
                aliases: ['Raku', 'Perl6', 'perl6'],
                extensions: ['.raku', '.rakumod', '.rakutest', '.rakudoc', '.nqp', '.p6', '.pl6', '.pm6'],
                firstLine: '(^#!.*\\bperl6\\b)|use\\s+v6|raku|=begin\\spod|my\\sclass',
                configuration: './perl6.language-configuration.json'
            }
        ],
        grammars: [
            {
                language: 'perl',
                scopeName: 'source.perl',
                path: './syntaxes/perl.tmLanguage.json',
                unbalancedBracketScopes: ['variable.other.predefined.perl']
            },
            { language: 'raku', scopeName: 'source.perl.6', path: './syntaxes/perl6.tmLanguage.json' }
        ]
    },
    {
        folder: 'powershell',
        languages: [
            {
                id: 'powershell',
                extensions: ['.ps1', '.psm1', '.psd1', '.pssc', '.psrc'],
                aliases: ['PowerShell', 'powershell', 'ps', 'ps1', 'pwsh'],
                firstLine: '^#!\\s*/.*\\bpwsh\\b',
                configuration: './language-configuration.json'
            }
        ],
        grammars: [
            { language: 'powershell', scopeName: 'source.powershell', path: './syntaxes/powershell.tmLanguage.json' }
        ]
    },
    {
        folder: 'r',
        languages: [
            {
                id: 'r',
                extensions: ['.R', '.Rhistory', '.Rprofile', '.rt'],
                aliases: ['R', 'r'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [{ language: 'r', scopeName: 'source.r', path: './syntaxes/r.tmLanguage.json' }]
    },
    {
        folder: 'razor',
        languages: [
            {
                id: 'razor',
                extensions: ['.cshtml', '.razor'],
                aliases: ['Razor', 'razor'],
                mimetypes: ['text/x-cshtml'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [
            {
                language: 'razor',
                scopeName: 'text.html.cshtml',
                path: './syntaxes/cshtml.tmLanguage.json',
                embeddedLanguages: {
                    'section.embedded.source.cshtml': 'csharp',
                    'source.css': 'css',
                    'source.js': 'javascript'
                }
            }
        ]
    },
    {
        folder: 'restructuredtext',
        languages: [
            {
                id: 'restructuredtext',
                aliases: ['reStructuredText'],
                configuration: './language-configuration.json',
                extensions: ['.rst']
            }
        ],
        grammars: [{ language: 'restructuredtext', scopeName: 'source.rst', path: './syntaxes/rst.tmLanguage.json' }]
    },
    {
        folder: 'rust',
        languages: [
            {
                id: 'rust',
                extensions: ['.rs'],
                aliases: ['Rust', 'rust'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [{ language: 'rust', path: './syntaxes/rust.tmLanguage.json', scopeName: 'source.rust' }]
    },
    {
        folder: 'shaderlab',
        languages: [
            {
                id: 'shaderlab',
                extensions: ['.shader'],
                aliases: ['ShaderLab', 'shaderlab'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [
            { language: 'shaderlab', path: './syntaxes/shaderlab.tmLanguage.json', scopeName: 'source.shaderlab' }
        ]
    },
    {
        folder: 'sql',
        languages: [
            {
                id: 'sql',
                extensions: ['.sql', '.dsql'],
                aliases: ['MS SQL', 'T-SQL'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [{ language: 'sql', scopeName: 'source.sql', path: './syntaxes/sql.tmLanguage.json' }]
    },
    {
        folder: 'xml',
        languages: [
            {
                id: 'xml',
                extensions: [
                    '.xml',
                    '.xsd',
                    '.ascx',
                    '.atom',
                    '.axml',
                    '.axaml',
                    '.bpmn',
                    '.cpt',
                    '.csl',
                    '.csproj',
                    '.csproj.user',
                    '.dita',
                    '.ditamap',
                    '.dtd',
                    '.ent',
                    '.mod',
                    '.dtml',
                    '.fsproj',
                    '.fxml',
                    '.iml',
                    '.isml',
                    '.jmx',
                    '.launch',
                    '.menu',
                    '.mxml',
                    '.nuspec',
                    '.opml',
                    '.owl',
                    '.proj',
                    '.props',
                    '.pt',
                    '.publishsettings',
                    '.pubxml',
                    '.pubxml.user',
                    '.rbxlx',
                    '.rbxmx',
                    '.rdf',
                    '.rng',
                    '.rss',
                    '.shproj',
                    '.slnx',
                    '.storyboard',
                    '.svg',
                    '.targets',
                    '.tld',
                    '.tmx',
                    '.vbproj',
                    '.vbproj.user',
                    '.vcxproj',
                    '.vcxproj.filters',
                    '.wixproj',
                    '.wsdl',
                    '.wxi',
                    '.wxl',
                    '.wxs',
                    '.xaml',
                    '.xbl',
                    '.xib',
                    '.xlf',
                    '.xliff',
                    '.xpdl',
                    '.xul',
                    '.xoml'
                ],
                firstLine: '(\\<\\?xml.*)|(\\<svg)|(\\<\\!doctype\\s+svg)',
                aliases: ['XML', 'xml'],
                configuration: './xml.language-configuration.json'
            },
            {
                id: 'xsl',
                extensions: ['.xsl', '.xslt'],
                aliases: ['XSL', 'xsl'],
                configuration: './xsl.language-configuration.json'
            }
        ],
        grammars: [
            { language: 'xml', scopeName: 'text.xml', path: './syntaxes/xml.tmLanguage.json' },
            { language: 'xsl', scopeName: 'text.xml.xsl', path: './syntaxes/xsl.tmLanguage.json' }
        ]
    },
    {
        folder: 'bat',
        languages: [
            {
                id: 'bat',
                extensions: ['.bat', '.cmd'],
                aliases: ['Batch', 'bat'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [{ language: 'bat', scopeName: 'source.batchfile', path: './syntaxes/batchfile.tmLanguage.json' }]
    },
    {
        folder: 'clojure',
        languages: [
            {
                id: 'clojure',
                aliases: ['Clojure', 'clojure'],
                extensions: ['.clj', '.cljs', '.cljc', '.cljx', '.clojure', '.edn'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [{ language: 'clojure', scopeName: 'source.clojure', path: './syntaxes/clojure.tmLanguage.json' }],
        configurationDefaults: { '[clojure]': { 'diffEditor.ignoreTrimWhitespace': false } }
    },
    {
        folder: 'coffeescript',
        languages: [
            {
                id: 'coffeescript',
                extensions: ['.coffee', '.cson', '.iced'],
                aliases: ['CoffeeScript', 'coffeescript', 'coffee'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [
            { language: 'coffeescript', scopeName: 'source.coffee', path: './syntaxes/coffeescript.tmLanguage.json' }
        ],
        configurationDefaults: {
            '[coffeescript]': { 'diffEditor.ignoreTrimWhitespace': false, 'editor.defaultColorDecorators': 'never' }
        }
    },
    {
        folder: 'csharp',
        configurationDefaults: { '[csharp]': { 'editor.maxTokenizationLineLength': 2500 } },
        languages: [
            {
                id: 'csharp',
                extensions: ['.cs', '.csx', '.cake'],
                aliases: ['C#', 'csharp'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [
            {
                language: 'csharp',
                scopeName: 'source.cs',
                path: './syntaxes/csharp.tmLanguage.json',
                tokenTypes: { 'meta.interpolation': 'other' },
                unbalancedBracketScopes: [
                    'keyword.operator.relational.cs',
                    'keyword.operator.arrow.cs',
                    'punctuation.accessor.pointer.cs',
                    'keyword.operator.bitwise.shift.cs',
                    'keyword.operator.assignment.compound.bitwise.cs'
                ]
            }
        ]
    },
    {
        folder: 'docker',
        languages: [
            {
                id: 'dockerfile',
                extensions: ['.dockerfile', '.containerfile'],
                filenames: ['Dockerfile', 'Containerfile'],
                filenamePatterns: ['Dockerfile.*', 'Containerfile.*'],
                aliases: ['Docker', 'Dockerfile', 'Containerfile'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [
            { language: 'dockerfile', scopeName: 'source.dockerfile', path: './syntaxes/docker.tmLanguage.json' }
        ],
        configurationDefaults: { '[dockerfile]': { 'editor.quickSuggestions': { strings: true } } }
    },
    {
        folder: 'fsharp',
        languages: [
            {
                id: 'fsharp',
                extensions: ['.fs', '.fsi', '.fsx', '.fsscript'],
                aliases: ['F#', 'FSharp', 'fsharp'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [{ language: 'fsharp', scopeName: 'source.fsharp', path: './syntaxes/fsharp.tmLanguage.json' }],
        configurationDefaults: { '[fsharp]': { 'diffEditor.ignoreTrimWhitespace': false } }
    },
    {
        folder: 'go',
        languages: [{ id: 'go', extensions: ['.go'], aliases: ['Go'], configuration: './language-configuration.json' }],
        grammars: [{ language: 'go', scopeName: 'source.go', path: './syntaxes/go.tmLanguage.json' }],
        configurationDefaults: { '[go]': { 'editor.insertSpaces': false } }
    },
    {
        folder: 'groovy',
        languages: [
            {
                id: 'groovy',
                aliases: ['Groovy', 'groovy'],
                extensions: ['.groovy', '.gvy', '.gradle', '.jenkinsfile', '.nf'],
                filenames: ['Jenkinsfile'],
                filenamePatterns: ['Jenkinsfile*'],
                firstLine: '^#!.*\\bgroovy\\b',
                configuration: './language-configuration.json'
            }
        ],
        grammars: [{ language: 'groovy', scopeName: 'source.groovy', path: './syntaxes/groovy.tmLanguage.json' }]
    },
    {
        folder: 'html',
        languages: [
            {
                id: 'html',
                extensions: [
                    '.html',
                    '.htm',
                    '.shtml',
                    '.xhtml',
                    '.xht',
                    '.mdoc',
                    '.jsp',
                    '.asp',
                    '.aspx',
                    '.jshtm',
                    '.volt',
                    '.ejs',
                    '.rhtml'
                ],
                aliases: ['HTML', 'htm', 'html', 'xhtml'],
                mimetypes: ['text/html', 'text/x-jshtm', 'text/template', 'text/ng-template', 'application/xhtml+xml'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [
            {
                scopeName: 'text.html.basic',
                path: './syntaxes/html.tmLanguage.json',
                embeddedLanguages: {
                    'text.html': 'html',
                    'source.css': 'css',
                    'source.js': 'javascript',
                    'source.python': 'python',
                    'source.smarty': 'smarty'
                },
                tokenTypes: { 'meta.tag string.quoted': 'other' }
            },
            {
                language: 'html',
                scopeName: 'text.html.derivative',
                path: './syntaxes/html-derivative.tmLanguage.json',
                embeddedLanguages: {
                    'text.html': 'html',
                    'source.css': 'css',
                    'source.js': 'javascript',
                    'source.python': 'python',
                    'source.smarty': 'smarty'
                },
                tokenTypes: { 'meta.tag string.quoted': 'other' }
            }
        ]
    },
    {
        folder: 'java',
        languages: [
            {
                id: 'java',
                extensions: ['.java', '.jav'],
                aliases: ['Java', 'java'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [{ language: 'java', scopeName: 'source.java', path: './syntaxes/java.tmLanguage.json' }]
    },
    {
        folder: 'julia',
        languages: [
            {
                id: 'julia',
                aliases: ['Julia', 'julia'],
                extensions: ['.jl'],
                firstLine: '^#!\\s*/.*\\bjulia[0-9.-]*\\b',
                configuration: './language-configuration.json'
            },
            { id: 'juliamarkdown', aliases: ['Julia Markdown', 'juliamarkdown'], extensions: ['.jmd'] }
        ],
        grammars: [
            {
                language: 'julia',
                scopeName: 'source.julia',
                path: './syntaxes/julia.tmLanguage.json',
                embeddedLanguages: {
                    'meta.embedded.inline.cpp': 'cpp',
                    'meta.embedded.inline.javascript': 'javascript',
                    'meta.embedded.inline.python': 'python',
                    'meta.embedded.inline.r': 'r',
                    'meta.embedded.inline.sql': 'sql'
                }
            }
        ],
        configurationDefaults: { '[julia]': { 'editor.defaultColorDecorators': 'never' } }
    },
    {
        folder: 'make',
        languages: [
            {
                id: 'makefile',
                aliases: ['Makefile', 'makefile'],
                extensions: ['.mak', '.mk'],
                filenames: ['Makefile', 'makefile', 'GNUmakefile', 'OCamlMakefile'],
                firstLine: '^#!\\s*/usr/bin/make',
                configuration: './language-configuration.json'
            }
        ],
        grammars: [
            {
                language: 'makefile',
                scopeName: 'source.makefile',
                path: './syntaxes/make.tmLanguage.json',
                tokenTypes: { 'string.interpolated': 'other' }
            }
        ],
        configurationDefaults: { '[makefile]': { 'editor.insertSpaces': false } }
    },
    {
        folder: 'markdown-basics',
        languages: [
            {
                id: 'markdown',
                aliases: ['Markdown', 'markdown'],
                extensions: [
                    '.md',
                    '.mkd',
                    '.mkdn',
                    '.mdwn',
                    '.mdown',
                    '.markdown',
                    '.markdn',
                    '.mdtxt',
                    '.mdtext',
                    '.litcoffee',
                    '.ron',
                    '.ronn',
                    '.workbook'
                ],
                filenamePatterns: ['**/.cursor/**/*.mdc'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [
            {
                language: 'markdown',
                scopeName: 'text.html.markdown',
                path: './syntaxes/markdown.tmLanguage.json',
                embeddedLanguages: {
                    'meta.embedded.block.html': 'html',
                    'source.js': 'javascript',
                    'source.css': 'css',
                    'meta.embedded.block.frontmatter': 'yaml',
                    'meta.embedded.block.css': 'css',
                    'meta.embedded.block.ini': 'ini',
                    'meta.embedded.block.java': 'java',
                    'meta.embedded.block.lua': 'lua',
                    'meta.embedded.block.makefile': 'makefile',
                    'meta.embedded.block.perl': 'perl',
                    'meta.embedded.block.r': 'r',
                    'meta.embedded.block.ruby': 'ruby',
                    'meta.embedded.block.php': 'php',
                    'meta.embedded.block.sql': 'sql',
                    'meta.embedded.block.vs_net': 'vs_net',
                    'meta.embedded.block.xml': 'xml',
                    'meta.embedded.block.xsl': 'xsl',
                    'meta.embedded.block.yaml': 'yaml',
                    'meta.embedded.block.dosbatch': 'dosbatch',
                    'meta.embedded.block.clojure': 'clojure',
                    'meta.embedded.block.coffee': 'coffee',
                    'meta.embedded.block.c': 'c',
                    'meta.embedded.block.cpp': 'cpp',
                    'meta.embedded.block.diff': 'diff',
                    'meta.embedded.block.dockerfile': 'dockerfile',
                    'meta.embedded.block.go': 'go',
                    'meta.embedded.block.groovy': 'groovy',
                    'meta.embedded.block.pug': 'jade',
                    'meta.embedded.block.ignore': 'ignore',
                    'meta.embedded.block.javascript': 'javascript',
                    'meta.embedded.block.json': 'json',
                    'meta.embedded.block.jsonc': 'jsonc',
                    'meta.embedded.block.jsonl': 'jsonl',
                    'meta.embedded.block.latex': 'latex',
                    'meta.embedded.block.less': 'less',
                    'meta.embedded.block.objc': 'objc',
                    'meta.embedded.block.scss': 'scss',
                    'meta.embedded.block.perl6': 'perl6',
                    'meta.embedded.block.powershell': 'powershell',
                    'meta.embedded.block.python': 'python',
                    'meta.embedded.block.restructuredtext': 'restructuredtext',
                    'meta.embedded.block.rust': 'rust',
                    'meta.embedded.block.scala': 'scala',
                    'meta.embedded.block.shellscript': 'shellscript',
                    'meta.embedded.block.typescript': 'typescript',
                    'meta.embedded.block.typescriptreact': 'typescriptreact',
                    'meta.embedded.block.csharp': 'csharp',
                    'meta.embedded.block.fsharp': 'fsharp'
                },
                unbalancedBracketScopes: [
                    'markup.underline.link.markdown',
                    'punctuation.definition.list.begin.markdown',
                    'keyword.operator.relational.cs',
                    'keyword.operator.arrow.cs',
                    'punctuation.accessor.pointer.cs',
                    'keyword.operator.bitwise.shift.cs',
                    'keyword.operator.assignment.compound.bitwise.cs',
                    'keyword.operator.relational.ts',
                    'storage.type.function.arrow.ts',
                    'keyword.operator.bitwise.shift.ts',
                    'keyword.operator.assignment.compound.bitwise.ts',
                    'keyword.operator.relational.tsx',
                    'storage.type.function.arrow.tsx',
                    'keyword.operator.bitwise.shift.tsx',
                    'keyword.operator.assignment.compound.bitwise.tsx'
                ]
            }
        ],
        configurationDefaults: {
            '[markdown]': {
                'editor.unicodeHighlight.ambiguousCharacters': false,
                'editor.unicodeHighlight.invisibleCharacters': false,
                'diffEditor.ignoreTrimWhitespace': false
            }
        }
    },
    {
        folder: 'php',
        languages: [
            {
                id: 'php',
                extensions: ['.php', '.php4', '.php5', '.phtml', '.ctp'],
                aliases: ['PHP', 'php'],
                firstLine: '^#!\\s*/.*\\bphp\\b',
                mimetypes: ['application/x-php'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [
            { language: 'php', scopeName: 'source.php', path: './syntaxes/php.tmLanguage.json' },
            {
                language: 'php',
                scopeName: 'text.html.php',
                path: './syntaxes/html.tmLanguage.json',
                embeddedLanguages: {
                    'text.html': 'html',
                    'source.php': 'php',
                    'source.sql': 'sql',
                    'text.xml': 'xml',
                    'source.js': 'javascript',
                    'source.json': 'json',
                    'source.css': 'css'
                }
            }
        ]
    },
    {
        folder: 'pug',
        languages: [
            {
                id: 'jade',
                extensions: ['.pug', '.jade'],
                aliases: ['Pug', 'Jade', 'jade'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [{ language: 'jade', scopeName: 'text.pug', path: './syntaxes/pug.tmLanguage.json' }],
        configurationDefaults: { '[jade]': { 'diffEditor.ignoreTrimWhitespace': false } }
    },
    {
        folder: 'python',
        languages: [
            {
                id: 'python',
                extensions: ['.py', '.rpy', '.pyw', '.cpy', '.gyp', '.gypi', '.pyi', '.ipy', '.pyt'],
                aliases: ['Python', 'py'],
                filenames: ['SConstruct', 'SConscript'],
                firstLine: '^#!\\s*/?.*\\bpython[0-9.-]*\\b',
                configuration: './language-configuration.json'
            }
        ],
        grammars: [
            { language: 'python', scopeName: 'source.python', path: './syntaxes/MagicPython.tmLanguage.json' },
            { scopeName: 'source.regexp.python', path: './syntaxes/MagicRegExp.tmLanguage.json' }
        ],
        configurationDefaults: {
            '[python]': { 'diffEditor.ignoreTrimWhitespace': false, 'editor.defaultColorDecorators': 'never' }
        }
    },
    {
        folder: 'ruby',
        languages: [
            {
                id: 'ruby',
                extensions: ['.rb', '.rbx', '.rjs', '.gemspec', '.rake', '.ru', '.erb', '.podspec', '.rbi'],
                filenames: [
                    'rakefile',
                    'gemfile',
                    'guardfile',
                    'podfile',
                    'capfile',
                    'cheffile',
                    'hobofile',
                    'vagrantfile',
                    'appraisals',
                    'rantfile',
                    'berksfile',
                    'berksfile.lock',
                    'thorfile',
                    'puppetfile',
                    'dangerfile',
                    'brewfile',
                    'fastfile',
                    'appfile',
                    'deliverfile',
                    'matchfile',
                    'scanfile',
                    'snapfile',
                    'gymfile'
                ],
                aliases: ['Ruby', 'rb'],
                firstLine: '^#!\\s*/.*\\bruby\\b',
                configuration: './language-configuration.json'
            }
        ],
        grammars: [{ language: 'ruby', scopeName: 'source.ruby', path: './syntaxes/ruby.tmLanguage.json' }],
        configurationDefaults: { '[ruby]': { 'editor.defaultColorDecorators': 'never' } }
    },
    {
        folder: 'shellscript',
        languages: [
            {
                id: 'shellscript',
                aliases: ['Shell Script', 'shellscript', 'bash', 'fish', 'sh', 'zsh', 'ksh', 'csh'],
                extensions: [
                    '.sh',
                    '.bash',
                    '.bashrc',
                    '.bash_aliases',
                    '.bash_profile',
                    '.bash_login',
                    '.ebuild',
                    '.eclass',
                    '.profile',
                    '.bash_logout',
                    '.xprofile',
                    '.xsession',
                    '.xsessionrc',
                    '.Xsession',
                    '.zsh',
                    '.zshrc',
                    '.zprofile',
                    '.zlogin',
                    '.zlogout',
                    '.zshenv',
                    '.zsh-theme',
                    '.fish',
                    '.ksh',
                    '.csh',
                    '.cshrc',
                    '.tcshrc',
                    '.yashrc',
                    '.yash_profile'
                ],
                filenames: [
                    'APKBUILD',
                    'PKGBUILD',
                    '.envrc',
                    '.hushlogin',
                    'zshrc',
                    'zshenv',
                    'zlogin',
                    'zprofile',
                    'zlogout',
                    'bashrc_Apple_Terminal',
                    'zshrc_Apple_Terminal'
                ],
                firstLine:
                    '^#!.*\\b(bash|fish|zsh|sh|ksh|dtksh|pdksh|mksh|ash|dash|yash|sh|csh|jcsh|tcsh|itcsh).*|^#\\s*-\\*-[^*]*mode:\\s*shell-script[^*]*-\\*-',
                configuration: './language-configuration.json',
                mimetypes: ['text/x-shellscript']
            }
        ],
        grammars: [
            {
                language: 'shellscript',
                scopeName: 'source.shell',
                path: './syntaxes/shell-unix-bash.tmLanguage.json',
                balancedBracketScopes: ['*'],
                unbalancedBracketScopes: ['meta.scope.case-pattern.shell']
            }
        ],
        configurationDefaults: { '[shellscript]': { 'files.eol': '\n', 'editor.defaultColorDecorators': 'never' } }
    },
    {
        folder: 'swift',
        languages: [
            {
                id: 'swift',
                aliases: ['Swift', 'swift'],
                extensions: ['.swift'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [{ language: 'swift', scopeName: 'source.swift', path: './syntaxes/swift.tmLanguage.json' }]
    },
    {
        folder: 'vb',
        languages: [
            {
                id: 'vb',
                extensions: ['.vb', '.brs', '.vbs', '.bas', '.vba'],
                aliases: ['Visual Basic', 'vb'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [{ language: 'vb', scopeName: 'source.asp.vb.net', path: './syntaxes/asp-vb-net.tmLanguage.json' }]
    },
    {
        folder: 'yaml',
        languages: [
            {
                id: 'dockercompose',
                aliases: ['Compose', 'compose'],
                filenamePatterns: [
                    'compose.yml',
                    'compose.yaml',
                    'compose.*.yml',
                    'compose.*.yaml',
                    '*docker*compose*.yml',
                    '*docker*compose*.yaml'
                ],
                configuration: './language-configuration.json'
            },
            {
                id: 'yaml',
                aliases: ['YAML', 'yaml'],
                extensions: [
                    '.yaml',
                    '.yml',
                    '.eyaml',
                    '.eyml',
                    '.cff',
                    '.yaml-tmlanguage',
                    '.yaml-tmpreferences',
                    '.yaml-tmtheme',
                    '.winget'
                ],
                firstLine: '^#cloud-config',
                configuration: './language-configuration.json'
            }
        ],
        grammars: [
            { language: 'dockercompose', scopeName: 'source.yaml', path: './syntaxes/yaml.tmLanguage.json' },
            { scopeName: 'source.yaml.1.3', path: './syntaxes/yaml-1.3.tmLanguage.json' },
            { scopeName: 'source.yaml.1.2', path: './syntaxes/yaml-1.2.tmLanguage.json' },
            { scopeName: 'source.yaml.1.1', path: './syntaxes/yaml-1.1.tmLanguage.json' },
            { scopeName: 'source.yaml.1.0', path: './syntaxes/yaml-1.0.tmLanguage.json' },
            { scopeName: 'source.yaml.embedded', path: './syntaxes/yaml-embedded.tmLanguage.json' },
            {
                language: 'yaml',
                scopeName: 'source.yaml',
                path: './syntaxes/yaml.tmLanguage.json',
                unbalancedBracketScopes: [
                    'invalid.illegal',
                    'meta.scalar.yaml',
                    'storage.type.tag.shorthand.yaml',
                    'keyword.control.flow'
                ]
            }
        ],
        configurationDefaults: {
            '[yaml]': {
                'editor.insertSpaces': true,
                'editor.tabSize': 2,
                'editor.autoIndent': 'advanced',
                'diffEditor.ignoreTrimWhitespace': false,
                'editor.defaultColorDecorators': 'never',
                'editor.quickSuggestions': { strings: 'on' }
            },
            '[dockercompose]': { 'editor.insertSpaces': true, 'editor.tabSize': 2, 'editor.autoIndent': 'advanced' }
        }
    },
    {
        folder: 'cpp',
        languages: [
            { id: 'c', extensions: ['.c', '.i'], aliases: ['C', 'c'], configuration: './language-configuration.json' },
            {
                id: 'cpp',
                extensions: [
                    '.cpp',
                    '.cppm',
                    '.cc',
                    '.ccm',
                    '.cxx',
                    '.cxxm',
                    '.c++',
                    '.c++m',
                    '.hpp',
                    '.hh',
                    '.hxx',
                    '.h++',
                    '.h',
                    '.ii',
                    '.ino',
                    '.inl',
                    '.ipp',
                    '.ixx',
                    '.mpp',
                    '.mxx',
                    '.tpp',
                    '.txx',
                    '.hpp.in',
                    '.h.in'
                ],
                aliases: ['C++', 'Cpp', 'cpp'],
                configuration: './language-configuration.json'
            },
            {
                id: 'cuda-cpp',
                extensions: ['.cu', '.cuh'],
                aliases: ['CUDA C++'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [
            { language: 'c', scopeName: 'source.c', path: './syntaxes/c.tmLanguage.json' },
            {
                language: 'cpp',
                scopeName: 'source.cpp.embedded.macro',
                path: './syntaxes/cpp.embedded.macro.tmLanguage.json'
            },
            { language: 'cpp', scopeName: 'source.cpp', path: './syntaxes/cpp.tmLanguage.json' },
            { scopeName: 'source.c.platform', path: './syntaxes/platform.tmLanguage.json' },
            { language: 'cuda-cpp', scopeName: 'source.cuda-cpp', path: './syntaxes/cuda-cpp.tmLanguage.json' }
        ]
    },
    {
        folder: 'javascript',
        configurationDefaults: { '[javascript]': { 'editor.maxTokenizationLineLength': 2500 } },
        languages: [
            {
                id: 'javascriptreact',
                aliases: ['JavaScript JSX', 'JavaScript React', 'jsx'],
                extensions: ['.jsx'],
                configuration: './javascript-language-configuration.json'
            },
            {
                id: 'javascript',
                aliases: ['JavaScript', 'javascript', 'js'],
                extensions: ['.js', '.es6', '.mjs', '.cjs', '.pac'],
                filenames: ['jakefile'],
                firstLine: '^#!.*\\bnode',
                mimetypes: ['text/javascript'],
                configuration: './javascript-language-configuration.json'
            },
            { id: 'jsx-tags', aliases: [], configuration: './tags-language-configuration.json' }
        ],
        grammars: [
            {
                language: 'javascriptreact',
                scopeName: 'source.js.jsx',
                path: './syntaxes/JavaScriptReact.tmLanguage.json',
                embeddedLanguages: {
                    'meta.tag.js': 'jsx-tags',
                    'meta.tag.without-attributes.js': 'jsx-tags',
                    'meta.tag.attributes.js.jsx': 'javascriptreact',
                    'meta.embedded.expression.js': 'javascriptreact'
                },
                tokenTypes: {
                    'punctuation.definition.template-expression': 'other',
                    'entity.name.type.instance.jsdoc': 'other',
                    'entity.name.function.tagged-template': 'other',
                    'meta.import string.quoted': 'other',
                    'variable.other.jsdoc': 'other'
                }
            },
            {
                language: 'javascript',
                scopeName: 'source.js',
                path: './syntaxes/JavaScript.tmLanguage.json',
                embeddedLanguages: {
                    'meta.tag.js': 'jsx-tags',
                    'meta.tag.without-attributes.js': 'jsx-tags',
                    'meta.tag.attributes.js': 'javascript',
                    'meta.embedded.expression.js': 'javascript'
                },
                tokenTypes: {
                    'punctuation.definition.template-expression': 'other',
                    'entity.name.type.instance.jsdoc': 'other',
                    'entity.name.function.tagged-template': 'other',
                    'meta.import string.quoted': 'other',
                    'variable.other.jsdoc': 'other'
                }
            },
            { scopeName: 'source.js.regexp', path: './syntaxes/Regular Expressions (JavaScript).tmLanguage' }
        ],
        semanticTokenScopes: [
            {
                language: 'javascript',
                scopes: {
                    property: ['variable.other.property.js'],
                    'property.readonly': ['variable.other.constant.property.js'],
                    variable: ['variable.other.readwrite.js'],
                    'variable.readonly': ['variable.other.constant.object.js'],
                    function: ['entity.name.function.js'],
                    namespace: ['entity.name.type.module.js'],
                    'variable.defaultLibrary': ['support.variable.js'],
                    'function.defaultLibrary': ['support.function.js']
                }
            },
            {
                language: 'javascriptreact',
                scopes: {
                    property: ['variable.other.property.jsx'],
                    'property.readonly': ['variable.other.constant.property.jsx'],
                    variable: ['variable.other.readwrite.jsx'],
                    'variable.readonly': ['variable.other.constant.object.jsx'],
                    function: ['entity.name.function.jsx'],
                    namespace: ['entity.name.type.module.jsx'],
                    'variable.defaultLibrary': ['support.variable.js'],
                    'function.defaultLibrary': ['support.function.js']
                }
            }
        ]
    },
    {
        folder: 'typescript-basics',
        languages: [
            {
                id: 'typescript',
                aliases: ['TypeScript', 'ts', 'typescript'],
                extensions: ['.ts', '.cts', '.mts'],
                firstLine: '^#!.*\\b(deno|bun|ts-node)\\b',
                configuration: './language-configuration.json'
            },
            {
                id: 'typescriptreact',
                aliases: ['TypeScript JSX', 'TypeScript React', 'tsx'],
                extensions: ['.tsx'],
                configuration: './language-configuration.json'
            },
            {
                id: 'jsonc',
                filenames: ['tsconfig.json', 'jsconfig.json'],
                filenamePatterns: ['tsconfig.*.json', 'jsconfig.*.json', 'tsconfig-*.json', 'jsconfig-*.json']
            },
            { id: 'json', extensions: ['.tsbuildinfo'] }
        ],
        grammars: [
            {
                language: 'typescript',
                scopeName: 'source.ts',
                path: './syntaxes/TypeScript.tmLanguage.json',
                unbalancedBracketScopes: [
                    'keyword.operator.relational',
                    'storage.type.function.arrow',
                    'keyword.operator.bitwise.shift',
                    'meta.brace.angle',
                    'punctuation.definition.tag',
                    'keyword.operator.assignment.compound.bitwise.ts'
                ],
                tokenTypes: {
                    'punctuation.definition.template-expression': 'other',
                    'entity.name.type.instance.jsdoc': 'other',
                    'entity.name.function.tagged-template': 'other',
                    'meta.import string.quoted': 'other',
                    'variable.other.jsdoc': 'other'
                }
            },
            {
                language: 'typescriptreact',
                scopeName: 'source.tsx',
                path: './syntaxes/TypeScriptReact.tmLanguage.json',
                unbalancedBracketScopes: [
                    'keyword.operator.relational',
                    'storage.type.function.arrow',
                    'keyword.operator.bitwise.shift',
                    'punctuation.definition.tag',
                    'keyword.operator.assignment.compound.bitwise.ts'
                ],
                embeddedLanguages: {
                    'meta.tag.tsx': 'jsx-tags',
                    'meta.tag.without-attributes.tsx': 'jsx-tags',
                    'meta.tag.attributes.tsx': 'typescriptreact',
                    'meta.embedded.expression.tsx': 'typescriptreact'
                },
                tokenTypes: {
                    'punctuation.definition.template-expression': 'other',
                    'entity.name.type.instance.jsdoc': 'other',
                    'entity.name.function.tagged-template': 'other',
                    'meta.import string.quoted': 'other',
                    'variable.other.jsdoc': 'other'
                }
            },
            {
                scopeName: 'documentation.injection.ts',
                path: './syntaxes/jsdoc.ts.injection.tmLanguage.json',
                injectTo: ['source.ts', 'source.tsx']
            },
            {
                scopeName: 'documentation.injection.js.jsx',
                path: './syntaxes/jsdoc.js.injection.tmLanguage.json',
                injectTo: ['source.js', 'source.js.jsx']
            }
        ],
        semanticTokenScopes: [
            {
                language: 'typescript',
                scopes: {
                    property: ['variable.other.property.ts'],
                    'property.readonly': ['variable.other.constant.property.ts'],
                    variable: ['variable.other.readwrite.ts'],
                    'variable.readonly': ['variable.other.constant.object.ts'],
                    function: ['entity.name.function.ts'],
                    namespace: ['entity.name.type.module.ts'],
                    'variable.defaultLibrary': ['support.variable.ts'],
                    'function.defaultLibrary': ['support.function.ts']
                }
            },
            {
                language: 'typescriptreact',
                scopes: {
                    property: ['variable.other.property.tsx'],
                    'property.readonly': ['variable.other.constant.property.tsx'],
                    variable: ['variable.other.readwrite.tsx'],
                    'variable.readonly': ['variable.other.constant.object.tsx'],
                    function: ['entity.name.function.tsx'],
                    namespace: ['entity.name.type.module.tsx'],
                    'variable.defaultLibrary': ['support.variable.tsx'],
                    'function.defaultLibrary': ['support.function.tsx']
                }
            }
        ]
    },
    {
        folder: 'handlebars',
        languages: [
            {
                id: 'handlebars',
                extensions: ['.handlebars', '.hbs', '.hjs'],
                aliases: ['Handlebars', 'handlebars'],
                mimetypes: ['text/x-handlebars-template'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [
            { language: 'handlebars', scopeName: 'text.html.handlebars', path: './syntaxes/Handlebars.tmLanguage.json' }
        ]
    },
    {
        folder: 'less',
        languages: [
            {
                id: 'less',
                aliases: ['Less', 'less'],
                extensions: ['.less'],
                mimetypes: ['text/x-less', 'text/less'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [{ language: 'less', scopeName: 'source.css.less', path: './syntaxes/less.tmLanguage.json' }]
    },
    {
        folder: 'scss',
        languages: [
            {
                id: 'scss',
                aliases: ['SCSS', 'scss'],
                extensions: ['.scss'],
                mimetypes: ['text/x-scss', 'text/scss'],
                configuration: './language-configuration.json'
            }
        ],
        grammars: [
            { language: 'scss', scopeName: 'source.css.scss', path: './syntaxes/scss.tmLanguage.json' },
            { scopeName: 'source.sassdoc', path: './syntaxes/sassdoc.tmLanguage.json' }
        ]
    },
    {
        folder: 'configuration-editing',
        languages: [
            {
                id: 'jsonc',
                extensions: ['.code-workspace', 'language-configuration.json', 'icon-theme.json', 'color-theme.json'],
                filenames: [
                    'settings.json',
                    'launch.json',
                    'tasks.json',
                    'mcp.json',
                    'keybindings.json',
                    'extensions.json',
                    'argv.json',
                    'profiles.json',
                    'devcontainer.json',
                    '.devcontainer.json'
                ]
            },
            { id: 'json', extensions: ['.code-profile'] }
        ],
        grammars: []
    },
    {
        folder: 'git-base',
        languages: [
            {
                id: 'git-commit',
                aliases: ['Git Commit Message', 'git-commit'],
                filenames: ['COMMIT_EDITMSG', 'MERGE_MSG'],
                configuration: './languages/git-commit.language-configuration.json'
            },
            {
                id: 'git-rebase',
                aliases: ['Git Rebase Message', 'git-rebase'],
                filenames: ['git-rebase-todo'],
                filenamePatterns: ['**/rebase-merge/done'],
                configuration: './languages/git-rebase.language-configuration.json'
            },
            {
                id: 'ignore',
                aliases: ['Ignore', 'ignore'],
                filenames: ['.vscodeignore'],
                extensions: ['.gitignore_global', '.gitignore', '.git-blame-ignore-revs'],
                configuration: './languages/ignore.language-configuration.json'
            }
        ],
        grammars: [
            { language: 'git-commit', scopeName: 'text.git-commit', path: './syntaxes/git-commit.tmLanguage.json' },
            { language: 'git-rebase', scopeName: 'text.git-rebase', path: './syntaxes/git-rebase.tmLanguage.json' },
            { language: 'ignore', scopeName: 'source.ignore', path: './syntaxes/ignore.tmLanguage.json' }
        ]
    },
    {
        folder: 'markdown-math',
        languages: [{ id: 'markdown-math', aliases: [] }],
        grammars: [
            {
                language: 'markdown-math',
                scopeName: 'text.html.markdown.math',
                path: './syntaxes/md-math.tmLanguage.json'
            },
            {
                scopeName: 'markdown.math.block',
                path: './syntaxes/md-math-block.tmLanguage.json',
                injectTo: ['text.html.markdown'],
                embeddedLanguages: { 'meta.embedded.math.markdown': 'latex' }
            },
            {
                scopeName: 'markdown.math.inline',
                path: './syntaxes/md-math-inline.tmLanguage.json',
                injectTo: ['text.html.markdown'],
                embeddedLanguages: {
                    'meta.embedded.math.markdown': 'latex',
                    'punctuation.definition.math.end.markdown': 'latex'
                }
            },
            {
                scopeName: 'markdown.math.codeblock',
                path: './syntaxes/md-math-fence.tmLanguage.json',
                injectTo: ['text.html.markdown'],
                embeddedLanguages: { 'meta.embedded.math.markdown': 'latex' }
            }
        ]
    },
    {
        folder: 'npm',
        languages: [
            { id: 'ignore', extensions: ['.npmignore'] },
            { id: 'properties', extensions: ['.npmrc'] }
        ],
        grammars: []
    },
    {
        folder: 'search-result',
        languages: [{ id: 'search-result', extensions: ['.code-search'], aliases: ['Search Result'] }],
        grammars: [
            {
                language: 'search-result',
                scopeName: 'text.searchResult',
                path: './syntaxes/searchResult.tmLanguage.json'
            }
        ]
    }
];
