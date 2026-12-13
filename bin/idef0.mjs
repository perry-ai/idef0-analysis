#!/usr/bin/env node
// idef0-analysis command line.
//
//   idef0 build <model.json> --out <dir> [--json] [--strict] [--open]
//   idef0 validate <model.json> [--json] [--strict]
//   idef0 status <model.json> [--set draft --by <name> --note <text>] [--json]
//   idef0 template [output.json]
//   idef0 demo [out-dir]

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildModel, printDiagnostics, validateFile } from '../lib/build.mjs';
import { canTransition, contentHash, prepareModel, STATUS_INFO, STATUS_VALUES } from '../lib/model.mjs';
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
  idef0 status <model.json> [--json]
  idef0 status <model.json> --set draft --by "作者" --note "提交评审" [--date 2026-12-14]
  idef0 template [output.json]
  idef0 demo [out-dir]

选项：
  --out <dir>   输出目录（默认：模型旁的 <name>.idef0/）
  --split       输出每层一个 HTML；默认输出单个 index.html（全部层级内置）
  --json        打印机器可读回执
  --strict      把 warning 也视为失败
  --open        构建后打开 index.html
  --set <状态>  推进状态：working / draft / recommended / publication
  --by <名字>   状态推进责任人（--set 必填）
  --note <说明> 状态推进原因（--set 必填）
  --date <日期> 状态推进日期，默认今天
  --help, -h    显示帮助

状态按 FIPS PUB 183：WORKING → DRAFT → RECOMMENDED → PUBLICATION；
任何状态都可以带原因回退到 WORKING；PUBLICATION 只能先回退再产生新修订。

