// Build the single-file editor without a bundler dependency.
//
// Source stays modular: the browser UI shell is editor/public/index.html, the
// UI code is editor/public/app.js, the browser API bridge is editor/standalone.mjs,
// and all rendering rules come from the shared lib/*.mjs modules. This file
// resolves that module graph, converts it to a small in-page registry, and
// inlines the result with the editor CSS into one HTML document.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { editorPreviewCss } from './core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NAMED_IMPORT = /^import\s*\{([^}]*)\}\s+from\s+['"]([^'"]+)['"];?\s*$/u;
const NAMESPACE_IMPORT = /^import\s*\*\s*as\s+([A-Za-z_$][\w$]*)\s+from\s+['"]([^'"]+)['"];?\s*$/u;
const SIDE_EFFECT_IMPORT = /^import\s*['"]([^'"]+)['"];?\s*$/u;
const EXPORT_DECLARATION = /^export\s+(const|let|var|function|async\s+function|class)\s+([A-Za-z_$][\w$]*)/u;
const EXPORT_LIST = /^export\s*\{([^}]*)\};?\s*$/u;

function normalizeImports(source) {
  return source.replace(
    /^import\s+([\s\S]*?)\s+from\s+(['"])([^'"]+)\2;?[ \t]*$/gmu,
    (match, clause, quote, specifier) => (
      `import ${clause.replace(/\s+/gu, ' ').trim()} from ${quote}${specifier}${quote};`
    ),
  );
}

function toModuleId(root, file) {
  return path.relative(root, file).split(path.sep).join('/');
}

function resolveImport(root, fromFile, specifier) {
  if (!specifier.startsWith('.')) {
    throw new Error(`${toModuleId(root, fromFile)} imports non-relative module "${specifier}"; the single-file editor must be browser-safe`);
  }
  const target = path.resolve(path.dirname(fromFile), specifier);
  if (!target.startsWith(`${root}${path.sep}`)) {
    throw new Error(`${toModuleId(root, fromFile)} imports outside the repository: ${specifier}`);
  }
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
    throw new Error(`${toModuleId(root, fromFile)} imports missing file: ${specifier}`);
  }
  return target;
}

function importSpecifiers(source, file) {
  const specifiers = [];
  for (const line of source.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('import ')) continue;
    const named = trimmed.match(NAMED_IMPORT);
    if (named) {
      specifiers.push(named[2]);
      continue;
    }
    const namespace = trimmed.match(NAMESPACE_IMPORT);
    if (namespace) {
      specifiers.push(namespace[2]);
      continue;
    }
    const sideEffect = trimmed.match(SIDE_EFFECT_IMPORT);
    if (sideEffect) {
      specifiers.push(sideEffect[1]);
      continue;
    }
    throw new Error(`Unsupported import in ${file}: ${trimmed}`);
  }
  return specifiers;
}

function collectModules(root, entry) {
  const modules = new Map();
  function visit(file) {
    if (modules.has(file)) return;
    const source = normalizeImports(fs.readFileSync(file, 'utf8'));
    const dependencies = importSpecifiers(source, file)
      .map((specifier) => resolveImport(root, file, specifier));
    modules.set(file, {
      file,
      id: toModuleId(root, file),
      source,
      dependencies,
    });
    for (const dependency of dependencies) visit(dependency);
  }
  visit(entry);
  return [...modules.values()].sort((left, right) => left.id.localeCompare(right.id));
}

function transformNamedImports(specifiers) {
  return specifiers
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const parts = entry.split(/\s+as\s+/u).map((part) => part.trim());
      if (!parts.length || parts.length > 2) {
        throw new Error(`Unsupported import specifier: ${entry}`);
      }
      return parts.length === 1 ? parts[0] : `${parts[0]}: ${parts[1]}`;
    })
    .join(', ');
}

function exportPairs(specifiers) {
  return specifiers
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const parts = entry.split(/\s+as\s+/u).map((part) => part.trim());
      if (!parts.length || parts.length > 2) {
        throw new Error(`Unsupported export specifier: ${entry}`);
      }
      return { local: parts[0], exported: parts[1] || parts[0] };
    });
}

