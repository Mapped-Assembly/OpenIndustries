import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { preview } from 'vite';

/** The unconfigured production workbench must import/persist local geometry offline. */
test('local workbench imports and restores a draft without cloud requests', async () => {
  const server = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: false } });
  let browser;
  try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ['--enable-unsafe-swiftshader'] });
    const page = await browser.newPage();
    const cloudRequests: string[] = [];
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const origin = new URL(server.resolvedUrls!.local[0]).origin;
    page.on('request', request => {
      const url = new URL(request.url());
      // Vite may name the local OAuth callback parser supabase-<hash>.js.
      // Detect backend traffic by host and API path, including same-origin proxies.
      if (/supabase/i.test(url.hostname) || /\/(storage|auth|rest|functions|realtime)\/v1(?:\/|$)/.test(url.pathname)) cloudRequests.push(url.href);
    });
    // External font requests may exist; block every external service to verify local operation.
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      return url.protocol.startsWith('http') && url.origin !== origin ? route.abort() : route.continue();
    });
    await page.goto(origin+'/?runtime=project');
    await expect(page.getByRole('button', { name: 'Sign in with GitHub' })).toBeDisabled();
    const picker = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: '+ Import project', exact: true }).click();
    await (await picker).setFiles({
      name: 'offline.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
        hardware_ir_version: '0.2', overview: { title: 'Offline local geometry' },
        mechanical: { render_dimensions: { x_mm: 100, y_mm: 200, z_mm: 300 } },
      })),
    });
    await expect(page.locator('.asset')).toHaveCount(1);
    const stepPicker = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: '+ Import project', exact: true }).click();
    await (await stepPicker).setFiles('scripts/fixtures/form-workflows/opencode/models/block.step');
    await expect(page.locator('.asset')).toHaveCount(2, { timeout: 120000 });
    const pendingExport = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export OI project', exact: true }).click();
    const exportPath = await (await pendingExport).path();
    const exported = JSON.parse(await readFile(exportPath!, 'utf8'));
    const step = exported.bundledAssets.find((asset: { source: { kind: string } }) => asset.source.kind === 'step');
    assert.ok(step && step.parts.length > 0 && step.dimensions.every((v: number) => v > 0));
    const invalidPicker = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: '+ Import project', exact: true }).click();
    await (await invalidPicker).setFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{broken') });
    await expect(page.getByRole('alert')).toContainText('not valid JSON');
    await expect(page.locator('.asset')).toHaveCount(2);
    await expect(page.getByRole('status', { name: 'Local draft status' })).toHaveText('Local draft saved');
    await page.reload();
    await expect(page.locator('.asset')).toHaveCount(2);
    assert.deepEqual(cloudRequests, []);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await new Promise<void>((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
  }
});
