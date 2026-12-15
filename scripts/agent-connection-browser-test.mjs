/** Real native service, no provider credentials and no session-start requests. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {chromium, expect} from '@playwright/test';

const binary = process.env.FORMA_SERVICE_BIN;
if (!binary) throw Error('Set FORMA_SERVICE_BIN and the FORMA_AGENT_* configuration for the native agent.');
const port = process.env.OI_TEST_PORT ?? '5186';
const origin = `http://127.0.0.1:${port}`;
const work = await mkdtemp(path.join(tmpdir(), 'oi-agent-connection-'));
const evidence = path.resolve('test-results/agent-connection');
await mkdir(evidence, {recursive:true});
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(OPENAI_|OPENROUTER_|ANTHROPIC_|FORMA_OPENAI_|FORMA_OPENROUTER_)/.test(key)));
env.FORMA_AGENT_HISTORY = path.join(work, 'history');
env.FORMA_AGENT_TRACES = path.join(work, 'traces');
env.FORMA_SKILL_DIR = path.join(work, 'skills');
const service = spawn(binary, ['serve', '--port', '0', '--allow-origin', origin], {env, stdio:['ignore','pipe','pipe']});
const ui = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', port, '--strictPort'],
  {stdio:['ignore','pipe','pipe']});
let browser, page, logs = '';
for (const child of [service, ui]) child.stderr.on('data', data => logs += data);
try {
  const lines = createInterface({input:service.stdout});
  let timer;
  const [line] = await Promise.race([
    once(lines, 'line'),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('Native startup timed out: ' + logs)), 20000);
      service.once('error', reject);
    }),
  ]).finally(() => clearTimeout(timer));
  lines.close();
  const endpoint = JSON.parse(line).endpoint;
  await expect.poll(async () => {
    try { return (await fetch(origin)).status; } catch { return 0; }
  }, {timeout:30000}).toBe(200);
  const identity = (await (await fetch(endpoint + '/health')).json()).identity;
  const loaded = await fetch(endpoint + '/v1/scenes', {
    method:'POST',
    headers:{'Content-Type':'application/json', 'X-Forma-Workspace':identity.workspace_id, 'X-Forma-Session':identity.session_id},
    body:JSON.stringify({format:'native', document:{
      schema_version:'0.1.0', id:'connection-check', revision:0,
      coordinates:{units:'m', up_axis:'Y', handedness:'right'},
      room_width_depth_height_m:[6,5,3], assets:[], instances:[], regions:[], source_oi:null,
    }}),
  });
  assert(loaded.ok, await loaded.text());
  browser = await chromium.launch({executablePath:process.env.CHROME_PATH || undefined,
    args:['--no-sandbox', '--enable-unsafe-swiftshader']});
  page = await browser.newPage({viewport:{width:1440, height:1000}});
  const errors = [], forbidden = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/v1/agent/sessions**', route => {
    forbidden.push(route.request().url());
    return route.abort();
  });
  await page.goto(origin + '/?runtime=rust');
  const agent = page.getByRole('button', {name:'SO-101 agent', exact:true});
  const endpointInput = page.getByRole('textbox', {name:'Rust endpoint'});
  await expect(endpointInput).toHaveValue('');
  await expect(agent).toHaveCount(0);
  await expect(page.getByText('to enable the SO-101 agent')).toHaveCount(0);
  const agentURL = origin + '/?runtime=rust&agent=so101';
  await page.goto(agentURL);
  await expect(agent).toBeDisabled();
  await expect(endpointInput).toHaveValue('');
  await expect(page.getByText('Enter the service endpoint, including its port, from the workspace launcher')).toBeVisible();
  await page.screenshot({path:path.join(evidence, 'missing-endpoint-after.png')});
  for (const invalid of ['http://127.0.0.1:', 'https://127.0.0.1:3000', 'http://example.com:3000']) {
    await endpointInput.fill(invalid);
    await expect(agent).toBeDisabled();
  }
  await endpointInput.fill(endpoint);
  await page.getByRole('textbox', {name:'Rust scene ID'}).fill('connection-check');
  await page.getByRole('button', {name:'Connect', exact:true}).click();
  await expect.poll(() => new URL(page.url()).searchParams.get('endpoint')).toBe(endpoint);
  await page.reload();
  await expect(endpointInput).toHaveValue(endpoint);

  // A real round trip through saved-room navigation must retain the connection.
  await page.getByRole('combobox', {name:'Scene storage'}).selectOption('rooms');
  await expect(page.getByRole('combobox', {name:'Scene storage'})).toHaveValue('rooms');
  await page.getByRole('combobox', {name:'Scene storage'}).selectOption('service');
  await expect(endpointInput).toHaveValue(endpoint);
  await expect(page.getByRole('textbox', {name:'Rust scene ID'})).toHaveValue('connection-check');

  await expect(agent).toBeEnabled();

  // Standalone OI has no hidden tab cache; the URL is its explicit configuration.
  await page.goto(agentURL);
  await expect(endpointInput).toHaveValue('');
  await expect(agent).toBeDisabled();
  await page.goto(agentURL + '&endpoint=' + encodeURIComponent('http://127.0.0.1:'));
  await expect(endpointInput).toHaveValue('http://127.0.0.1:');
  await expect(agent).toBeDisabled();
  await endpointInput.fill(endpoint);

  // Failed transport must be explicit, and a user retry must recover without inference.
  await page.route(endpoint + '/health', route => route.abort());
  await agent.click();
  const dialog = page.locator('dialog.agent-session');
  await expect(dialog.getByRole('status')).toHaveText('Connection failed');
  await expect(dialog.getByRole('alert')).toContainText('Service unavailable');
  await page.screenshot({path:path.join(evidence, 'connection-failed-after.png')});
  await page.unroute(endpoint + '/health');
  await dialog.getByRole('button', {name:'Retry connection'}).click();
  await expect(dialog.getByRole('status')).toHaveText('Ready', {timeout:30000});
  await expect(dialog.getByRole('textbox', {name:'Objective'})).not.toHaveValue('');
  await expect(dialog.getByRole('button', {name:'Start session'})).toBeDisabled();
  await page.screenshot({path:path.join(evidence, 'ready-after.png')});
  await dialog.getByRole('button', {name:'Close', exact:true}).click();
  await page.setViewportSize({width:390, height:844});
  await agent.click();
  await expect(dialog.getByRole('status')).toHaveText('Ready', {timeout:30000});
  await expect(dialog.getByRole('button', {name:'Close', exact:true})).toBeVisible();
  await page.screenshot({path:path.join(evidence, 'ready-mobile-after.png')});

  // Storage-denied browsers still retain manually connected endpoints through the URL.
  const denied = await browser.newPage();
  await denied.addInitScript(() => Object.defineProperty(window, 'sessionStorage', {
    get() { throw new DOMException('Storage blocked', 'SecurityError'); },
  }));
  await denied.goto(origin + '/?runtime=rust&endpoint=' + encodeURIComponent(endpoint) + '&scene=connection-check');
  await denied.getByRole('button', {name:'Connect', exact:true}).click();
  await expect(denied.getByText('Connected', {exact:true})).toBeVisible();
  await expect(denied.getByRole('button', {name:'SO-101 agent', exact:true})).toHaveCount(0);
  await denied.reload();
  await expect(denied.getByRole('textbox', {name:'Rust endpoint'})).toHaveValue(endpoint);
  await denied.close();
  assert.deepEqual(errors, []);
  assert.deepEqual(forbidden, []);
  await writeFile(path.join(evidence, 'result.json'), JSON.stringify({
    passed:true, endpointRecovery:true, roomRoundTrip:true, noTabCache:true,
    retryRecovery:true, storageDenied:true, sessionStartRequests:0, pageErrors:errors,
  }, null, 2));
  console.log('PASS agent connection: validation, reload/navigation recovery, explicit errors, retry, storage denied; no inference');
} catch (error) {
  await page?.screenshot({path:path.join(evidence, 'failure.png')}).catch(() => {});
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  for (const child of [service, ui]) {
    if (child.exitCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  }
  await rm(work, {recursive:true, force:true});
}
