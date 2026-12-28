// Linux Lab build: joins src/css/*.css and src/js/*.js (in file-name order) into ONE html file.
// Usage: node linux/build.js   ->  dist/Linux-Lab.html
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = __dirname;
const list = (dir, ext) => fs.readdirSync(path.join(root, dir)).filter(f => f.endsWith(ext)).sort().map(f => path.join(dir, f));
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

const css = list('src/css', '.css').map(read).join('\n');
const js = '(function(){"use strict";\n' + list('src/js', '.js').map(f => `// ===== ${f.replace(/\\/g, '/')}\n` + read(f)).join('\n') + '\n})();';

// Syntax check before writing the page.
const distDir = path.resolve(root, '..', 'dist');
const tmp = path.join(distDir, '.check.js');
fs.mkdirSync(distDir, { recursive: true });
fs.writeFileSync(tmp, js);
try { execFileSync(process.execPath, ['--check', tmp], { stdio: 'inherit' }); }
catch (e) { console.error('Syntax error, page not written.'); process.exit(1); }
fs.unlinkSync(tmp);

const html = read('src/index.html').replace('/*CSS*/', () => css).replace('/*JS*/', () => js.replace(/<\/script/gi, '<\\/script'));
const out = path.join(distDir, 'Linux-Lab.html');
fs.writeFileSync(out, html);
console.log(`Wrote ${out} (${(html.length / 1024).toFixed(0)} KB)`);