function transformModule(root, module) {
  const lines = module.source.split(/\r?\n/u);
  const output = [];
  const exports = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('import ')) {
      const indent = line.slice(0, line.length - line.trimStart().length);
      const named = trimmed.match(NAMED_IMPORT);
      if (named) {
        const target = resolveImport(root, module.file, named[2]);
        const names = transformNamedImports(named[1]);
        output.push(`${indent}var { ${names} } = __idef0Require(${JSON.stringify(toModuleId(root, target))});`);
        continue;
      }
      const namespace = trimmed.match(NAMESPACE_IMPORT);
      if (namespace) {
        const target = resolveImport(root, module.file, namespace[2]);
        output.push(`${indent}var ${namespace[1]} = __idef0Require(${JSON.stringify(toModuleId(root, target))});`);
        continue;
      }
      const sideEffect = trimmed.match(SIDE_EFFECT_IMPORT);
      if (sideEffect) {
        const target = resolveImport(root, module.file, sideEffect[1]);
        output.push(`${indent}__idef0Require(${JSON.stringify(toModuleId(root, target))});`);
        continue;
      }
      throw new Error(`Unsupported import in ${module.id}: ${trimmed}`);
    }

    if (trimmed.startsWith('export ')) {
      const list = trimmed.match(EXPORT_LIST);
      if (list) {
        exports.push(...exportPairs(list[1]));
        continue;
      }
      const declaration = trimmed.match(EXPORT_DECLARATION);
      if (!declaration) {
        throw new Error(`Unsupported export in ${module.id}: ${trimmed}`);
      }
      const local = declaration[2];
      exports.push({ local, exported: local });
      output.push(line.replace(/^(\s*)export\s+/u, '$1'));
      continue;
    }

    output.push(line);
  }

  for (const entry of exports) {
    output.push(`__idef0Exports[${JSON.stringify(entry.exported)}] = ${entry.local};`);
  }
  return output.join('\n');
}

function renderRuntime(root, modules) {
  const factories = modules.map((module) => {
    const code = transformModule(root, module);
    return `__idef0Registry[${JSON.stringify(module.id)}] = function (__idef0Exports, __idef0Require) {\n'use strict';\n${code}\n};`;
  }).join('\n\n');

  return `(function () {
'use strict';
var __idef0Registry = Object.create(null);
var __idef0Cache = Object.create(null);
function __idef0Load(id) {
  if (__idef0Cache[id]) return __idef0Cache[id];
  var factory = __idef0Registry[id];
  if (!factory) throw new Error('Missing editor module: ' + id);
  var exported = {};
  __idef0Cache[id] = exported;
  factory(exported, __idef0Load);
  return exported;
}
${factories}
__idef0Load(${JSON.stringify('editor/standalone.mjs')});
})();`;
}

function inlineScript(source) {
  // A literal </script> inside bundled source would end the inline script.
  return source.replace(/<\/script/giu, '<\\/script');
}

function replaceOnce(source, search, replacement, label) {
  if (!source.includes(search)) {
    throw new Error(`Could not find ${label} in the editor shell`);
  }
  return source.replace(search, () => replacement);
}

export function buildStandaloneEditor({ root = ROOT } = {}) {
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const entry = path.join(root, 'editor', 'standalone.mjs');
  const modules = collectModules(root, entry);
  const bundle = [
    `/* IDEF0 editor bundle generated from modular sources by scripts/build-editor.mjs. */`,
    `/* Do not edit the generated HTML; edit editor/ or lib/ and rebuild. */`,
    renderRuntime(root, modules),
  ].join('\n');
  const appJs = fs.readFileSync(path.join(root, 'editor', 'public', 'app.js'), 'utf8');
  const previewCss = editorPreviewCss();
  const styleCss = fs.readFileSync(path.join(root, 'editor', 'public', 'style.css'), 'utf8');
  if (/<\/style/iu.test(previewCss) || /<\/style/iu.test(styleCss)) {
    throw new Error('Editor CSS contains a closing style tag');
  }
  const version = packageJson.version;
  let html = fs.readFileSync(path.join(root, 'editor', 'public', 'index.html'), 'utf8');

  html = replaceOnce(
    html,
    '<html lang="zh-CN">',
    '<html lang="zh-CN" data-idef0-editor="standalone">',
    'the root html element',
  );
  html = replaceOnce(
    html,
    '<title>IDEF0 编辑器</title>',
    `<title>IDEF0 编辑器 · 单文件版 v${version}</title>\n<meta name="generator" content="idef0-analysis editor">\n<meta name="idef0-editor-version" content="${version}">`,
    'the editor title',
  );
  html = replaceOnce(
    html,
    '<link rel="stylesheet" href="/preview.css">\n<link rel="stylesheet" href="/style.css">',
    `<style>\n${previewCss}\n${styleCss}\n</style>`,
    'the editor stylesheet links',
  );
  html = replaceOnce(
    html,
    '<script src="/app.js"></script>',
    `<script>\n${inlineScript(bundle)}\n</script>\n<script>\n${inlineScript(appJs)}\n</script>`,
    'the editor app script',
  );

  return {
    html,
    version,
    entry: 'editor/standalone.mjs',
    modules: modules.map((module) => module.id),
  };
}
