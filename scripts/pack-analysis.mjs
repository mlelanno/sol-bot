#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_FILE = path.join(ROOT_DIR, 'analysis-bundle.md');
const SESSIONS_DIR = path.join(ROOT_DIR, 'docs', 'sessions');

function readTextSafe(relPath, maxChars = 14000) {
  const full = path.join(ROOT_DIR, relPath);
  if (!fs.existsSync(full)) return '';
  const raw = fs.readFileSync(full, 'utf8');
  if (raw.length <= maxChars) return raw;
  return `${raw.slice(0, maxChars)}\n\n<!-- [Truncated at ${maxChars} chars for prompt budget] -->`;
}

const sections = [];
sections.push('# TrenchDesk Analysis Bundle');
sections.push(`Generated at: ${new Date().toISOString()}\n`);

const codebaseMap = readTextSafe('docs/CODEBASE_MAP.md', 20000);
if (codebaseMap) {
  sections.push(codebaseMap);
}

const exp16 = readTextSafe('docs/EXPERIMENT_16_BOTS_4X4.md', 12000);
if (exp16) {
  sections.push('---\n## Active Protocol: docs/EXPERIMENT_16_BOTS_4X4.md\n');
  sections.push(exp16);
}

if (fs.existsSync(SESSIONS_DIR)) {
  const sessionFiles = fs
    .readdirSync(SESSIONS_DIR)
    .filter((f) => (f.endsWith('.md') || f.endsWith('.json')) && f.toLowerCase() !== 'readme.md')
    .sort()
    .slice(-10);

  if (sessionFiles.length > 0) {
    sections.push('---\n## Session Reports Found in docs/sessions/\n');
    for (const file of sessionFiles) {
      const content = readTextSafe(path.join('docs', 'sessions', file), 16000);
      sections.push(`### ${file}\n`);
      sections.push(file.endsWith('.json') ? `\`\`\`json\n${content}\n\`\`\`` : content);
    }
  } else {
    sections.push('---\n*No session .md/.json files found in `docs/sessions/` yet.*\n');
  }
}

const pkg = readTextSafe('package.json', 4000);
if (pkg) {
  sections.push('---\n## package.json\n```json\n' + pkg + '\n```');
}

fs.writeFileSync(OUTPUT_FILE, sections.join('\n\n'), 'utf8');
console.log(`Generated ${path.relative(ROOT_DIR, OUTPUT_FILE)} (${Math.round(fs.statSync(OUTPUT_FILE).size / 1024)} KB)`);
