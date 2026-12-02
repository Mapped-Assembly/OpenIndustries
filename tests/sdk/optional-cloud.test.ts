import assert from 'node:assert/strict';
import { test } from 'node:test';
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
      if (/supabase|\/storage\/v1|\/auth\/v1|\/rest\/v1/.test(url.href)) cloudRequests.push(url.href);
    });
    // External font requests may exist; block every external service to verify local operation.
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      return url.protocol.startsWith('http') && url.origin !== origin ? route.abort() : route.continue();
    });
    await page.goto(origin);
    await expect(page.getByRole('button', { name: 'Sign in with GitHub' })).toBeDisabled();
    await page.getByLabel('Import files', { exact: true }).setInputFiles({
      name: 'offline.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
        hardware_ir_version: '0.2', overview: { title: 'Offline local geometry' },
        mechanical: { render_dimensions: { x_mm: 100, y_mm: 200, z_mm: 300 } },
      })),
    });
    await expect(page.locator('.asset')).toHaveCount(1);
    // Wait for the workbench's existing draft debounce before reopening it.
    await page.waitForTimeout(1200);
    await page.reload();
    await expect(page.locator('.asset')).toHaveCount(1);
    assert.deepEqual(cloudRequests, []);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await new Promise<void>((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
  }
});
