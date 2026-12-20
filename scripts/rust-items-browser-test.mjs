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
async function testHierarchy() {
  const lines=createInterface({input:service.stdout});
  let timer;
  const [line]=await Promise.race([once(lines,'line'),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Rust service did not report readiness: '+logs)),15000);service.once('error',reject);service.once('exit',code=>reject(new Error('Rust service exited before readiness: '+code+' '+logs)));})]);
  clearTimeout(timer);lines.close();
  const endpoint=JSON.parse(line).endpoint;
  await waitForUI();
  const identity=(await (await fetch(endpoint+'/health')).json()).identity;
  const request=async(route,body)=>{const r=await fetch(endpoint+route,{method:body?'POST':'GET',headers:{'X-Forma-Workspace':identity.workspace_id,'X-Forma-Session':identity.session_id,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});const v=await r.json();if(!r.ok)throw new Error(JSON.stringify(v));return v;};
  const {logicalItemsFixture}=await import('./fixtures/rust-scene/logical-items.mjs');
  const fixture=logicalItemsFixture();
  await request('/v1/scenes',{format:'oi',scene_id:'room-table',document:fixture.document});
  const unsupported=process.argv.includes('--expect-unsupported');
  const {capabilities}=await request('/v1/scenes/room-table/capabilities');
  console.log('Scene capabilities:',JSON.stringify(capabilities));
  expect(capabilities.operations).toContain('set_instance_transform');
  expect(capabilities.operations.includes('set_items')).toBe(!unsupported);
  const assign=()=>request('/v1/scenes/room-table/commands',{schema_version:'0.1.0',command_id:'items',scene_id:'room-table',expected_scene_revision:0,action:{operation:'set_items',items:fixture.items}});
  const original=await request('/v1/scenes/room-table');
  if(unsupported)await expect(assign()).rejects.toThrow(/unknown variant `set_items`/);
  else await assign();
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined,
    args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error('PAGE ERROR',e.message);});
  const legacyRequests=[];page.on('request',r=>{if(r.url().includes('/api/'))legacyRequests.push(r.url());});
  await page.goto(origin+'/?runtime=rust&endpoint='+encodeURIComponent(endpoint)+'&scene=room-table');
  await page.getByRole('button',{name:'Connect',exact:true}).click();
  const hierarchy=page.getByRole('complementary',{name:'Assets and work zones'});
  if(unsupported){
    await expect(page.getByTestId('rust-revision')).toHaveText('Revision 0');
    await expect(hierarchy.locator('.rust-item-card')).toHaveCount(original.scene.instances.length);
    await page.getByRole('button',{name:'Edit mode',exact:true}).click();
    await expect(
      page.locator('summary').filter({ hasText: /^Group components$/ })
    ).toHaveCount(0);
    await expect(page.getByRole('button',{name:/^(Create group|Ungroup )/})).toHaveCount(0);
    await hierarchy.getByRole('button',{name:'Forearm',exact:true}).click();
    await page.getByRole('button',{name:'2D Plan',exact:true}).click();
    await expect(page.locator('.oi-plan-object.selected')).toHaveCount(1);
    expect(await request('/v1/scenes/room-table')).toEqual(original);
    expect(errors).toEqual([]);
    expect(legacyRequests).toEqual([]);
    console.log('PASS unsupported membership: rejected write, unchanged scene, individual selection only.');
    return;
  }
  await expect(hierarchy.locator('.rust-item-card')).toHaveCount(3);
  await expect(hierarchy.locator('img')).toHaveCount(3);
  const images=await hierarchy.locator('img').evaluateAll(images=>images.map(i=>i.src));
  expect(new Set(images).size).toBe(3);
  const before=await request('/v1/scenes/room-table');
  await hierarchy.getByRole('button',{name:'robot arm_1',exact:true}).click();
  await expect(hierarchy.getByRole('button',{name:'robot arm_1',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.rust-inspector')).toHaveCount(0);
  await page.getByRole('button',{name:'2D Plan',exact:true}).click();
  await expect(page.locator('.oi-plan-object.selected')).toHaveCount(3);
  await hierarchy.getByText('Components (3)',{exact:true}).click();
  await hierarchy.getByRole('button',{name:'Forearm',exact:true}).click();
  await expect(hierarchy.getByRole('button',{name:'Forearm',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.oi-plan-object.selected')).toHaveCount(1);
  expect(await request('/v1/scenes/room-table')).toEqual(before);
  await hierarchy.getByRole('button',{name:'table_1',exact:true}).click();
  await expect(hierarchy.getByRole('button',{name:'table_1',exact:true})).toHaveAttribute('aria-pressed','true');
  await hierarchy.getByRole('button',{name:'table lamp',exact:true}).click();
  await expect(hierarchy.getByRole('button',{name:'table lamp',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'3D',exact:true}).click();
  await mkdir('test-results/logical-items',{recursive:true});
  await page.screenshot({path:'test-results/logical-items/desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:1000});
  await hierarchy.scrollIntoViewIfNeeded();
  await page.screenshot({path:'test-results/logical-items/mobile.png',fullPage:true});
  // A second explicit assembly with identical component names remains a distinct item.
  const next=structuredClone(before.scene);next.id='two-arms';next.revision=0;
  for(const id of fixture.items[0].instance_ids){const copy=structuredClone(next.instances.find(i=>i.id===id));copy.id+='-copy';copy.transform.translation_m[2]+=1;next.instances.push(copy);}
  next.items.push({id:'robot-2',name:'robot arm_2',instance_ids:fixture.items[0].instance_ids.map(id=>id+'-copy')});
  // Parenting is not logical membership: a lamp supported in the table frame stays separate.
  next.instances.find(i=>i.id==='lamp-1').parent_id='table-1';
  await request('/v1/scenes',{format:'native',document:next});
  await page.goto(origin+'/?runtime=rust&connect=1&endpoint='+encodeURIComponent(endpoint)+'&scene=two-arms');
  await expect(hierarchy.locator('.rust-item-card')).toHaveCount(4);
  await hierarchy.getByRole('button',{name:'robot arm_2',exact:true}).click();
  await expect(hierarchy.getByRole('button',{name:'robot arm_1',exact:true})).toHaveAttribute('aria-pressed','false');
  await expect(hierarchy.getByRole('button',{name:'robot arm_2',exact:true})).toHaveAttribute('aria-pressed','true');
  expect(errors).toEqual([]);
  console.log('PASS explicit three-item thumbnails, component inspection, group selection, mobile layout, distinct repeated assemblies and unchanged scene state.');
}
try{await testHierarchy();}finally{
  await browser?.close();
  for(const child of [service,ui])if(child.exitCode===null)child.kill();
}
