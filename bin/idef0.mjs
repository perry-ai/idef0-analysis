#!/usr/bin/env node
// idef0-analysis command line.
//
//   idef0 build <model.json> --out <dir> [--json] [--strict] [--open]
//   idef0 validate <model.json> [--json] [--strict]
//   idef0 template [output.json]
//   idef0 demo [out-dir]

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildModel, printDiagnostics, validateFile } from '../lib/build.mjs';
import { starterTemplate, templateText } from '../lib/template.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(HERE, '..');
const PACKAGE = JSON.parse(fs.readFileSync(path.join(SKILL_ROOT, 'package.json'), 'utf8'));
const VERSION = PACKAGE.version;

const USAGE = `idef0-analysis ${VERSION}

IDEF0 功能建模：把 JSON 模型编译成单文件、多层级可探索的 HTML。

用法：
  idef0 build <model.json> [--out <dir>] [--json] [--strict] [--split] [--open]
  idef0 validate <model.json> [--json] [--strict]
  idef0 template [output.json]
  idef0 demo [out-dir]

选项：
  --out <dir>   输出目录（默认：模型旁的 <name>.idef0/）
  --split       输出每层一个 HTML；默认输出单个 index.html（全部层级内置）
  --json        打印机器可读回执
  --strict      把 warning 也视为失败
  --open        构建后打开 index.html
  --help, -h    显示帮助

模型结构见 references/model-reference.md，模板见 templates/template.idef0.json。
`;

function fail(message, code = 2) {
  console.error(message);
  process.exitCode = code;
}

function readOptions(args, known) {
  const options = { positionals: [] };
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (!argument.startsWith('--')) {
      options.positionals.push(argument);
      continue;
    }
    if (argument.startsWith('--out=')) {
      if (!known.has('--out')) {
        fail(`未知选项 "${argument}"。\n\n${USAGE}`);
        return null;
      }
      const value = argument.slice('--out='.length);
      if (!value) {
        fail('--out 需要一个目录路径。');
        return null;
      }
      options.out = value;
      continue;
    }
    if (!known.has(argument)) {
      fail(`未知选项 "${argument}"。\n\n${USAGE}`);
      return null;
    }
    if (argument === '--json' || argument === '--strict' || argument === '--open' || argument === '--split') {
      options[argument.slice(2)] = true;
      continue;
    }
    if (argument === '--out') {
      const value = args[index + 1];
      if (!value || value.startsWith('--')) {
        fail('--out 需要一个目录路径。');
        return null;
      }
      options.out = value;
      index += 1;
      continue;
    }
  }
  return options;
}

function defaultOutput(modelPath) {
  const absolute = path.resolve(modelPath);
  const name = path.basename(absolute, path.extname(absolute));
  return path.join(path.dirname(absolute), `${name}.idef0`);
}

function printSummary(receipt, { command }) {
  const diagnostics = receipt.diagnostics ?? [];
  const errors = diagnostics.filter((entry) => entry.severity === 'error');
  const warnings = diagnostics.filter((entry) => entry.severity === 'warning');
  if (diagnostics.length) printDiagnostics(diagnostics);
  if (!receipt.ok) {
    const action = command === 'build' ? '构建' : '校验';
    if (errors.length) console.error(`IDEF0 ${action}失败：${errors.length} 个错误${warnings.length ? `，${warnings.length} 条提示` : ''}。`);
    else console.error(`IDEF0 ${action}未通过：${warnings.length} 条提示被 --strict 视为错误。`);
    return;
  }
  if (command === 'validate') {
    console.log(`IDEF0 校验通过：${receipt.summary?.pages?.length ?? 0} 张图 · ${receipt.summary?.counts?.activities ?? 0} 个活动 · ${warnings.length} 条提示`);
    return;
  }
  console.log(`IDEF0 已生成 ${receipt.pages.length} 张图 → ${receipt.out}`);
  console.log('');
  for (const page of receipt.pages) {
    const indent = '  '.repeat(page.depth);
    const label = page.node.padEnd(5);
    const target = page.route ? `${page.file}${page.route}` : page.file;
    console.log(`  ${target.padEnd(22)} ${indent}${label} ${page.title}  (${page.activities} 活动)`);
  }
  console.log('');
  console.log(`打开：${receipt.entry}`);
  if (receipt.mode === 'bundle') console.log('全部层级内嵌在这一个 HTML 中；地址栏 #/A2 可直达某一层。');
  if (warnings.length) console.log(`提示：${warnings.length} 条 warning（不阻断构建）`);
}