模型结构见 references/model-reference.md，模板见 templates/template.idef0.json。
`;

function fail(message, code = 2) {
  console.error(message);
  process.exitCode = code;
}

const VALUE_OPTIONS = new Set(['--out', '--set', '--by', '--note', '--date']);

function readOptions(args, known) {
  const options = { positionals: [] };
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (!argument.startsWith('--')) {
      options.positionals.push(argument);
      continue;
    }
    const equals = argument.indexOf('=');
    const name = equals >= 0 ? argument.slice(0, equals) : argument;
    if (!known.has(name)) {
      fail(`未知选项 "${argument}"。\n\n${USAGE}`);
      return null;
    }
    if (VALUE_OPTIONS.has(name)) {
      const value = equals >= 0 ? argument.slice(equals + 1) : args[index + 1];
      if (!value || (equals < 0 && value.startsWith('--'))) {
        fail(`${name} 需要一个值。`);
        return null;
      }
      options[name.slice(2)] = value;
      if (equals < 0) index += 1;
      continue;
    }
    if (equals >= 0) {
      fail(`选项 ${name} 不接受值。`);
      return null;
    }
    options[name.slice(2)] = true;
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

function todayISO() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function statusName(value) {
  const name = String(value || '').toUpperCase();
  if (name === 'REVIEW') return 'DRAFT';
  if (name === 'FINAL') return 'PUBLICATION';
  return STATUS_VALUES.includes(name) ? name : null;
}

function writeAtomic(file, content) {
  const temporary = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    fs.writeFileSync(temporary, content);
    fs.renameSync(temporary, file);
  } catch (error) {
    try { fs.rmSync(temporary, { force: true }); } catch {}
    throw error;
  }
}

function statusFailure(modelPath, error, diagnostics = []) {
  return {
    ok: false,
    command: 'status',
    model: path.resolve(modelPath),
    error,
    diagnostics,
  };
}

function readModel(modelPath) {
  const bytes = fs.readFileSync(modelPath);
  const input = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/u, ''));
  return { bytes, input };
}

function runStatus(modelPath, options) {
  let bytes;
  let input;
  try {
    ({ bytes, input } = readModel(modelPath));
  } catch (error) {
    return statusFailure(modelPath, `模型文件无法读取或解析：${error.message}`, [{
      severity: 'error',
      code: 'input/read',
      message: error.message,
    }]);
  }
  const prepared = prepareModel(input);
  if (!prepared.ok) {
    return statusFailure(modelPath, 'IDEF0 模型校验失败，未改动状态。',
      prepared.diagnostics.filter((entry) => entry.severity === 'error'));
  }
  const current = prepared.model.meta.status;
  const history = prepared.model.meta.statusHistory;
  const revision = prepared.model.meta.revision;

  if (!options.set) {
    return {
      ok: true,
      command: 'status',
      model: path.resolve(modelPath),
      status: current,
      revision,
      history,
      next: STATUS_INFO[current].next,
      changed: false,
      diagnostics: prepared.diagnostics,
    };
  }

  const target = statusName(options.set);
  if (!target) {
    return statusFailure(modelPath, `未知状态 "${options.set}"。可用：${STATUS_VALUES.join(' / ')}。`);
  }
  if (target === current) {
    return statusFailure(modelPath, `模型已经是 ${target}，无需推进。`);
  }
  if (!canTransition(current, target)) {
    return statusFailure(modelPath,
      `非法状态跳级：${current} → ${target}。`,
      [{
        severity: 'error',
        code: 'model/status-transition',
        message: `按 WORKING → DRAFT → RECOMMENDED → PUBLICATION 推进；PUBLICATION 只能先回退到 WORKING 再产生新修订。`,
      }]);
  }
  const by = String(options.by || '').trim();
  const note = String(options.note || '').trim();
  if (!by) return statusFailure(modelPath, '状态推进必须提供 --by（责任人）。');
  if (!note) return statusFailure(modelPath, '状态推进必须提供 --note（原因/结论）。');
  const at = String(options.date || todayISO()).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(at)) {
    return statusFailure(modelPath, `--date "${at}" 需要 YYYY-MM-DD。`);
  }

  const modelHash = contentHash(input);
  const root = input.meta = (input.meta && typeof input.meta === 'object') ? input.meta : {};
  const rawHistory = Array.isArray(root.statusHistory) ? root.statusHistory : [];
  root.status = target;
  root.statusHistory = [
    ...rawHistory,
    { from: current, to: target, at, by, note, modelHash, revision: revision + 1 },
  ];
  root.revision = revision + 1;
  try {
    writeAtomic(path.resolve(modelPath), `${JSON.stringify(input, null, 2)}\n`);
  } catch (error) {
    return statusFailure(modelPath, `状态写回失败：${error.message}`);
  }
  const nextHistory = prepared.model.meta.statusHistory.concat([{
    from: current, to: target, at, by, note, modelHash,
  }]);
  return {
    ok: true,
    command: 'status',
    model: path.resolve(modelPath),
    changed: true,
    from: current,
    status: target,
    revision: revision + 1,
    at,
    by,
    note,
    modelHash,
    history: nextHistory,
    next: STATUS_INFO[target].next,
    diagnostics: prepared.diagnostics,
  };
}

function printStatus(receipt) {
  if (!receipt.ok) {
    console.error(`IDEF0 状态操作失败：${receipt.error}`);
    for (const entry of receipt.diagnostics ?? []) console.error(`✗ [${entry.code}] ${entry.message}`);
    return;
  }
  console.log(`IDEF0 状态：${receipt.status} · 修订 ${receipt.revision} · ${receipt.model}`);
  console.log(`  ${STATUS_INFO[receipt.status].title}：${STATUS_INFO[receipt.status].definition}`);
  if (receipt.history.length) {
    console.log('  状态历史：');
    for (const entry of receipt.history) {
      console.log(`   ${entry.at}  ${entry.from || '—'} → ${entry.to}  ${entry.by}  ${entry.note}`);
    }
  } else {
    console.log('  状态历史：尚无记录（推进状态时会写入 meta.statusHistory）。');
  }
  console.log(`  下一步：${receipt.next}`);
  if (receipt.changed) console.log(`已写回：${receipt.model}`);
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

  if (command === 'status') {
    const options = readOptions(rest, new Set(['--json', '--set', '--by', '--note', '--date']));
    if (!options) return;
    if (options.positionals.length !== 1) {
      fail(`status 需要一个模型文件。\n\n${USAGE}`);
      return;
    }
    const receipt = runStatus(options.positionals[0], options);
    if (options.json) console.log(JSON.stringify(receipt, null, 2));
    else printStatus(receipt);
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
