import { copyFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

// Resolve the dependency through Node so npm hoisting and packed installs work.
const require = createRequire(import.meta.url);
const source = dirname(require.resolve('occt-import-js'));
const target = new URL('../public/vendor/', import.meta.url);
await mkdir(target, { recursive: true });
for (const file of ['occt-import-js.js', 'occt-import-js.wasm']) {
  await copyFile(join(source, file), new URL(file, target));
}
