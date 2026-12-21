import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

/** Use separate processes and fresh SQLite files so caches cannot conceal nondeterminism. */
function regenerate(): string {
  return execFileSync(process.execPath, ['--import', 'tsx', 'scripts/export-resource-events.mjs'], {
    cwd: new URL('../../', import.meta.url),
    encoding: 'utf8',
  });
}

test('P0 resource, event and job traces replay exactly from two clean starts', () => {
  const expected = readFileSync(
    new URL('../../fixtures/portability/resource-events.json', import.meta.url),
    'utf8',
  );
  const first = regenerate();
  assert.equal(regenerate(), first, 'independent captures diverged');
  assert.deepEqual(JSON.parse(first), JSON.parse(expected));
});
