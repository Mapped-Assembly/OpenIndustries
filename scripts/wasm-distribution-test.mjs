/** Compare the published npm and workspace profiles outside both source trees. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inspectRuntime, requireOperation, sha256, verifyMethods } from './wasm-profile.mjs';

const [npmArchive, releaseFile, workspaceArchive] = process.argv.slice(2);
assert.ok(workspaceArchive, 'Expected npm tarball, workspace.json and Linux workspace archive');
const oiRevision = 'c4933c321389fef23aa517520e72f164433417a5';
const release = JSON.parse(readFileSync(releaseFile));
assert.deepEqual(release, {
  schema: 1, protocol: '1', platform: 'linux-x86_64', python: '3.12', openforma_version: '0.4.8',
  sha256: '38340c144dd0b645d600bc11e4852142bdb8f13a21d97ce450d00f5f5c65208f',
  url: 'https://github.com/Mapped-Assembly/OpenForma/releases/download/openforma-v0.4.8/forma-workspace-linux-x86_64.tar.gz',
});
const npmHash = '54c004688b128544933e7f83fa459bed3dbc819eff59c43a3c8b3c1bb53fe0ed';

/** Authenticate the complete distribution before extracting or executing its bindings. */
async function unpack(file, digest, destination, entries) {
  const hash = createHash('sha256');
  for await (const part of createReadStream(file)) hash.update(part);
  assert.equal(hash.digest('hex'), digest, 'Archive SHA-256 mismatch: ' + file);
  execFileSync('tar', ['-xzf', file, '-C', destination, ...entries]);
}

/** Exercise the same Rust-owned edit in Node and in an offline page without a physics module. */
function edit(Scene, fixture) {
  const editor = new Scene(fixture, 'room-table');
  try {
    editor.apply(JSON.stringify({
      schema_version: '0.1.0', command_id: 'profile-check', scene_id: 'room-table', expected_scene_revision: 0,
      action: {operation: 'set_instance_transform', instance_id: 'table-01',
        transform: {translation_m: [3, 0, 1], rotation_xyz_deg: [0, 0, 0]}},
    }));
    return JSON.parse(editor.snapshot());
  } finally { editor.free(); }
}

async function exercise(directory, report, browser) {
  const binding = await import(pathToFileURL(join(directory, 'pkg/forma_wasm.js')));
  const fixture = readFileSync(join(directory, 'test-fixtures/room-table.oi.json'), 'utf8');
  const node = edit(binding.Scene, fixture);
  assert.equal(node.revision, 1);
  assert.deepEqual(node.instances.find(item => item.id === 'table-01').transform.translation_m, [3, 0, 1]);
  const page = await browser.newPage({offline: true});
  try {
    await page.evaluate(async ({js, wasm}) => {
      const url = URL.createObjectURL(new Blob([js], {type: 'text/javascript'}));
      try {
        const binding = await import(url);
        binding.initSync({module: Uint8Array.from(atob(wasm), c => c.charCodeAt(0))});
        window.Scene = binding.Scene;
      } finally { URL.revokeObjectURL(url); }
    }, {
      js: readFileSync(join(directory, 'pkg/forma_wasm.js'), 'utf8'),
      wasm: readFileSync(join(directory, 'pkg/forma_wasm_bg.wasm'), 'base64'),
    });
    const web = await page.evaluate('(' + edit.toString() + ')(window.Scene,' + JSON.stringify(fixture) + ')');
    assert.deepEqual(web, node, report.profile + ' offline edit differs from Node');
  } finally { await page.close(); }
  // Prove an advertised operation requires a real export and its generated JS binding.
  const missing = report.exports.filter(e => e.name !== 'runtime_advance');
  assert.throws(() => verifyMethods(binding, missing, report.operations), /Missing WASM export runtime_advance/);
  assert.throws(() => verifyMethods({...binding, Runtime: class {}}, report.exports, report.operations),
    /Missing JS binding runtime.start/);
}

const root = await mkdtemp(join(tmpdir(), 'oi-wasm-distributions-'));
try {
  await unpack(npmArchive, npmHash, root, ['package/package.json', 'package/node_modules/@forma/runtime']);
  await unpack(workspaceArchive, release.sha256, root,
    ['forma-demo/manifest.json', 'forma-demo/runtime', 'forma-demo/ui/assets']);
  const pkg = JSON.parse(readFileSync(join(root, 'package/package.json')));
  assert.equal(pkg.name + '@' + pkg.version, 'open-industries@0.3.0');
  const bundle = join(root, 'forma-demo');
  const manifest = JSON.parse(readFileSync(join(bundle, 'manifest.json')));
  assert.equal(manifest.workspace_launcher.platform, release.platform);
  assert.equal(manifest.openforma_release.version, release.openforma_version);
  assert.equal(manifest.oi_revision, oiRevision);
  assert.equal(manifest.workspace_launcher.openforma_revision, '6f60a458fdba0513b0e92767318f6964031ad6ad');
  assert.equal(manifest.runtime.forma_revision, '712536433b0045e5f837f501deaa314634ec2d73');

  const packed = join(root, 'package/node_modules/@forma/runtime');
  const installed = join(bundle, 'runtime');
  const npm = await inspectRuntime(packed, 'npm');
  const workspace = await inspectRuntime(installed, 'workspace');
  assert.equal(manifest.runtime.wasm_bindgen, 'wasm-bindgen ' + workspace.bindgen);
  assert.equal(manifest.runtime.wasm_sha256, workspace.wasm);
  const files = manifest.runtime.files;
  const assets = Object.keys(files).filter(name => /^ui\/assets\/forma_wasm_bg-.*\.wasm$/.test(name));
  assert.equal(assets.length, 1, 'Expected one manifest-pinned UI runtime');
  for (const file of ['runtime/pkg/forma_wasm_bg.wasm', assets[0]]) {
    assert.equal(files[file], workspace.wasm);
    assert.equal(sha256(readFileSync(join(bundle, file))), workspace.wasm, file);
  }
  for (const operation of ['interactive', 'dispatch', 'observe']) {
    requireOperation(workspace, operation);
    assert.throws(() => requireOperation(npm, operation), {code: 'UNSUPPORTED_CAPABILITY', operation});
  }
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({executablePath: process.env.CHROME_PATH || undefined});
  try {
    await exercise(packed, npm, browser);
    await exercise(installed, workspace, browser);
    console.log(JSON.stringify({
      schema: 1, node: process.version, offlineChromium: browser.version(), sceneRevision: 1,
      npm: {...npm, package: pkg.name + '@' + pkg.version, archive: npmHash, oiTagRevision: oiRevision,
        formaRevision: null, provenance: 'Historical vendored Rust source revision unresolved'},
      workspace: {...workspace, release, ui: assets[0], oiRevision, formaRevision: manifest.runtime.forma_revision,
        openformaRevision: manifest.workspace_launcher.openforma_revision},
    }, null, 2));
  } finally { await browser.close(); }
} finally { await rm(root, {recursive: true, force: true}); }