function openFile(file) {
  if (process.platform === 'win32') {
    spawn('cmd', ['/c', 'start', '', file], { detached: true, stdio: 'ignore' }).unref();
  } else if (process.platform === 'darwin') {
    spawn('open', [file], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [file], { detached: true, stdio: 'ignore' }).unref();
  }
}

export async function commandIdef0(args) {
  const [command, ...rest] = args;
  if (!command || command === '--help' || command === '-h' || command === 'help') {
    console.log(USAGE);
    return;
  }
  if (command === '--version' || command === 'version') {
    console.log(VERSION);
    return;
  }

  if (command === 'template') {
    const options = readOptions(rest, new Set());
    if (!options) return;
    if (options.positionals.length > 1) {
      fail('template 最多接受一个输出文件路径。');
      return;
    }
    const target = options.positionals[0];
    if (!target) {
      process.stdout.write(templateText());
      return;
    }
    const output = path.resolve(target);
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, templateText());
    console.log(`已写入模板：${output}`);
    return;
  }

  if (command === 'validate') {
    const options = readOptions(rest, new Set(['--json', '--strict']));
    if (!options) return;
    if (options.positionals.length !== 1) {
      fail(`validate 需要一个模型文件。\n\n${USAGE}`);
      return;
    }
    const receipt = validateFile(options.positionals[0], { strict: Boolean(options.strict) });
    if (options.json) {
      console.log(JSON.stringify(receipt, null, 2));
    } else {
      printSummary(receipt, { command: 'validate' });
    }
    if (!receipt.ok) process.exitCode = 1;
    return;
  }

  if (command === 'build') {
    const options = readOptions(rest, new Set(['--json', '--strict', '--open', '--split', '--out']));
    if (!options) return;
    if (options.positionals.length !== 1) {
      fail(`build 需要一个模型文件。\n\n${USAGE}`);
      return;
    }
    const modelPath = options.positionals[0];
    const outDir = options.out ? path.resolve(options.out) : defaultOutput(modelPath);
    const receipt = buildModel(modelPath, outDir, {
      strict: Boolean(options.strict),
      mode: options.split ? 'split' : 'bundle',
    });
    if (options.json) {
      console.log(JSON.stringify(receipt, null, 2));
    } else {
      printSummary(receipt, { command: 'build' });
    }
    if (!receipt.ok) {
      process.exitCode = 1;
      return;
    }
    if (options.open) openFile(receipt.entry);
    return;
  }

  if (command === 'demo') {
    const options = readOptions(rest, new Set());
    if (!options) return;
    const example = path.join(SKILL_ROOT, 'examples', 'order-fulfillment.idef0.json');
    const outDir = path.resolve(options.positionals[0] || path.join(SKILL_ROOT, 'demo', 'order-fulfillment'));
    const receipt = buildModel(example, outDir, { strict: false });
    printSummary(receipt, { command: 'build' });
    if (!receipt.ok) process.exitCode = 1;
    return;
  }

  fail(`未知命令 "${command}"。\n\n${USAGE}`);
}

const invokedDirectly = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (invokedDirectly) {
  try {
    await commandIdef0(process.argv.slice(2));
  } catch (error) {
    console.error(error?.stack || error?.message || String(error));
    process.exitCode = 1;
  }
}

export { USAGE, VERSION, starterTemplate };
