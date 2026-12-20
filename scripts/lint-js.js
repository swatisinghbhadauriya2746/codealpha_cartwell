import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const dirs = ['.', 'middleware', 'public/js', 'scripts'];
const files = [];

for (const dir of dirs) {
  const fullDir = path.resolve(process.cwd(), dir);
  if (!fs.existsSync(fullDir)) continue;
  for (const entry of fs.readdirSync(fullDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.js') && !entry.name.startsWith('vite.config')) {
      files.push(path.join(fullDir, entry.name));
    }
  }
}

let hasError = false;
for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (err) {
    hasError = true;
    console.error(`Syntax error in ${file}:`);
    console.error(err.stderr?.toString() || err.message);
  }
}

if (hasError) {
  process.exit(1);
}
console.log(`Checked ${files.length} JavaScript files with zero syntax errors.`);
