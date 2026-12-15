/** Launcher-owned connection: bare URL, navigation, new tabs and real restart. No inference. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {mkdtemp, mkdir, readdir, symlink, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {chromium, expect} from '@playwright/test';

const source = process.env.FORMA_SOURCE;
const bundle = process.env.FORMA_WORKSPACE_BUNDLE;
const python = process.env.FORMA_PYTHON;
assert(source && bundle && python, 'Set FORMA_SOURCE, FORMA_WORKSPACE_BUNDLE and FORMA_PYTHON');
const work = await mkdtemp(path.join(tmpdir(), 'oi-installed-connection-'));
const staging = path.join(work, 'bundle');
await mkdir(staging);
for (const entry of await readdir(bundle, {withFileTypes:true})) {
  if (entry.name === 'ui') continue;
  await symlink(path.join(bundle, entry.name), path.join(staging, entry.name), entry.isDirectory() ? 'junction' : 'file');
}
await symlink(path.resolve('dist'), path.join(staging, 'ui'), 'junction');
const workspace = path.join(work, 'project');
const evidence = path.resolve('test-results/installed-connection');
await mkdir(evidence, {recursive:true});
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(OPENAI_|OPENROUTER_|ANTHROPIC_|FORMA_OPENAI_|FORMA_OPENROUTER_)/.test(key)));
env.FORMA_SKILL_DIR = path.join(work, 'skills');
env.FORMA_AGENT_TRACES = path.join(work, 'traces');
let child, browser, page, ready;
let logs = '';
async function start() {
  child = spawn(python, ['-c',
    'import sys; from pathlib import Path; sys.path.insert(0,sys.argv[1]); from forma_client.workspace import start_workspace; start_workspace(Path(sys.argv[2]),Path(sys.argv[3]),open_browser=False)',
    path.join(source, 'python'), workspace, staging], {env, stdio:['ignore','pipe','pipe']});
  child.stderr.on('data', value => logs += value);
  const lines = createInterface({input:child.stdout});
  let timer;
  try {
    ready = await Promise.race([
      new Promise((resolve, reject) => {
        lines.on('line', line => { try { const data = JSON.parse(line); if (data.status === 'ready') resolve(data); } catch {} });
        child.once('error', reject);
        child.once('exit', code => reject(Error(`Launcher exited (${code}): ${logs}`)));
      }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Launcher timeout: ' + logs)), 90000); }),
    ]);
  } finally { clearTimeout(timer); lines.close(); }
}
async function stop() {
  if (child?.exitCode === null) {
    const stopped = once(child, 'exit');
    child.kill('SIGTERM');
    const [code] = await stopped;
    assert.equal(code, 0, logs);
  }
}
try {
  await start();
  assert.equal(new URL(ready.url).search, '');
  const initial = ready;
  const config = await fetch(ready.url + '.well-known/forma-workspace');
  assert.equal(config.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await config.json(), {
    version:1, endpoint:ready.endpoint, scene_id:'workspace', workspace_id:ready.identity.workspace_id,
  });
  browser = await chromium.launch({executablePath:process.env.CHROME_PATH || undefined,
    args:['--no-sandbox', '--enable-unsafe-swiftshader']});
  const context = await browser.newContext({viewport:{width:1440, height:1000}});
  await context.addInitScript(() => {
    // Room drafts legitimately use storage; only the removed connection cache is forbidden.
    for (const method of ['getItem', 'setItem', 'removeItem']) {
      const original = Storage.prototype[method];
      Storage.prototype[method] = function(key, ...args) {
        if (key === 'oi.service-connection') throw new Error('Connection must come from the launcher');
        return original.call(this, key, ...args);
      };
    }
  });
  const forbidden = [], errors = [];
  await context.route('**/v1/agent/sessions**', route => {
    forbidden.push(route.request().url());
    return route.abort();
  });
  page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  async function connected(target = page) {
    await expect(target.getByText('Connected', {exact:true})).toBeVisible({timeout:30000});
    await expect(target.getByRole('textbox', {name:'Rust endpoint'})).toHaveCount(0);
    await expect(target.getByRole('button', {name:'Connect', exact:true})).toHaveCount(0);
    const agent = target.getByRole('button', {name:'SO-101 agent', exact:true});
    if (new URL(target.url()).searchParams.get('agent') === 'so101') await expect(agent).toBeEnabled();
    else await expect(agent).toHaveCount(0);
  }
  async function agentReady(target = page) {
    await expect(target.getByRole('button', {name:'SO-101 agent', exact:true})).toBeEnabled();
    await target.getByRole('button', {name:'SO-101 agent', exact:true}).click();
    const dialog = target.locator('dialog.agent-session');
    await expect(dialog.getByRole('status')).toHaveText('Ready', {timeout:30000});
    await expect(dialog.getByRole('textbox', {name:'Objective'})).not.toHaveValue('');
    await expect(dialog.getByRole('button', {name:'Start session', exact:true})).toBeDisabled();
    await dialog.getByRole('button', {name:'Close', exact:true}).click();
  }
  const agentURL = ready.url + '?agent=so101';
  await page.goto(ready.url);
  await connected();
  await page.reload();
  await connected();
  await page.goto(agentURL);
  await connected();
  await agentReady();
  // Explicit stale launcher parameters cannot override the current workspace's own service.
  await page.goto(agentURL + '&endpoint=http://127.0.0.1:1&scene=stale&connect=0');
  await connected();
  await agentReady();
  await page.goto(ready.url);
  await connected();
  await page.getByRole('combobox', {name:'Scene storage'}).selectOption('rooms');
  await expect(page.getByRole('combobox', {name:'Scene storage'})).toHaveValue('rooms');
  await page.getByRole('combobox', {name:'Scene storage'}).selectOption('service');
  await connected();
  await page.getByRole('combobox', {name:'Scene storage'}).selectOption('browser');
  await expect(page.getByRole('combobox', {name:'Scene storage'})).toHaveValue('browser');
  await page.getByRole('combobox', {name:'Scene storage'}).selectOption('service');
  await connected();
  await page.screenshot({path:path.join(evidence, 'bare-url-connected.png')});
  await page.goto(agentURL);
  await connected();
  // Editor-only read-only state must not disable the independent simulation viewer.
  await page.getByRole('checkbox', {name:'Read-only session'}).check();
  await expect(page.getByRole('button', {name:'Edit mode', exact:true})).toBeDisabled();
  await agentReady();
  await page.getByRole('checkbox', {name:'Read-only session'}).uncheck();
  const fresh = await context.newPage();
  await fresh.goto(ready.url);
  await connected(fresh);
  await fresh.goto(agentURL);
  await connected(fresh);
  await agentReady(fresh);
  await fresh.close();
  // Preserve one concrete scene revision across a real graceful restart.
  await page.getByRole('button', {name:'Edit mode', exact:true}).click();
  await page.getByRole('button', {name:'New work zone', exact:true}).click();
  await page.getByRole('button', {name:'Apply', exact:true}).click();
  await expect(page.getByTestId('rust-revision')).toHaveText('Revision 1');
  await stop();
  await start();
  assert.equal(ready.url, initial.url, 'Dashboard URL must remain stable across restart');
  assert.equal(ready.identity.workspace_id, initial.identity.workspace_id);
  assert.notEqual(ready.identity.session_id, initial.identity.session_id);
  await page.goto(initial.url);
  await connected();
  await expect(page.getByTestId('rust-revision')).toHaveText('Revision 1');
  await page.screenshot({path:path.join(evidence, 'same-url-after-restart.png')});
  await page.goto(agentURL);
  await connected();
  await agentReady();
  await page.setViewportSize({width:390,height:844});
  await agentReady();
  await page.screenshot({path:path.join(evidence, 'mobile-connected.png')});
  assert.deepEqual(errors, []);
  assert.deepEqual(forbidden, []);
  await writeFile(path.join(evidence, 'result.json'), JSON.stringify({
    passed:true, bareURL:true, reload:true, freshTab:true, navigationReconnects:true,
    ignoresStaleURL:true, noBrowserStorage:true, sameURLAfterRestart:true,
    scenePreserved:true, agentIndependentOfEditor:true, inferenceRequests:0, pageErrors:errors,
  }, null, 2));
  console.log('PASS installed workspace: bare URL, reload, fresh tab, navigation, stale URL, no storage, shared client, stable restart and retained scene; no inference');
} catch (error) {
  await page?.screenshot({path:path.join(evidence, 'failure.png')}).catch(() => {});
  console.error(logs);
  throw error;
} finally {
  await browser?.close();
  await stop();
  await rm(work, {recursive:true, force:true});
}
