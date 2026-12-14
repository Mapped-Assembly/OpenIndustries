import {checkWorkspaceMigration} from './rust-workspace-migration.mjs';
import {movePlan} from './rust-plan-editing.mjs';
import { chromium, expect } from '@playwright/test';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const binary=process.env.FORMA_SERVICE_BIN;
if(!binary)throw new Error('Set FORMA_SERVICE_BIN to the built FormaRust forma-service binary (protocol v1).');
const port=Number(process.env.OI_TEST_PORT??5178), origin='http://127.0.0.1:'+port;
const service=spawn(binary,['serve','--port','0','--allow-origin',origin],{stdio:['ignore','pipe','pipe']});
const ui=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:['ignore','pipe','pipe']});
let browser;
let logs='';
for(const child of [service,ui])child.stderr.on('data',s=>logs+=s);
async function waitForUI() {
  for(let n=0;n<100;n++){try {if((await fetch(origin)).ok)return;}catch{} await new Promise(r=>setTimeout(r,100));}
  throw new Error('UI did not start: '+logs);
}
try {
  const lines=createInterface({input:service.stdout});
  let timer;
  const [line]=await Promise.race([once(lines,'line'),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Rust service did not report readiness: '+logs)),15000);service.once('error',reject);service.once('exit',code=>reject(new Error('Rust service exited before readiness: '+code+' '+logs)));})]);
  clearTimeout(timer);lines.close();
  const endpoint=JSON.parse(line).endpoint;
  await waitForUI();
  const identity=(await (await fetch(endpoint+'/health')).json()).identity;
  const fixture=JSON.parse(await readFile('scripts/fixtures/rust-scene/room-table.oi.json','utf8'));
  const request=async(route,body)=>{const r=await fetch(endpoint+route,{method:body?'POST':'GET',headers:{'X-Forma-Workspace':identity.workspace_id,'X-Forma-Session':identity.session_id,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});const v=await r.json();if(!r.ok)throw new Error(JSON.stringify(v));return v;};
  await request('/v1/scenes',{format:'oi',scene_id:'room-table',document:fixture});
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined,
    args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  await checkWorkspaceMigration(browser,origin,endpoint,request,fixture);
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error('PAGE ERROR',e.message);});
  const legacyRequests=[];page.on('request',r=>{if(r.url().includes('/api/'))legacyRequests.push(r.url());});
  await page.goto(origin+'/?endpoint='+encodeURIComponent(endpoint)+'&scene=room-table');
  await page.getByRole('button',{name:'Connect',exact:true}).click();
  await page.getByRole('button',{name:'Lab workbench',exact:true}).click();
  await expect(page.getByTestId('rust-revision')).toHaveText('Revision 0');
  await expect(page.locator('.rust-inspector')).toHaveCount(0);
  // The connected-workspace status and FPS badge must have separate HUD space.
  await mkdir('test-results',{recursive:true});
  for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
    await page.setViewportSize(viewport);
    for(const mode of ['3D','POV']){
      await page.getByRole('button',{name:mode,exact:true}).click();
      await expect(page.getByLabel('Viewport frame rate')).toHaveText(/^\d+ FPS$/);
      const fps=await page.getByLabel('Viewport frame rate').boundingBox();
      const status=await page.locator('.rust-viewport-status').boundingBox();
      const canvas=await page.locator('.viewport canvas').boundingBox();
      await page.screenshot({path:`test-results/rust-fps-status-${viewport.width}-${mode}.png`});
      expect(fps.x+fps.width).toBeLessThanOrEqual(status.x);
      expect(fps.x).toBeGreaterThanOrEqual(canvas.x);
      expect(fps.y).toBeGreaterThanOrEqual(canvas.y);
      expect(fps.y+fps.height).toBeLessThanOrEqual(canvas.y+canvas.height);
    }
  }
  await page.setViewportSize({width:1440,height:1000});
  await page.getByRole('button',{name:'2D Plan',exact:true}).click();
  const planX=x=>expect.poll(()=>page.locator('[data-instance-id="table-01"] polygon').evaluate(el=>{
    const points=el.getAttribute('points').split(' ').map(p=>Number(p.split(',')[0]));
    return Math.round(points.reduce((a,b)=>a+b,0)/points.length*100)/100;
  })).toBe(x);
  await expect(page.getByRole('button',{name:'Rotate selected object right'})).toBeDisabled();
  await page.getByRole('button',{name:'Edit mode',exact:true}).click();
  await movePlan(page,'table-01',1,0);
  expect((await request('/v1/scenes/room-table')).scene.revision).toBe(0);
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await planX(2);
  await movePlan(page,'table-01',1,0);
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await expect(page.getByTestId('rust-revision')).toHaveText('Revision 1');
  // Independent Python HTTP client observes the UI edit and writes a newer revision.
  const python=execFileSync(process.env.PYTHON??'python3',['-c',`
import json,urllib.request
endpoint=${JSON.stringify(endpoint)}
identity=${JSON.stringify(identity)}
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
s=json.load(opener.open(endpoint+'/v1/scenes/room-table'))['scene']
assert s['instances'][0]['transform']['translation_m'][0]==3
cmd={'schema_version':'0.1.0','command_id':'python-move','scene_id':'room-table','expected_scene_revision':s['revision'],'action':{'operation':'set_instance_transform','instance_id':'table-01','transform':{'translation_m':[2.5,0,1],'rotation_xyz_deg':[0,30,0]}}}
r=urllib.request.Request(endpoint+'/v1/scenes/room-table/commands',data=json.dumps(cmd).encode(),headers={'Content-Type':'application/json','X-Forma-Workspace':identity['workspace_id'],'X-Forma-Session':identity['session_id']})
print(json.load(opener.open(r))['scene_revision'])
`],{encoding:'utf8'});
  expect(python.trim()).toBe('2');
  await planX(2.5);
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await planX(3);
  await page.getByRole('button',{name:'Redo',exact:true}).click();
  await planX(2.5);
  await page.getByRole('button',{name:'2D Plan',exact:true}).click();
  const shape=page.locator('[data-instance-id="table-01"]');
  await shape.click();await expect(page.getByRole('button',{name:'Lab workbench',exact:true})).toHaveAttribute('aria-pressed','true');
  const bounds=await shape.boundingBox();
  await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);await page.mouse.down();await page.mouse.move(bounds.x+bounds.width/2+40,bounds.y+bounds.height/2+20,{steps:5});await page.mouse.up();
  await expect(page.getByRole('button',{name:'Apply',exact:true})).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button',{name:'Apply',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'New work zone',exact:true}).click();
  // Wait through a poll: a new uncommitted zone must stay selected.
  await page.waitForTimeout(1700);
  await expect(page.getByTestId('region-resize-handle')).toBeVisible();
  expect((await request('/v1/scenes/room-table')).scene.regions).toHaveLength(0);
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await expect(page.getByTestId('rust-revision')).toHaveText('Revision 5');
  const firstHandle=await page.getByTestId('region-resize-handle').boundingBox();
  await page.mouse.move(firstHandle.x+firstHandle.width/2,firstHandle.y+firstHandle.height/2);
  await page.mouse.down();await page.mouse.move(firstHandle.x+firstHandle.width/2+15,firstHandle.y+firstHandle.height/2+10,{steps:5});await page.mouse.up();
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await expect(page.getByTestId('rust-revision')).toHaveText('Revision 6');
  const firstWidth=(await request('/v1/scenes/room-table')).scene.regions[0].size_xz_m[0];
  expect(firstWidth).toBeGreaterThan(1);
  const handle=page.getByTestId('region-resize-handle');
  const box=await handle.boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+40,box.y+box.height/2+25,{steps:6});await page.mouse.up();
  await expect(page.getByRole('button',{name:'Apply',exact:true})).toBeEnabled();
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await expect(page.getByTestId('rust-revision')).toHaveText('Revision 7');
  expect((await request('/v1/scenes/room-table')).scene.regions[0].size_xz_m[0]).toBeGreaterThan(firstWidth);
  await page.getByRole('checkbox',{name:'Read-only session'}).check();
  await expect(page.getByRole('button',{name:'Rotate selected object right'})).toBeDisabled();
  await expect(page.getByRole('button',{name:'New work zone'})).toBeDisabled();
  await expect(page.getByRole('button',{name:'Apply',exact:true})).toHaveCount(0);
  await page.getByRole('checkbox',{name:'Read-only session'}).uncheck();
  await page.getByRole('button',{name:'Edit mode',exact:true}).click();
  // Force a real revision conflict immediately before the UI POST reaches Rust.
  await page.getByRole('button',{name:'Lab workbench',exact:true}).click();
  await movePlan(page,'table-01',1.5,0);
  await page.route(endpoint+'/v1/scenes/room-table/commands',async route=>{
    const s=(await request('/v1/scenes/room-table')).scene;
    await request('/v1/scenes/room-table/commands',{schema_version:'0.1.0',command_id:'race-write',scene_id:s.id,expected_scene_revision:s.revision,action:{operation:'set_instance_transform',instance_id:'table-01',transform:{translation_m:[1,0,1],rotation_xyz_deg:[0,30,0]}}});
    await route.continue();
  },{times:1});
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('Scene changed');
  await planX(1);

  // A lost response after a real commit is retried with the identical command ID.
  await movePlan(page,'table-01',.2,0);
  const beforeLost=(await request('/v1/scenes/room-table')).scene.revision;
  await page.route(endpoint+'/v1/scenes/room-table/commands',async route=>{
    await request('/v1/scenes/room-table/commands',route.request().postDataJSON());
    await route.abort();
  },{times:1});
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await expect(page.getByRole('button',{name:'Retry exact command'})).toBeEnabled();
  await page.getByRole('checkbox',{name:'Read-only session'}).check();
  await expect(page.getByRole('button',{name:'Retry exact command'})).toBeDisabled();
  expect((await request('/v1/scenes/room-table')).scene.revision).toBe(beforeLost+1);
  await page.getByRole('checkbox',{name:'Read-only session'}).uncheck();
  await page.getByRole('button',{name:'Retry exact command'}).click();
  await expect(page.getByRole('button',{name:'Retry exact command'})).toHaveCount(0);
  expect((await request('/v1/scenes/room-table')).scene.revision).toBe(beforeLost+1);
  await page.getByRole('button',{name:'Connect',exact:true}).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button',{name:'3D',exact:true}).click();
  await page.locator('canvas').waitFor();
  await page.waitForTimeout(350);
  await mkdir('test-results',{recursive:true});
  await page.screenshot({path:'test-results/rust-edit-mode.png',fullPage:true});

  // Existing viewer picking selects a Rust instance, not a separate legacy scene.
  await page.getByRole('button',{name:'Zone · Work zone',exact:true}).click();
  const canvas=await page.locator('canvas').boundingBox();
  await page.mouse.click(canvas.x+canvas.width*.49,canvas.y+canvas.height*.52);
  await expect(page.getByRole('button',{name:'Lab workbench',exact:true})).toHaveAttribute('aria-pressed','true');

  // A delayed older poll cannot roll back a newer authoritative revision.
  let releaseOld, started;
  const startedPoll=new Promise(resolve=>{started=resolve;});
  await page.route(endpoint+'/v1/scenes/room-table',async route=>{
    const old=await request('/v1/scenes/room-table');
    started(old.scene);
    await new Promise(resolve=>{releaseOld=resolve;});
    await route.fulfill({json:old});
  },{times:1});
  await page.getByRole('button',{name:'Refresh',exact:true}).click();
  const previous=await startedPoll;
  await request('/v1/scenes/room-table/commands',{schema_version:'0.1.0',command_id:'newer-than-poll',scene_id:previous.id,expected_scene_revision:previous.revision,
    action:{operation:'set_instance_transform',instance_id:'table-01',transform:previous.instances[0].transform}});
  await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await expect(page.getByTestId('rust-revision')).toHaveText('Revision '+(previous.revision+1));
  releaseOld();
  await page.waitForTimeout(200);
  await expect(page.getByTestId('rust-revision')).toHaveText('Revision '+(previous.revision+1));
  // Keep all polls malformed until assertions finish; a single response can be superseded.
  const malformedSnapshot=async route=>{
    const snapshot=await request('/v1/scenes/room-table');
    snapshot.scene.schema_version='unsupported';
    await route.fulfill({json:snapshot});
  };
  await page.route(endpoint+'/v1/scenes/room-table',malformedSnapshot);
  await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('Unsupported Rust snapshot');
  await expect(page.getByRole('button',{name:'Lab workbench',exact:true})).toBeVisible();
  await page.unroute(endpoint+'/v1/scenes/room-table',malformedSnapshot);
  await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await expect(page.getByRole('button',{name:'Edit mode',exact:true})).toBeEnabled();
  // Disconnect preserves the last scene but disables further edits.
  service.kill();await once(service,'exit');
  await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('unavailable',{timeout:10000});
  await expect(page.getByRole('button',{name:'New work zone',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'2D Plan',exact:true}).click();
  await expect(page.getByRole('button',{name:'Rotate selected object right'})).toBeDisabled();
  await expect(page.getByRole('button',{name:'Lab workbench',exact:true})).toBeVisible();
  expect(errors).toEqual([]);
  expect(legacyRequests).toEqual([]);
  // Old bookmarks resolve to saved-room storage in the same editor.
  const rooms=await browser.newPage();
  await rooms.goto(origin+'/?runtime=project');
  await expect(rooms).toHaveURL(origin+'/?storage=rooms');
  await expect(rooms.getByRole('complementary',{name:'Rust inspector'})).toHaveCount(0);
  await expect(rooms.getByRole('button',{name:'Import OI project',exact:true})).toBeEnabled();
  await rooms.getByLabel('Import OI project file',{exact:true}).setInputFiles(path.resolve('scripts/fixtures/rust-scene/room-table.oi.json'));
  await expect(rooms.locator('#workspace-panel')).toContainText('Lab workbench');
  await rooms.close();
  console.log('PASS real Rust/browser/Python edits, plan drag/cancel, region resize, undo/redo, conflicts, read-only and disconnect isolation.');
}finally{
  await browser?.close();
  for(const child of [service,ui])if(child.exitCode===null)child.kill();
}
