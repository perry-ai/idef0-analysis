#!/usr/bin/env node
// Build the standalone, single-file, in-browser IDEF0 editor.
//
// Usage: node scripts/build-editor.mjs [output-dir]
// Output: <output-dir>/idef0-editor-<version>.html
//         <output-dir>/idef0-editor-<version>.html.sha256

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildStandaloneEditor } from '../editor/standalone-builder.mjs';
import { sha256Hex } from '../lib/sha256.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.resolve(process.argv[2] || path.join(root, 'dist'));
const artifact = buildStandaloneEditor({ root });
const filename = `idef0-editor-${artifact.version}.html`;
const outfile = path.join(outDir, filename);
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(outfile, artifact.html, 'utf8');
const digest = sha256Hex(artifact.html);
fs.writeFileSync(`${outfile}.sha256`, `${digest}  ${filename}\n`);

console.log(`IDEF0 单文件编辑器 → ${outfile}`);
console.log(`  内联模块 ${artifact.modules.length} 个 · ${(Buffer.byteLength(artifact.html) / 1024).toFixed(1)} KiB · sha256 ${digest}`);
console.log('  双击 HTML 即可离线使用；保存 JSON / 构建 HTML 通过浏览器下载完成。');
