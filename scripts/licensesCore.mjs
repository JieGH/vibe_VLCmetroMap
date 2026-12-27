// The open source packages that end up in the app, with their licence texts (#410). Walks the production dependency
// tree from package.json (dependencies and optionalDependencies, never devDependencies) through node_modules.
import fs from 'node:fs';
import path from 'node:path';

const read = (f) => fs.readFileSync(f, 'utf8');

function findPackageDir(name, from) {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) return candidate;
    if (dir === path.dirname(dir)) return null;
  }
}

const licenseOf = (pkg) => (typeof pkg.license === 'string' ? pkg.license : pkg.license?.type) || (pkg.licenses || []).map((l) => l.type).join(' OR ') || 'unknown';

// The package's own file, else the licence part of its README, else the publisher's file kept in scripts/licenses/.
function textOf(dir, name) {
  const files = fs.readdirSync(dir);
  const own = files.find((f) => /^(licen[sc]e|copying)(\.|$)/i.test(f));
  if (own) return read(path.join(dir, own)).trim();
  const readme = files.find((f) => /^readme(\.|$)/i.test(f));
  const part = readme && read(path.join(dir, readme)).match(/^#+ *licen[sc]e[^\n]*\n([\s\S]*?copyright[\s\S]*?)(?=\n#|(?![\s\S]))/im);
  if (part) return part[1].trim();
  const kept = new URL(`./licenses/${name.replace('/', '__')}.txt`, import.meta.url);
  if (fs.existsSync(kept)) return fs.readFileSync(kept, 'utf8').trim();
  throw new Error(`${name} has no licence text: add its publisher's file as scripts/licenses/${name.replace('/', '__')}.txt`);
}

/** @returns {{name: string, version: string, license: string, text: string}[]} sorted by name; a font file counts like a package */
export function collectLicenses(root, fonts = []) {
  const out = new Map();
  const visit = (name, from, optional) => {
    const dir = findPackageDir(name, from);
    if (!dir) { if (optional) return; throw new Error(`${name} is a dependency but is not installed`); }
    const pkg = JSON.parse(read(path.join(dir, 'package.json')));
    if (name.startsWith('@types/')) return; // type declarations: nothing of them is in the app
    if (out.has(`${pkg.name}@${pkg.version}`)) return;
    out.set(`${pkg.name}@${pkg.version}`, { name: pkg.name, version: pkg.version, license: licenseOf(pkg), text: textOf(dir, pkg.name) });
    for (const dep of Object.keys(pkg.dependencies || {})) visit(dep, dir, false);
    for (const dep of Object.keys(pkg.optionalDependencies || {})) visit(dep, dir, true);
  };
  const top = JSON.parse(read(path.join(root, 'package.json')));
  for (const dep of Object.keys(top.dependencies || {})) visit(dep, root, false);
  for (const f of fonts) out.set(f.name, { version: '', ...f, text: read(path.join(root, f.file)).trim() });
  return [...out.values()].map(({ file: _file, ...p }) => p).sort((a, b) => a.name.localeCompare(b.name));
}
