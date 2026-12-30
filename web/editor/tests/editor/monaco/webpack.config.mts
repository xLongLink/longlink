/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';

import WarningsToErrorsPlugin from 'warnings-to-errors-webpack-plugin';

export default {
    mode: 'production',
    entry: {
        core: './core.js',
        editorWebWorkerMain: '../../../.build/monaco/esm/vs/editor/common/services/editorWebWorkerMain.js'
    },
    output: { globalObject: 'self', filename: '[name].bundle.js', path: path.resolve(import.meta.dirname, './dist') },
    module: {
        rules: [
            { test: /\.css$/, use: ['style-loader', 'css-loader'] },
            {
                test: /\.(woff(2)?|ttf|eot|svg)(\?v=\d+\.\d+\.\d+)?$/,
                use: [{ loader: 'file-loader', options: { name: '[name].[ext]', outputPath: 'fonts/' } }]
            }
        ]
    },
    resolve: {
        alias: {
            'monaco-editor-core': path.resolve(import.meta.dirname, '../../../.build/monaco/esm/vs/editor/editor.main.js')
        }
    },
    stats: {
        all: false,
        modules: true,
        errors: true,
        warnings: true,
        // our additional options
        moduleTrace: true,
        errorDetails: true,
        chunks: true
    },
    plugins: [new WarningsToErrorsPlugin()],
    optimization: {
        // Without it, CI fails, which indicates a webpack minification bug.
        minimize: false
    }
};
