/** Browser regression for authored coordinates, optional aids, and translated scene framing. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile,mkdir} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
const port=5187,origin=`http://127.0.0.1:${port}`;
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port',String(port)],{stdio:'ignore'});
let browser;
try {
 for(let i=0;i<100;i++){try{if((await fetch(origin)).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 const args=process.env.CHROME_ARGS?JSON.parse(await readFile(process.env.CHROME_ARGS,'utf8')):['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'];
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args});
 const page=await browser.newPage({viewport:{width:1500,height:1050}}),errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.log('PAGEERROR',e.message);});
 await page.goto(origin);
 const fixture=JSON.parse(await readFile('scripts/fixtures/rust-scene/room-table.oi.json','utf8'));
 fixture.instances=fixture.instances.slice(0,1);fixture.instances[0].position=[20,5,-15];fixture.room=[24,18,6];
 await page.getByLabel('Rust scene ID').fill('off-center');
 await page.getByLabel('Load OI scene file').setInputFiles({name:'offset.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
 await expect(page.getByTestId('rust-revision')).toHaveText('Revision 0',{timeout:20000}).catch(async e=>{console.log((await page.locator('body').innerText()).slice(0,1800));throw e;});
 const canvas=page.locator('.rust-stage canvas');
 await expect(canvas).toHaveAttribute('data-reference-grid','false');
 await expect.poll(async()=>Number((await canvas.getAttribute('data-camera-target')).split(',')[0])).toBeCloseTo(20,1);
 assert((await canvas.getAttribute('data-camera-target')).split(',').map(Number)[1]>=5);
 await page.getByRole('button',{name:'Reference grid (view only)',exact:true}).click();
 await expect(canvas).toHaveAttribute('data-reference-grid','true');
 await page.getByRole('button',{name:'Reference grid (view only)',exact:true}).click();
 await page.getByRole('button',{name:'2D Plan',exact:true}).click();
 const svg=page.locator('.oi-plan-svg');
 const box=(await svg.getAttribute('viewBox')).split(' ').map(Number);
 assert(Math.abs(box[0]+box[2]/2-20)<.01);assert(Math.abs(box[1]+box[3]/2+15)<.01);
 await expect(page.getByTestId('plan-reference-grid')).toHaveCount(0);
 await page.getByRole('button',{name:'Reference grid',exact:true}).click();
 await expect(page.getByTestId('plan-reference-grid')).toHaveCount(1);
 // A different scene with identical room dimensions must get a fresh camera frame.
 fixture.instances[0].position=[-30,10,40];
 await page.getByLabel('Rust scene ID').fill('second-offset');
 await page.getByLabel('Load OI scene file').setInputFiles({name:'second.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
 await expect.poll(async()=>{const b=(await svg.getAttribute('viewBox')).split(' ').map(Number);return b[0]+b[2]/2;}).toBeCloseTo(-30,1);
 await page.getByRole('button',{name:'3D',exact:true}).click();
 await expect.poll(async()=>Number((await canvas.getAttribute('data-camera-target')).split(',')[0])).toBeCloseTo(-30,1);
 await mkdir('test-results/spatial-fidelity',{recursive:true});
 await page.screenshot({path:'test-results/spatial-fidelity/translated-scene.png'});
 if(process.env.WAREHOUSE_SCENE){
  await page.getByLabel('Rust scene ID').fill('warehouse-fidelity');
  await page.getByLabel('Load OI scene file').setInputFiles(process.env.WAREHOUSE_SCENE);
  await expect(page.getByTestId('rust-revision')).toHaveText('Revision 0');
  await expect(canvas).toHaveAttribute('data-scene-instances','1074',{timeout:60000});
  await expect.poll(async()=>Number((await canvas.getAttribute('data-camera-target')).split(',')[0]),{timeout:60000}).toBeCloseTo(12,0);
  await expect(page.locator('.rust-item')).toHaveCount(JSON.parse(await readFile(process.env.WAREHOUSE_SCENE,'utf8')).assets.length);
  await expect(page.locator('.rust-item').filter({hasText:'900 instances'})).toHaveCount(1);
  const group=page.locator('.rust-item').filter({hasText:'900 instances'});
  await group.locator('summary').click();
  const placement=group.locator('details button').nth(1);
  await placement.click();
  await expect(placement).toHaveAttribute('aria-pressed','true');
  await expect(group.locator('.rust-item-card')).toHaveAttribute('aria-pressed','true');
  await group.locator('summary').click();
  await page.waitForTimeout(1000);
  const pallet=page.locator('.rust-item').filter({hasText:'90 instances'});
  await pallet.scrollIntoViewIfNeeded();
  await pallet.screenshot({path:'test-results/spatial-fidelity/pallet-thumbnail.png'});
  await page.screenshot({path:'test-results/spatial-fidelity/warehouse.png'});
  await page.getByRole('button',{name:'2D Plan',exact:true}).click();
  await page.getByRole('button',{name:'Reference grid',exact:true}).click();
  await page.getByRole('button',{name:'Fit',exact:true}).click();
  await page.screenshot({path:'test-results/spatial-fidelity/warehouse-plan.png'});
 }
 assert.deepEqual(errors,[]);console.log('PASS authored world coordinates, optional grids, plan fit and scene-switch camera isolation');
}finally{await browser?.close();server.kill();}
