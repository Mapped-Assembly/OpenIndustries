/** Distribution checks for the private Forma binding. No engine or scene is started here. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const shared = {
  runtime: '@forma/runtime@0.1.0',
  bindgen: '0.2.108',
  worker: 'c034634d5272d14d3d53ebafb7b197475c895608a8d0e2de8616b1888d357827',
  entrypoints: ['openRuntime', 'openScene', 'openWorkerRuntime', 'sceneFactory'],
};
const task = ['start', 'pause', 'cancel', 'advance', 'snapshot'];
const interactive = ['interactive', 'dispatch', 'observe', 'wait', 'settle', 'set_gripper',
  'fault_diagnostic', 'check_reachability', 'check_grasp_feasibility', 'check_trajectory_feasibility'];

// A profile describes a binding surface. It does not certify physics or the public OI SDK.
export const profiles = {
  npm: {
    ...shared,
    bytes: 1059386,
    wasm: '4aca73c4846ed4208f38fce9f8c956741f81650b2c5a0900bb498744a7c33e85',
    glue: 'e2b0c7ef9d256658ddc1f3fe710c507949fb1eede83f39b5c2c9f3d5777b563b',
    wrapper: '7e037677b59b99d516d67a09e14290b308c97a7fd95758ce8241255b0bf9aced',
    operations: task,
  },
  workspace: {
    ...shared,
    bytes: 2071019,
    wasm: 'e90bb2992bea31d9fe8fe1d37a7c694a86c36bc3b18ac6aa732ff78efa456272',
    glue: 'acffa06bbb4fa5043f959f784b2d3378b74984aa42b980d851a4970d7aad41c9',
    wrapper: 'a6ca28314b92cea03b15a44a2b6ac9a92ff4234aaaf65368c06663f07b947b58',
    operations: [...task, ...interactive],
  },
};

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

/** Reject unsupported operations before the caller opens an engine or sends a command. */
export function requireOperation(report, operation) {
  if (!report.operations.includes(operation)) {
    throw Object.assign(new Error(`${report.profile} binding does not support ${operation}`),
      { code: 'UNSUPPORTED_CAPABILITY', operation, profile: report.profile });
  }
}

/** Check declared methods against both the generated JS class and the binary ABI. */
export function verifyMethods({ Scene, Runtime }, exports, operations) {
  const functions = new Set(exports.filter(e => e.kind === 'function').map(e => e.name));
  for (const [target, prefix, names] of [
    [Scene.prototype, 'scene', ['apply', 'snapshot', 'capabilities']],
    [Runtime.prototype, 'runtime', operations.filter(op => op !== 'interactive')],
    [Runtime, 'runtime', operations.filter(op => op === 'interactive')],
  ]) {
    for (const name of names) {
      assert.ok(functions.has(prefix + '_' + name), 'Missing WASM export ' + prefix + '_' + name);
      assert.equal(typeof target[name], 'function', 'Missing JS binding ' + prefix + '.' + name);
    }
  }
}

/** Inspect the bytes in a packed consumer. Never import index.js, which imports MuJoCo. */
export async function inspectRuntime(directory, profile) {
  const expected = profiles[profile];
  const read = name => readFileSync(join(directory, name));
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.name + '@' + pkg.version, expected.runtime);
  assert.equal(pkg.exports.import, './index.js');
  const wrapper = read('index.js');
  const bytes = read('pkg/forma_wasm_bg.wasm');
  const files = {
    wasm: sha256(bytes), wrapper: sha256(wrapper), worker: sha256(read('worker.js')),
    glue: sha256(read('pkg/forma_wasm.js')),
  };
  for (const [key, digest] of Object.entries(files)) {
    assert.equal(digest, expected[key], profile + ' ' + key + ' SHA-256 drift');
  }
  assert.equal(bytes.length, expected.bytes);
  const module = new WebAssembly.Module(bytes);
  const imports = WebAssembly.Module.imports(module);
  const exports = WebAssembly.Module.exports(module);
  const [producers] = WebAssembly.Module.customSections(module, 'producers');
  assert.ok(Buffer.from(producers).includes('wasm-bindgen\x07' + expected.bindgen), 'Unexpected wasm-bindgen version');
  const entrypoints = [...wrapper.toString().matchAll(/^export (?:async )?function (\w+)\(/gm)].map(m => m[1]).sort();
  assert.deepEqual(entrypoints, expected.entrypoints);
  const binding = await import(pathToFileURL(join(directory, 'pkg/forma_wasm.js')));
  verifyMethods(binding, exports, expected.operations);
  binding.initSync({module});
  return {
    profile, runtime: expected.runtime, bindgen: expected.bindgen, ...files, bytes: bytes.length,
    entrypoints, operations: expected.operations, imports, exports,
  };
}
