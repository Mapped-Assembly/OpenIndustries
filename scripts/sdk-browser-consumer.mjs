import assert from 'node:assert/strict';
import { writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build, preview } from 'vite';
import { chromium, expect } from '@playwright/test';

/** Exercise a production-built browser app using only an installed OI tarball.
 * @param {string} directory Independent consumer directory, outside the checkout.
 * @returns {Promise<void>}
 */
export async function testBrowserConsumer(directory) {
  await writeFile(join(directory, 'index.html'), `<!doctype html><html lang="en"><head><title>Packed OI consumer</title></head>
<body><div id="viewport" style="width:640px;height:480px"></div>
<button id="move">Move instance</button><button id="png">Capture PNG</button>
<button id="export">Export scene</button><input id="import" type="file" aria-label="Import scene">
<button id="invalid">Reject invalid scene</button><button id="dispose">Dispose</button><button id="mount">Mount</button>
<output id="status">Loading</output><script type="module" src="/app.js"></script></body></html>`);
  await writeFile(join(directory, 'app.js'), `
import { compileSpaceIR } from 'open-industries/space-ir';
import { loadScene, serializeScene, evaluateWorkspace } from 'open-industries/scene';
import { createViewport } from 'open-industries/renderer';
import { observationToPng } from 'open-industries/sensors';
import input from './space.json';
const host = document.querySelector('#viewport');
const status = document.querySelector('#status');
let world, view, revision = 1;
const frame = () => ({ sceneId: input.id, revision: String(revision), room: world.room,
  instances: world.items.map((item, index) => ({ id: item.id, asset: item.asset,
    pose: evaluateWorkspace(world.items, world.animation, null)[index] })) });
function mount() { view = createViewport(host, frame()); view.setCamera([10, 8, 10], [0, 1, 0]); }
function download(blob, filename) {
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function action(id, handler) {
  document.querySelector(id).onclick = () => Promise.resolve().then(handler).catch(error => { status.textContent = 'ERROR: ' + error.message; });
}
async function start() {
  const compiled = await compileSpaceIR(input);
  world = await loadScene(serializeScene(compiled.workspace)); mount();
  action('#move', async () => {
    // A synthetic incoming host frame tests display replacement, not OI mutation authority.
    const edited = JSON.parse(serializeScene(world)); edited.instances[0].position[0] += 2;
    world = await loadScene(edited); revision++; view.setFrame(frame()); status.textContent = 'Moved';
  });
  action('#png', async () => {
    const observation = view.capture(320, 240);
    if (observation.sourceClassification !== 'synthetic_scene_render' || observation.physicalValidation !== 'not_performed') throw Error('Invalid provenance');
    download(await observationToPng(observation), 'snapshot.png');
  });
  action('#export', () => download(new Blob([serializeScene(world)], { type: 'application/json' }), 'scene.json'));
  document.querySelector('#import').onchange = async event => {
    try { world = await loadScene(await event.target.files[0].text()); revision++; view.setFrame(frame()); status.textContent = 'Imported'; }
    catch (error) { status.textContent = 'ERROR: ' + error.message; }
  };
  action('#invalid', async () => {
    const draft = JSON.parse(serializeScene(world)); draft.room[0] = 0;
    try { await loadScene(draft); throw Error('Invalid scene was accepted'); }
    catch (error) { if (error.message === 'Invalid scene was accepted') throw error; status.textContent = 'Rejected invalid scene'; }
  });
  action('#dispose', () => { view.dispose(); view.dispose(); status.textContent = 'Disposed'; });
  action('#mount', () => { mount(); status.textContent = 'Mounted'; });
  status.textContent = 'Ready';
}
start().catch(error => { status.textContent = 'ERROR: ' + error.message; });
`);
  await build({ configFile: false, root: directory, logLevel: 'warn', build: { outDir: 'browser-dist', chunkSizeWarningLimit: 1200 } });
  const server = await preview({ configFile: false, root: directory, build: { outDir: 'browser-dist' }, preview: { host: '127.0.0.1', port: 0, strictPort: false } });
  let browser;
  try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ['--enable-unsafe-swiftshader'] });
    const context = await browser.newContext();
    const errors = [], externalRequests = [];
    const origin = new URL(server.resolvedUrls.local[0]).origin;
    context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.protocol.startsWith('http') && url.origin !== origin) { externalRequests.push(url.href); return route.abort(); }
      return route.continue();
    });
    const page = await context.newPage();
    await page.goto(origin);
    await expect(page.locator('#status')).toHaveText('Ready', { timeout: 20000 });
    await expect(page.locator('#viewport canvas')).toHaveCount(1);
    /** Capture bytes through the consumer's real download UI. */
    async function download(selector) {
      const pending = page.waitForEvent('download'); await page.locator(selector).click();
      const file = await pending; const path = await file.path(); return readFile(path);
    }
    const initial = await download('#png');
    assert.equal(initial.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.ok(initial.length > 1000);
    await page.locator('#move').click(); await expect(page.locator('#status')).toHaveText('Moved');
    const moved = await download('#png'); assert.notDeepEqual(moved, initial, 'Authored edit must change rendered pixels');
    await page.locator('#invalid').click(); await expect(page.locator('#status')).toHaveText('Rejected invalid scene');
    assert.deepEqual(await download('#png'), moved, 'Failed load must preserve displayed geometry');
    const scene = await download('#export');
    await page.reload(); await expect(page.locator('#status')).toHaveText('Ready');
    await page.getByLabel('Import scene').setInputFiles({ name: 'scene.json', mimeType: 'application/json', buffer: scene });
    await expect(page.locator('#status')).toHaveText('Imported');
    assert.deepEqual(await download('#export'), scene, 'Export/import must preserve all portable data');
    assert.deepEqual(await download('#png'), moved, 'Fresh page must render the same saved geometry');
    await page.locator('#dispose').click(); await expect(page.locator('#viewport canvas')).toHaveCount(0);
    await page.locator('#mount').click(); await expect(page.locator('#viewport canvas')).toHaveCount(1);
    assert.deepEqual(await download('#png'), moved);
    assert.deepEqual(errors, []); assert.deepEqual(externalRequests, []);
    console.log('PASS installed SDK browser E2E: SpaceIR → scene → viewport → edit → PNG → export → fresh-page import → disposal/remount; no external services.');
  } finally {
    await browser?.close();
    await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
  }
}
