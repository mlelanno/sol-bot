#!/usr/bin/env node
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function collectTestFiles(dir, acc = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      collectTestFiles(full, acc);
    } else if (entry.name.endsWith('.test.ts')) {
      acc.push(path.relative(ROOT_DIR, full));
    }
  }
  return acc;
}

const files = [
  ...collectTestFiles(path.join(ROOT_DIR, 'tests')),
].sort();

if (files.length === 0) {
  console.error('No *.test.ts files found under tests/.');
  process.exit(1);
}

const binName = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const result = spawnSync(binName, ['--no-install', 'tsx', '--test', ...files], {
  cwd: ROOT_DIR,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

process.exit(result.status ?? 1);
