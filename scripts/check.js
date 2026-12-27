import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const codeRoots = ['src', 'public/js', 'tests'];
const htmlRoot = path.join(root, 'public');
const failures = [];
const jsFiles = [];

function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(fullPath);
    else if (entry.isFile() && entry.name.endsWith('.js')) jsFiles.push(fullPath);
  }
}

for (const directory of codeRoots) walk(path.join(root, directory));
for (const file of jsFiles) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    failures.push(`${path.relative(root, file)}\n${result.stderr || result.stdout}`);
  }
}

for (const entry of fs.readdirSync(htmlRoot, { withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith('.html')) continue;
  const htmlPath = path.join(htmlRoot, entry.name);
  const html = fs.readFileSync(htmlPath, 'utf8');
  const references = [...html.matchAll(/(?:src|href)=["'](\/(?:css|js|assets)\/[^"']+)["']/g)];
  for (const match of references) {
    const assetPath = path.join(root, 'public', match[1].slice(1));
    if (!fs.existsSync(assetPath)) failures.push(`${entry.name}: missing asset ${match[1]}`);
  }
}

if (failures.length) {
  process.stderr.write(`Project checks failed (${failures.length} issue${failures.length === 1 ? '' : 's'}):\n\n${failures.join('\n\n')}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Project checks passed: ${jsFiles.length} JavaScript files parsed; local HTML assets verified.\n`);
}
