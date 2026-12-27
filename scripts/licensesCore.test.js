import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { collectLicenses } from './licensesCore.mjs';

const put = (root, rel, content) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), content); };

describe('collectLicenses', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lic-'));
  put(root, 'package.json', JSON.stringify({ dependencies: { a: '1' }, devDependencies: { dev: '1' } }));
  put(root, 'node_modules/a/package.json', JSON.stringify({ name: 'a', version: '1.0.0', license: 'MIT', dependencies: { b: '1' } }));
  put(root, 'node_modules/a/LICENSE', 'licence of a\n');
  put(root, 'node_modules/b/package.json', JSON.stringify({ name: 'b', version: '2.0.0', license: 'ISC', optionalDependencies: { missing: '1' } }));
  put(root, 'node_modules/b/README.md', '# b\n\nHow to use it.\n\n## License (ISC)\n\nCopyright (c) someone\n\nPermission is granted.\n\n## More\n');
  put(root, 'node_modules/dev/package.json', JSON.stringify({ name: 'dev', version: '1.0.0', license: 'MIT' }));
  put(root, 'f/OFL.txt', 'font licence');

  it('takes the production tree only, with the licence texts, and a font like a package', () => {
    const list = collectLicenses(root, [{ name: 'Font', license: 'OFL-1.1', file: 'f/OFL.txt' }]);
    expect(list.map((p) => p.name)).toEqual(['a', 'b', 'Font'].sort((x, y) => x.localeCompare(y)));
    expect(list.find((p) => p.name === 'a')).toEqual({ name: 'a', version: '1.0.0', license: 'MIT', text: 'licence of a' });
    expect(list.find((p) => p.name === 'b').text).toBe('Copyright (c) someone\n\nPermission is granted.'); // from its README
  });

  it('stops the build when a package has no licence text anywhere', () => {
    put(root, 'package.json', JSON.stringify({ dependencies: { bare: '1' } }));
    put(root, 'node_modules/bare/package.json', JSON.stringify({ name: 'bare', version: '1.0.0', license: 'MIT' }));
    expect(() => collectLicenses(root)).toThrow(/scripts\/licenses\/bare\.txt/);
  });

  it('stops the build when a dependency is not installed', () => {
    put(root, 'package.json', JSON.stringify({ dependencies: { gone: '1' } }));
    expect(() => collectLicenses(root)).toThrow(/gone/);
  });
});
