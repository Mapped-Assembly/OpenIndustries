import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, copyFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { inspectRuntime, requireOperation } from './wasm-profile.mjs';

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
  assert.ok(packed.bundled.includes('@openindustries/material-science'));
  for (const entry of ['scene', 'assets', 'space-ir', 'renderer', 'sensors', 'runtime', 'openforma', 'rust', 'rust-runtime']) {
    assert.ok(packed.files.some(file => file.path === `dist-sdk/${entry}.js`));
    assert.ok(packed.files.some(file => file.path === `dist-sdk/types/src/sdk/${entry}.d.ts`));
  }
  assert.ok(packed.files.some(file => file.path === 'node_modules/@openindustries/material-science/dist/engine.js'));
  await writeFile(join(consumer, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  console.log('Installing packed artifact in', consumer);
  run(npm, ['install', '--no-audit', '--no-fund', join(consumer, packed.filename), 'typescript@5.9.3', '@types/node@22']);
  await assert.rejects(access(join(consumer, 'node_modules/@supabase/supabase-js')));
  assert.ok(packed.bundled.includes('@forma/runtime'));
  const profile = await inspectRuntime(join(consumer, 'node_modules/open-industries/node_modules/@forma/runtime'), 'npm');
  requireOperation(profile, 'advance');
  assert.throws(() => requireOperation(profile, 'dispatch'), {code: 'UNSUPPORTED_CAPABILITY'});
  await copyFile(join(root, 'packages/space-ir/fixtures/SPACE-001.json'), join(consumer, 'space.json'));
  await writeFile(join(consumer, 'consumer.mjs'), `
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseScene, loadScene, serializeScene, editScene } from 'open-industries/scene';
import { parseAsset } from 'open-industries/assets';
import { compileSpaceIR } from 'open-industries/space-ir';
import { createViewport } from 'open-industries/renderer';
import { OpenFormaClient, observeOpenForma } from 'open-industries/openforma';
import { mapJointObservations } from 'open-industries/runtime';
import { RustSceneSession } from 'open-industries/rust';
import { BoundMachineSession, bindSceneMachine } from 'open-industries/rust-runtime';
assert.equal(typeof BoundMachineSession, 'function');assert.equal(typeof bindSceneMachine, 'function');
assert.equal(typeof RustSceneSession, 'function');
assert.equal(typeof OpenFormaClient, 'function');
assert.equal(typeof observeOpenForma, 'function');
assert.equal(typeof mapJointObservations, 'function');
import { validateImageSize } from 'open-industries/sensors';
assert.equal(typeof document, 'undefined');
const compiled = await compileSpaceIR(JSON.parse(await readFile('space.json', 'utf8')));
const serialized = serializeScene(compiled.workspace);
assert.equal(serializeScene(await loadScene(serialized)), serialized);
assert.ok(parseScene(serialized).instances.length > 0);
assert.ok(parseAsset(compiled.workspace.items[0].asset).parts.length > 0);
assert.equal(typeof createViewport, 'function');
assert.throws(() => validateImageSize(0, 10));
assert.throws(() => editScene(serialized, draft => { draft.room = [0,0,0]; }));
`);
  run(process.execPath, ['consumer.mjs']);
  if (process.env.OPENFORMA_CHECKOUT) {
    const previous = process.env.OI_OPENFORMA_ENTRY;
    process.env.OI_OPENFORMA_ENTRY = join(consumer, 'node_modules/open-industries/dist-sdk/openforma.js');
    try { console.log(run(process.execPath, [join(root, 'scripts/sdk-openforma-integration.mjs')])); }
    finally { if (previous === undefined) delete process.env.OI_OPENFORMA_ENTRY; else process.env.OI_OPENFORMA_ENTRY = previous; }
  }
  if (process.env.OPENFORMA_CONTROL) {
    await copyFile(join(root, 'scripts/sdk-sync-integration.mjs'), join(consumer, 'sync-integration.mjs'));
    await copyFile(join(root, 'tests/sdk/fixtures/openforma-machines.json'), join(consumer, 'sync-machines.json'));
    console.log(run(process.execPath, ['sync-integration.mjs']));
  }
  // Verify the bundled private dependency is physically complete and resolvable.
  run(process.execPath, ['--input-type=module', '-e', `import {createRequire} from 'node:module'; import {pathToFileURL} from 'node:url'; const r=createRequire(import.meta.resolve('open-industries/package.json')); await import(pathToFileURL(r.resolve('@openindustries/material-science/engine')).href);`]);
  run(process.execPath, ['node_modules/open-industries/cli/openindustries.mjs', '--help']);
  assert.ok((await readFile(join(consumer, 'node_modules/open-industries/public/vendor/occt-import-js.wasm'))).length > 1000);
  // The default persistent backend and CLI remain usable without the optional peer.
  await writeFile(join(consumer, 'local.mjs'), `
import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { loadSupabase } from './node_modules/open-industries/src/lib/optional-supabase.mjs';
await assert.rejects(loadSupabase(), /Install @supabase/);
process.env.OI_SCENE_TOOLS_ENABLED = 'true';
delete process.env.OI_SCENE_BACKEND; delete process.env.ASTRA_SCENE_BACKEND;
const { callSceneTool } = await tsImport('./node_modules/open-industries/server/mcp-scenes.ts', import.meta.url);
const result = await callSceneTool(process.cwd(), 'astra.list_scene_assets', { version: 1 });
assert.ok(result.assets.length > 0);
`);
  run(process.execPath, ['local.mjs']);

  await writeFile(join(consumer, 'consumer.ts'), `
import { loadScene, serializeScene, type Workspace } from 'open-industries/scene';
import { parseAsset, type Asset } from 'open-industries/assets';
import { compileSpaceIR, type SpaceIR } from 'open-industries/space-ir';
import { createViewport, type ViewportFrame } from 'open-industries/renderer';
import { OpenFormaClient, observeOpenForma, type RuntimeTransport } from 'open-industries/openforma';
import { RustSceneSession, type RustAssetJobRequest, type RustAssetPublication } from 'open-industries/rust';
export const submitAsset = (session: RustSceneSession, job: RustAssetJobRequest) => session.submitAssetJob(job);
export const publishAsset = (session: RustSceneSession, request: RustAssetPublication) => session.publishAsset(request);
import { BoundMachineSession, type SceneMachineBinding } from 'open-industries/rust-runtime';
export const bound = (scene: RustSceneSession, binding: SceneMachineBinding) => new BoundMachineSession(scene, {endpoint:'http://localhost:8001',machineId:binding.machine_id}, binding);
import type { Telemetry, RuntimeView, RuntimeSynchronizer } from 'open-industries/runtime';
export const observe = (): RuntimeSynchronizer => observeOpenForma({endpoint:'http://localhost:1234',machineId:'fixture'});
export const connect = (transport: RuntimeTransport) => new OpenFormaClient({endpoint: 'http://localhost:1234', machineId: 'fixture', transport});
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
export * from 'open-industries/openforma';
`);
  await build({ configFile: false, root: consumer, logLevel: 'warn', build: { write: false, lib: { entry: resolve(consumer, 'browser.ts'), formats: ['es'] } }, plugins: [{
    name: 'assert-portable-graph',
    generateBundle() {
      for (const id of this.getModuleIds()) {
        assert.ok(!id.includes(root), `Consumer reached checkout: ${id}`);
        assert.doesNotMatch(id, /supabase|cloud-storage|react-dom|express|__vite-browser-external|node:/);
      }
    },
  }] });
  if (process.argv.includes('--browser')) {
    const { testBrowserConsumer } = await import('./sdk-browser-consumer.mjs');
    await testBrowserConsumer(consumer);
  }
  // Explicit installation restores cloud client creation without contacting a service.
  run(npm, ['install', '--no-audit', '--no-fund', '@supabase/supabase-js@^2.116.0']);
  run(process.execPath, ['--input-type=module', '-e', `
import assert from 'node:assert/strict';
import { client } from './node_modules/open-industries/cli/session.mjs';
process.env.VITE_SUPABASE_URL = 'http://127.0.0.1:9';
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'fixture-public-key';
const cloud = await client();
assert.equal(typeof cloud.storage.from, 'function');
`]);
  console.log(JSON.stringify({ passed: true, packedBytes: packed.size, unpackedBytes: packed.unpackedSize, files: packed.files.length, bundled: packed.bundled }));
} finally { await rm(consumer, { recursive: true, force: true }); }
