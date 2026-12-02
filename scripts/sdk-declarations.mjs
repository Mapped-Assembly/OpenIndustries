import { readdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Make emitted relative type references resolve under NodeNext as well as bundlers. */
async function fixDeclarations(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await fixDeclarations(path);
    else if (entry.name.endsWith('.d.ts') || entry.name.endsWith('.d.mts')) {
      const source = await readFile(path, 'utf8');
      await writeFile(path, source.replace(/(from\s+|import\s*\()(['"])(\.{1,2}\/[^'"]+)\2/g,
        (match, prefix, quote, specifier) => /\.(?:js|mjs|json)$/.test(specifier) ? match : `${prefix}${quote}${specifier}.js${quote}`));
    }
  }
}
await fixDeclarations(fileURLToPath(new URL('../dist-sdk/types/', import.meta.url)));

// TypeScript does not copy hand-authored declaration inputs into outDir.
await copyFile(new URL('../src/lib/portable-data.d.mts', import.meta.url), new URL('../dist-sdk/types/src/lib/portable-data.d.mts', import.meta.url));
