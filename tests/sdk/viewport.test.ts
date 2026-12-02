import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { validateImageSize } from '../../src/sdk/sensors';

test('headless imports and bounded allocations', async () => {
  const renderer = await import('../../dist-sdk/' + 'renderer.js');
  const sensors = await import('../../dist-sdk/' + 'sensors.js');
  assert.equal(typeof renderer.createViewport, 'function');
  assert.equal(typeof sensors.captureSyntheticCamera, 'function');
  for (const dimensions of [[0, 32], [NaN, 32], [32, 4097], [1.5, 10]]) {
    assert.throws(() => validateImageSize(...dimensions as [number, number]));
  }
  for (const file of ['renderer', 'sensors']) {
    const output = await readFile(`dist-sdk/${file}.js`, 'utf8');
    assert.doesNotMatch(output, /supabase|cloud-storage|react|node:|process\.env/);
  }
});

test('standalone browser: rendering, isolation, snapshots, replacement, disposal and remount', async () => {
  const server = await createServer({ configFile: false, server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { noDiscovery: true } });
  await server.listen();
  let browser;
  try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ['--enable-unsafe-swiftshader'] });
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(server.resolvedUrls!.local[0] + 'tests/sdk/fixture.html');
    const result = await page.evaluate(async () => {
      const { createViewport } = await import('/dist-sdk/' + 'renderer.js') as typeof import('../../src/sdk/renderer');
      const { observationToPng } = await import('/dist-sdk/' + 'sensors.js');
      const host = document.getElementById('viewport')!;
      const asset: import('../../src/sdk/renderer').Asset = {
        schemaVersion: 1, id: 'triangle', name: 'Triangle', units: 'm', upAxis: 'Y',
        source: { kind: 'generated', filename: 'triangle', digest: 'fixture', generator: 'oi-fixture' },
        parts: [{ id: 'part', name: 'Part', vertices: [-1, 0, 0, 1, 0, 0, 0, 2, 0], indices: [0, 1, 2], color: [1, 0, 0], metadata: {} }],
        hierarchy: { id: 'root', name: 'Root', partIds: ['part'], children: [] }, dimensions: [2, 2, 0], originOffset: [0, 0, 0], warnings: [],
      };
      const frame: import('../../src/sdk/renderer').ViewportFrame = { sceneId: 'scene-a', revision: '1', room: [6, 5, 3], instances: [{ id: 'instance', asset, pose: { position: [0, 0, 0], rotation: [0, 0, 0], visible: true, parts: {} } }] };
      const viewport = createViewport(host, frame);
      viewport.setCamera([0, 1, 5], [0, 1, 0]);
      const a = viewport.capture(96, 64);
      const png = await observationToPng(a);
      // Input mutation must not silently change displayed geometry or provenance.
      frame.revision = '2'; frame.instances[0].pose.position[0] = 2;
      const isolated = viewport.capture(96, 64);
      viewport.setFrame(frame);
      const b = viewport.capture(96, 64);
      let invalid = false;
      try { viewport.setFrame({ ...frame, instances: [frame.instances[0], frame.instances[0]] }); } catch { invalid = true; }
      const retained = viewport.capture(96, 64);
      viewport.resize(200, 100);
      const resized = viewport.capture();
      host.style.width = '320px'; host.style.height = '180px';
      await new Promise(resolve => setTimeout(resolve, 100));
      const auto = viewport.capture();
      const other = createViewport(document.getElementById('other')!, { ...frame, sceneId: 'scene-b' });
      viewport.dispose(); viewport.dispose();
      let disposedThrows = 0;
      for (const action of [() => viewport.render(), () => viewport.capture(), () => viewport.setFrame(frame), () => viewport.resize(10, 10), () => viewport.setCamera([1, 1, 1], [0, 0, 0])]) {
        try { action(); } catch { disposedThrows++; }
      }
      const otherId = other.capture(8, 8).sceneId;
      other.dispose();
      const detached = host.children.length;
      for (let i = 0; i < 8; i++) { const v = createViewport(host, frame); v.render(); v.dispose(); }
      return {
        source: a.sourceClassification, physical: a.physicalValidation, length: a.rgba.length,
        png: Array.from(new Uint8Array(await png.arrayBuffer()).slice(0, 8)),
        varied: new Set(a.rgba).size, same: a.rgba.every((v: number, i: number) => v === isolated.rgba[i]),
        changed: a.rgba.some((v: number, i: number) => v !== b.rgba[i]), isolatedRevision: isolated.revision,
        retained: retained.revision, invalid, resized: [resized.width, resized.height], auto: [auto.width, auto.height],
        otherId, detached, disposedThrows, remaining: host.children.length,
      };
    });
    assert.equal(result.source, 'synthetic_scene_render');
    assert.equal(result.physical, 'not_performed');
    assert.equal(result.length, 96 * 64 * 4);
    assert.deepEqual(result.png, [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.ok(result.varied > 10);
    assert.ok(result.same && result.changed && result.invalid);
    assert.equal(result.isolatedRevision, '1'); assert.equal(result.retained, '2');
    assert.deepEqual(result.resized, [200, 100]); assert.deepEqual(result.auto, [320, 180]);
    assert.equal(result.otherId, 'scene-b'); assert.equal(result.detached, 0);
    assert.equal(result.disposedThrows, 5); assert.equal(result.remaining, 0);
    assert.deepEqual(errors, []);
  } finally { await browser?.close(); await server.close(); }
});
