import {checkWorkspaceEditing} from './rust-workspace-editing.mjs';
import {movePlan,downloadJSON} from './rust-plan-editing.mjs';
import {chromium,expect} from '@playwright/test';
import {createServer,preview} from 'vite';

const options={host:'127.0.0.1',port:5197,strictPort:true};
const production=process.argv.includes('--production');
const server=production?await preview({preview:options}):await createServer({server:options});
if(!production)await server.listen();
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
  const context=await browser.newContext();
  const page=await context.newPage();
  const errors=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',request=>{if(request.url().includes('/v1/'))requests.push(request.url());});
  const button=name=>page.getByRole('button',{name,exact:true});
  const revision=n=>expect(page.getByTestId('rust-revision')).toHaveText('Revision '+n);
  await page.goto(server.resolvedUrls.local[0]);
  await expect(page.getByLabel('Scene storage')).toHaveValue('browser');
  await expect(page.getByText('Legacy workspace',{exact:true})).toHaveCount(0);
  await page.getByLabel('Load OI scene file').setInputFiles('scripts/fixtures/rust-scene/room-table.oi.json');
  try {await revision(0);}catch(error){console.error(await page.locator('body').innerText(),errors);throw error;}
  await button('Lab workbench').click();
  await button('Edit mode').click();
  await expect(page.locator('.rust-inspector')).toHaveCount(0);
  await movePlan(page,'table-01',1,0);
  await button('Apply').click();await revision(1);
  await button('Undo').click();await revision(2);
  await button('Redo').click();await revision(3);
  await page.reload();
  await expect(page.getByLabel('Saved offline scenes')).toHaveValue('room-table');
  await button('Open offline scene').click();await revision(3);
  await button('Lab workbench').click();
  expect((await downloadJSON(page,'Download offline snapshot')).instances[0].transform.translation_m[0]).toBe(3);
  const other=await page.context().newPage();
  await other.goto(page.url());
  await other.getByRole('button',{name:'Open offline scene'}).click();
  await expect(other.getByTestId('rust-revision')).toHaveText('Revision 3');
  await other.getByRole('button',{name:'Lab workbench',exact:true}).click();
  await other.getByRole('button',{name:'Edit mode'}).click();
  await movePlan(other,'table-01',.5,0);
  await other.getByRole('button',{name:'Apply',exact:true}).click();
  await expect(other.getByTestId('rust-revision')).toHaveText('Revision 4');
  await revision(4);
  expect((await downloadJSON(page,'Download offline snapshot')).instances[0].transform.translation_m[0]).toBe(3.5);
  await other.close();
  await button('Edit mode').click();await checkWorkspaceEditing(page,4);
  await button('New empty scene').click();
  await expect(page.getByRole('alert')).toContainText('already exists');
  await revision(10);
  // Hierarchical native snapshots retain explicit group membership without an inspector.
  const grouped=await downloadJSON(page,'Download offline snapshot');
  grouped.id='grouped-bench';grouped.revision=0;grouped.schema_version='0.4.0';
  grouped.items=[{id:'bench',name:'Bench assembly',instance_ids:['table-01']}];
  await page.getByLabel('Rust scene ID').fill('grouped-bench');
  await page.getByLabel('Load OI scene file').setInputFiles({name:'grouped.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(grouped))});
  try{await revision(0);}catch(error){console.error(await page.getByRole('alert').allTextContents());throw error;}
  await expect(button('Bench assembly')).toBeVisible();
  expect((await downloadJSON(page,'Download offline snapshot')).items).toEqual(grouped.items);
  await page.reload();
  await page.getByLabel('Saved offline scenes').selectOption('grouped-bench');
  await button('Open offline scene').click();await revision(0);
  await button('Bench assembly').click();
  await expect(button('Bench assembly')).toHaveAttribute('aria-pressed','true');
  // Storage switches keep the named snapshot separate from the active room draft.
  await page.getByLabel('Scene storage').selectOption('rooms');
  await expect(page.getByLabel('Scene storage')).toHaveValue('rooms');
  await expect(page.getByLabel('Local draft status')).toHaveText('Local draft saved');
  await expect(page.locator('.asset')).toHaveCount(0);
  await page.getByLabel('Scene storage').selectOption('browser');
  await page.getByLabel('Saved offline scenes').selectOption('grouped-bench');
  await button('Open offline scene').click();await revision(0);
  expect((await downloadJSON(page,'Download offline snapshot')).items).toEqual(grouped.items);
  expect(errors).toEqual([]);expect(requests).toEqual([]);
  console.log('PASS offline Rust plan edits, undo/redo, cross-tab updates, grouped snapshot import/reopen, collision protection and storage navigation without a service.');
}finally{await browser.close();await server.close();}
