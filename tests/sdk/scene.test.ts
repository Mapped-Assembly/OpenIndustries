import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { parseAsset } from '../../src/sdk/assets';
import { loadScene, parseScene, serializeScene, editScene, makeManifest } from '../../src/sdk/scene';
import { compileSpaceIR, validateSpaceIR } from '../../src/sdk/space-ir';

const fixture = JSON.parse(await readFile(new URL('../../packages/space-ir/fixtures/SPACE-001.json', import.meta.url), 'utf8'));

test('deterministic SpaceIR compilation and complete portable scene roundtrip', async () => {
  const original = structuredClone(fixture);
  const a = await compileSpaceIR(fixture);
  const b = await compileSpaceIR(fixture);
  assert.deepEqual(a, b);
  assert.deepEqual(fixture, original);
  const encoded = serializeScene(a.workspace);
  const restored = await loadScene(encoded);
  assert.equal(serializeScene(restored), encoded);
  assert.deepEqual(restored.items.map(i => i.asset.parts), a.workspace.items.map(i => i.asset.parts));
  const edited = editScene(encoded, draft => { draft.instances[0].position[0] += 1; });
  assert.notEqual(edited.instances[0].position[0], parseScene(encoded).instances[0].position[0]);
  assert.throws(() => editScene(encoded, draft => { draft.units = 'mm' as 'm'; }));
  const invalid = structuredClone(fixture); invalid.frames[0].units = 'px';
  assert.equal(validateSpaceIR(invalid).valid, false);
  await assert.rejects(compileSpaceIR(invalid));
});

test('explicit resolver: missing, corrupt and mismatched assets fail without placeholders', async () => {
  const { workspace } = await compileSpaceIR(fixture);
  const manifest = makeManifest(workspace);
  await assert.rejects(loadScene(manifest), /Missing geometry/);
  const sources = new Map(workspace.items.map(i => [i.asset.id, i.asset]));
  const calls: string[] = [];
  const loaded = await loadScene(manifest, async ref => {
    calls.push(ref.id);
    return sources.get(ref.id);
  });
  assert.equal(calls.length, sources.size);
  assert.ok(loaded.items.every(i => !i.missing));
  await assert.rejects(loadScene(manifest, async ref => ({ ...sources.get(ref.id), units: 'mm' })), /portable asset/);
  await assert.rejects(loadScene(manifest, async ref => {
    const asset = structuredClone(sources.get(ref.id)!); asset.source.digest = 'wrong'; return asset;
  }), /Source revision mismatch/);
  await assert.rejects(loadScene(manifest, async () => { throw new Error('offline'); }), /offline/);
  assert.throws(() => parseScene({ ...manifest, instances: [...manifest.instances, manifest.instances[0]] }), /Invalid scene instance/);
  const portable = makeManifest(workspace, true);
  portable.bundledAssets!.push(portable.bundledAssets![0]);
  assert.throws(() => parseScene(portable), /duplicate bundled/);
});

test('asset validation preserves coordinates and does not modify inputs', async () => {
  const { workspace } = await compileSpaceIR(fixture);
  const asset = structuredClone(workspace.items[0].asset);
  asset.parts[0].vertices = asset.parts[0].vertices.map(v => v + 12);
  const original = structuredClone(asset);
  const parsed = parseAsset(asset);
  assert.deepEqual(parsed.parts, original.parts);
  assert.deepEqual(asset, original);
  parsed.parts[0].vertices[0] = -500;
  assert.deepEqual(asset, original);
  asset.parts[0].indices[0] = 99999999;
  assert.throws(() => parseAsset(asset), /triangle indices/);
});

test('versioned assets require the exact version resolver binding', async () => {
  const { workspace } = await compileSpaceIR(fixture);
  const version = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  workspace.items = [workspace.items[0]];
  workspace.items[0].cloudVersionId = version;
  const manifest = makeManifest(workspace, false);
  const calls: (string | undefined)[] = [];
  const loaded = await loadScene(manifest, async (_ref, versionId) => {
    calls.push(versionId); return workspace.items[0].asset;
  });
  assert.deepEqual(calls, [version]);
  assert.equal(loaded.items[0].cloudVersionId, version);
  assert.equal(serializeScene(await loadScene(serializeScene(workspace))), serializeScene(workspace));
});
