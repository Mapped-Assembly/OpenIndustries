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
  await button('Import…').click();
  const imports=page.getByRole('group',{name:'Import options'});
  await expect(imports).toBeVisible();
  await expect(imports.getByLabel('Import native package')).toBeDisabled();
  await imports.getByLabel('Load OI scene file').setInputFiles('scripts/fixtures/rust-scene/room-table.oi.json');
  await expect(imports).toBeHidden();
  try {await revision(0);}catch(error){console.error(await page.locator('body').innerText(),errors);throw error;}
  await button('Lab workbench').click();
  await button('Edit mode').click();
  await expect(page.locator('.rust-inspector')).toHaveCount(0);
  await movePlan(page,'table-01',1,0);
  // Draft actions must fit beside the scene and file controls, even on a phone.
  const bar=page.getByRole('group',{name:'Workspace controls'});
  const desktop=page.viewportSize();
  for(const width of [1898,1660,1440,1300,1160,1159,980,880,750,660,390,320]){
    await page.setViewportSize({width,height:844});
    await expect(button('Scene settings')).toHaveCount(width<1160?1:0);
    await expect(button('More actions')).toHaveCount(width<660?1:0);
    await expect.poll(()=>bar.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.offsetHeight<=60),
      {message:`Workspace controls should fit one row at ${width}px`}).toBe(true);
    await expect(button('Apply')).toBeInViewport();
    await expect(button('Cancel')).toBeInViewport();
  }
  await button('Scene settings').click();
  await expect(page.getByLabel('Scene storage')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button('Scene settings')).toBeFocused();
  await button('More actions').click();
  await expect(button('Undo')).toBeDisabled();
  await expect(button('Fullscreen')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button('Apply')).toBeEnabled();
  await page.setViewportSize(desktop);
  await button('Apply').click();await revision(1);
  await button('Undo').click();await revision(2);
  await button('Redo').click();await revision(3);
  await page.reload();
  await expect(page.getByLabel('Saved offline scenes')).toHaveValue('room-table');
  await button('Open offline scene').click();await revision(3);
  await button('Lab workbench').click();
  expect((await downloadJSON(page,'Back up workspace')).instances[0].transform.translation_m[0]).toBe(3);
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
  expect((await downloadJSON(page,'Back up workspace')).instances[0].transform.translation_m[0]).toBe(3.5);
  await other.close();
  await button('Edit mode').click();await checkWorkspaceEditing(page,4);
  await button('New empty scene').click();
  await expect(page.getByRole('alert')).toContainText('already exists');
  await revision(10);
  // Hierarchical native snapshots retain explicit group membership without an inspector.
  const original=await downloadJSON(page,'Back up workspace');
  const grouped=structuredClone(original);
  grouped.id='grouped-bench';grouped.revision=0;grouped.schema_version='0.4.0';
  grouped.items=[{id:'bench',name:'Bench assembly',instance_ids:['table-01']}];
  await page.getByLabel('Rust scene ID').fill('grouped-bench');
  await page.getByLabel('Load OI scene file').setInputFiles({name:'grouped.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(grouped))});
  const unsupported=process.argv.includes('--expect-unsupported');
  if(unsupported){
    await expect(page.getByRole('alert')).toContainText('unknown field `items`');
    await revision(10);
    expect(await downloadJSON(page,'Back up workspace')).toEqual(original);
  }else{
    try{await revision(0);}catch(error){console.error(await page.getByRole('alert').allTextContents());throw error;}
    await expect(button('Bench assembly')).toBeVisible();
    await button('Export…').click();
    const exports=page.getByRole('group',{name:'Export options'});
    await expect(exports.getByRole('button',{name:'Share scene',exact:true})).toBeDisabled();
    await expect(exports).toContainText('Use a workspace backup');
    await expect(exports.getByRole('button',{name:'Export selected equipment',exact:true})).toBeDisabled();
    await page.keyboard.press('Escape');
    expect((await downloadJSON(page,'Back up workspace')).items).toEqual(grouped.items);
  }
  const saved=unsupported?original:grouped;
  const selected=button(unsupported?'Lab workbench':'Bench assembly');
  await page.reload();
  const picker=page.getByLabel('Saved offline scenes');
  if(unsupported)await expect(picker.locator('option[value="grouped-bench"]')).toHaveCount(0);
  await picker.selectOption(saved.id);
  await button('Open offline scene').click();await revision(saved.revision);
  await selected.click();
  await expect(selected).toHaveAttribute('aria-pressed','true');
  // Storage switches keep the named snapshot separate from the active room draft.
  await page.getByLabel('Scene storage').selectOption('rooms');
  await expect(page.getByLabel('Scene storage')).toHaveValue('rooms');
  await expect(page.getByLabel('Local draft status')).toHaveText('Local draft saved');
  await expect(page.locator('.asset')).toHaveCount(0);
  await page.getByLabel('Scene storage').selectOption('browser');
  await picker.selectOption(saved.id);
  await button('Open offline scene').click();await revision(saved.revision);
  expect(await downloadJSON(page,'Back up workspace')).toEqual(saved);
  expect(errors).toEqual([]);expect(requests).toEqual([]);
  console.log('PASS offline Rust plan edits, undo/redo, cross-tab updates, collision protection and storage navigation:',unsupported?'grouped snapshot rejected without data loss':'grouped snapshot imported and reopened');
}finally{await browser.close();await server.close();}
