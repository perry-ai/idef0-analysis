#!/usr/bin/env node
// Build a self-contained Agent Skill zip.
//
// The archive has one top-level directory, `idef0-analysis/`, with SKILL.md at
// its root and the CLI, renderer, schema, templates, references, examples and
// documentation needed to use the Skill without cloning the repository.
//
// Usage: node scripts/pack-skill.mjs [output-dir]
// Output: <output-dir>/idef0-analysis-skill-<version>.zip
//         <output-dir>/idef0-analysis-skill-<version>.zip.sha256

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const skill = fs.readFileSync(path.join(root, 'SKILL.md'), 'utf8');
const outDir = path.resolve(process.argv[2] || path.join(root, 'dist'));
const prefix = 'idef0-analysis';

const frontmatter = skill.match(/^---\n([\s\S]*?)\n---/u);
const skillName = frontmatter?.[1].match(/^name:\s*(\S+)\s*$/mu)?.[1];
const skillVersion = frontmatter?.[1].match(/^\s+version:\s*"([^"]+)"\s*$/mu)?.[1];
if (skillName !== pkg.name) throw new Error(`SKILL.md name does not match package name (${skillName} != ${pkg.name})`);
if (skillVersion !== pkg.version) throw new Error(`SKILL.md version does not match package version (${skillVersion} != ${pkg.version})`);

const includes = [
  'SKILL.md',
  'README.md',
  'README.zh-CN.md',
  'LICENSE',
  'CHANGELOG.md',
  'package.json',
  'bin',
  'lib',
  'schema',
  'templates',
  'references',
  'examples',
  'docs',
];

function collect(relative) {
  const absolute = path.join(root, relative);
  if (!fs.existsSync(absolute)) throw new Error(`missing include: ${relative}`);
  const entries = [];
  const visit = (current) => {
    const stat = fs.statSync(current);
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(current).sort()) visit(path.join(current, name));
      return;
    }
    entries.push(path.relative(root, current).split(path.sep).join('/'));
  };
  visit(absolute);
  return entries.filter((entry) => !entry.split('/').some((part) => part === 'node_modules' || part === '.DS_Store'));
}

const files = [...new Set(includes.flatMap(collect))].sort();
const manifest = {
  name: pkg.name,
  version: pkg.version,
  entry: 'SKILL.md',
  cli: 'bin/idef0.mjs',
  node: pkg.engines?.node || '>=18',
  license: pkg.license,
};

// Minimal deterministic-enough ZIP writer (store/deflate, UTF-8 names).
const crcTable = new Uint32Array(256);
for (let index = 0; index < 256; index += 1) {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  crcTable[index] = value >>> 0;
}
function crc32(buffer) {
  let value = 0xffffffff;
  for (const byte of buffer) value = crcTable[(value ^ byte) & 0xff] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}
function dosDateTime(date) {
  const year = Math.max(1980, date.getUTCFullYear());
  const time = (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1);
  const day = ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate();
  return { time, date: day };
}
const now = new Date();
const dos = dosDateTime(now);
const localParts = [];
const centralParts = [];
let offset = 0;
let count = 0;

function addEntry(name, data, isDirectory = false) {
  const nameBytes = Buffer.from(name, 'utf8');
  const method = isDirectory ? 0 : 8;
  const compressed = isDirectory ? Buffer.alloc(0) : deflateRawSync(data, { level: 9 });
  const useDeflate = !isDirectory && compressed.length < data.length;
  const payload = useDeflate ? compressed : data;
  const actualMethod = useDeflate ? 8 : 0;
  const crc = isDirectory ? 0 : crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0x0800, 6);
  local.writeUInt16LE(actualMethod, 8);
  local.writeUInt16LE(dos.time, 10);
  local.writeUInt16LE(dos.date, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(payload.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBytes.length, 26);
  local.writeUInt16LE(0, 28);
  localParts.push(local, nameBytes, payload);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(actualMethod, 10);
  central.writeUInt16LE(dos.time, 12);
  central.writeUInt16LE(dos.date, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(payload.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBytes.length, 28);
  central.writeUInt16LE(0, 30);
  central.writeUInt16LE(0, 32);
  central.writeUInt16LE(0, 34);
  central.writeUInt16LE(0, 36);
  central.writeUInt32LE(isDirectory ? (0o040755 << 16) >>> 0 : (0o100644 << 16) >>> 0, 38);
  central.writeUInt32LE(offset, 42);
  centralParts.push(central, nameBytes);

  offset += local.length + nameBytes.length + payload.length;
  count += 1;
}

const directories = new Set([`${prefix}/`]);
for (const file of files) {
  const parts = file.split('/');
  for (let index = 1; index < parts.length; index += 1) directories.add(`${prefix}/${parts.slice(0, index).join('/')}/`);
}
for (const directory of [...directories].sort()) addEntry(directory, Buffer.alloc(0), true);

for (const file of files) {
  addEntry(`${prefix}/${file}`, fs.readFileSync(path.join(root, file)));
}
addEntry(`${prefix}/skill-manifest.json`, Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8'));

const central = Buffer.concat(centralParts);
const eocd = Buffer.alloc(22);
eocd.writeUInt32LE(0x06054b50, 0);
eocd.writeUInt16LE(0, 4);
eocd.writeUInt16LE(0, 6);
eocd.writeUInt16LE(count, 8);
eocd.writeUInt16LE(count, 10);
eocd.writeUInt32LE(central.length, 12);
eocd.writeUInt32LE(offset, 16);
eocd.writeUInt16LE(0, 20);

const zip = Buffer.concat([...localParts, central, eocd]);
fs.mkdirSync(outDir, { recursive: true });
const zipPath = path.join(outDir, `${prefix}-skill-${pkg.version}.zip`);
fs.writeFileSync(zipPath, zip);
const digest = createHash('sha256').update(zip).digest('hex');
fs.writeFileSync(`${zipPath}.sha256`, `${digest}  ${path.basename(zipPath)}\n`);

console.log(`packed ${count} entries → ${zipPath}`);
console.log(`size ${(zip.length / 1024).toFixed(1)} KiB · sha256 ${digest}`);
