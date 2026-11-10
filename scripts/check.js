// Build verification intentionally does not connect to a database or run migrations.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.join(__dirname, '..');
let count = 0;
function checkDirectory(directory, module = false) {
  for (const entry of fs.readdirSync(path.join(root, directory), { withFileTypes: true })) {
    const relative = path.join(directory, entry.name);
    if (entry.isDirectory()) checkDirectory(relative, module);
    else if (entry.name.endsWith('.js')) {
      const result = spawnSync(process.execPath, ['--input-type=' + (module ? 'module' : 'commonjs'), '--check'], {
        input: fs.readFileSync(path.join(root, relative), 'utf8'), encoding: 'utf8',
      });
      if (result.status !== 0) throw new Error(relative + '\n' + result.stderr);
      count++;
    }
  }
}
checkDirectory('src');
checkDirectory('public', true);
checkDirectory('scripts');
for (const file of ['package.json', 'package-lock.json', 'vercel.json']) {
  JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
}
for (const file of ['index.html', 'script.js', 'style.css', 'blue.css', 'assets/mark.svg']) {
  if (!fs.existsSync(path.join(root, 'public', file))) throw new Error('Missing public asset: ' + file);
}
console.log(`Syntax OK: ${count} JavaScript files; JSON and public assets OK.`);
