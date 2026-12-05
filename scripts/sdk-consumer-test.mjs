import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, copyFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'vite';

const root = process.cwd();
const consumer = await mkdtemp(join(tmpdir(), 'oi-sdk-consumer-'));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
/** Run a command with no source checkout in the consumer's resolution paths. */
function run(command, args, cwd = consumer) {
  if (command === npm && process.env.npm_execpath) {
    return execFileSync(process.execPath, [process.env.npm_execpath, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], timeout: 180000 });
  }
  const shell = process.platform === 'win32' && command === npm;
  return execFileSync(command, shell ? args.map(arg => `"${arg}"`) : args, { cwd, shell, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], timeout: 180000 });
}
try {
  const packed = JSON.parse(run(npm, ['pack', '--ignore-scripts', '--json', '--pack-destination', consumer], root))[0];
  assert.ok(packed.bundled.includes('@forma/runtime'));
  assert.ok(!packed.files.some(file => /server\/(simulation|game-|local-scene)|services\/embodied/.test(file.path)));
  for (const entry of ['scene', 'assets', 'space-ir', 'renderer', 'sensors', 'runtime', 'rust']) {
    assert.ok(packed.files.some(file => file.path === `dist-sdk/${entry}.js`));
    assert.ok(packed.files.some(file => file.path === `dist-sdk/types/src/sdk/${entry}.d.ts`));
  }
  assert.ok(packed.files.some(file => file.path === 'node_modules/@forma/runtime/index.js'));
  await writeFile(join(consumer, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  console.log('Installing packed artifact in', consumer);
  run(npm, ['install', '--no-audit', '--no-fund', join(consumer, packed.filename), 'typescript@5.9.3', '@types/node@22']);
  await assert.rejects(access(join(consumer, 'node_modules/@supabase/supabase-js')));
  await copyFile(join(root, 'packages/space-ir/fixtures/SPACE-001.json'), join(consumer, 'space.json'));
  await writeFile(join(consumer, 'consumer.mjs'), `
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseScene, loadScene, serializeScene } from 'open-industries/scene';
import { parseAsset } from 'open-industries/assets';
import { compileSpaceIR } from 'open-industries/space-ir';
import { createViewport } from 'open-industries/renderer';
import { RustSceneSession } from 'open-industries/rust';
assert.equal(typeof RustSceneSession, 'function');
import { openRuntime, openWorkerRuntime } from 'open-industries/runtime';
assert.equal(typeof openRuntime, 'function');
assert.equal(typeof openWorkerRuntime, 'function');
import { validateImageSize } from 'open-industries/sensors';
assert.equal(typeof document, 'undefined');
const compiled = await compileSpaceIR(JSON.parse(await readFile('space.json', 'utf8')));
const serialized = serializeScene(compiled.workspace);
assert.equal(serializeScene(await loadScene(serialized)), serialized);
assert.ok(parseScene(serialized).instances.length > 0);
assert.ok(parseAsset(compiled.workspace.items[0].asset).parts.length > 0);
assert.equal(typeof createViewport, 'function');
assert.throws(() => validateImageSize(0, 10));
assert.throws(() => parseScene({...JSON.parse(serialized), room:[0,0,0]}));
`);
  run(process.execPath, ['consumer.mjs']);
  // Verify the bundled private dependency is physically complete and resolvable.
  run(process.execPath, ['node_modules/open-industries/cli/openindustries.mjs', '--help']);
  assert.ok((await readFile(join(consumer, 'node_modules/open-industries/public/vendor/occt-import-js.wasm'))).length > 1000);
  // Packaged forwarding fails closed without a configured Rust authority.
  await writeFile(join(consumer, 'local.mjs'), `
import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
for (const key of Object.keys(process.env)) if (key.startsWith('OI_') || key.startsWith('ASTRA_')) delete process.env[key];
const { callRustTool } = await tsImport('./node_modules/open-industries/server/mcp-rust.ts', import.meta.url);
await assert.rejects(callRustTool('astra.rust_scene_snapshot', {}), error => error.code === 'NOT_CONFIGURED');
`);
  run(process.execPath, ['local.mjs']);

  await writeFile(join(consumer, 'consumer.ts'), `
import { loadScene, serializeScene, type Workspace } from 'open-industries/scene';
import { parseAsset, type Asset } from 'open-industries/assets';
import { compileSpaceIR, type SpaceIR } from 'open-industries/space-ir';
import { createViewport, type ViewportFrame } from 'open-industries/renderer';
import { RustSceneSession, type RustAssetJobRequest, type RustAssetPublication } from 'open-industries/rust';
export const submitAsset = (session: RustSceneSession, job: RustAssetJobRequest) => session.submitAssetJob(job);
export const publishAsset = (session: RustSceneSession, request: RustAssetPublication) => session.publishAsset(request);
import type { SyntheticCameraObservation } from 'open-industries/sensors';
export async function consume(input: SpaceIR, host: HTMLElement): Promise<SyntheticCameraObservation> {
  const compiled = await compileSpaceIR(input);
  const world: Workspace = await loadScene(serializeScene(compiled.workspace));
  const asset: Asset = parseAsset(world.items[0].asset);
  const frame: ViewportFrame = { sceneId: input.id, revision: input.revision, room: world.room, instances: [] };
  const view = createViewport(host, frame);
  const result = view.capture(); view.dispose(); void asset; return result;
}
`);
  run(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit', '--strict', '--module', 'NodeNext', '--moduleResolution', 'NodeNext', '--target', 'ES2022', 'consumer.ts']);
  await writeFile(join(consumer, 'browser.ts'), `
export * from 'open-industries/scene';
export * from 'open-industries/assets';
export * from 'open-industries/space-ir';
export * from 'open-industries/renderer';
export * from 'open-industries/sensors';
export * from 'open-industries/runtime';
`);
  await build({ configFile: false, root: consumer, logLevel: 'warn', build: { write: false, lib: { entry: resolve(consumer, 'browser.ts'), formats: ['es'] } }, plugins: [{
    name: 'assert-portable-graph',
    generateBundle() {
      for (const id of this.getModuleIds()) {
        assert.ok(!id.includes(root), `Consumer reached checkout: ${id}`);
        // Emscripten's Node-only loader branches are replaced with an empty Vite shim.
        // Actual browser execution is covered by wasm-runtime-test.mjs.
        if (id === '__vite-browser-external') continue;
        assert.doesNotMatch(id, /supabase|cloud-storage|react-dom|express|node:/);
      }
    },
  }] });
  if (process.argv.includes('--browser')) {
    const { testBrowserConsumer } = await import('./sdk-browser-consumer.mjs');
    await testBrowserConsumer(consumer);
  }
  console.log(JSON.stringify({ passed: true, packedBytes: packed.size, unpackedBytes: packed.unpackedSize, files: packed.files.length, bundled: packed.bundled }));
} finally { await rm(consumer, { recursive: true, force: true }); }
