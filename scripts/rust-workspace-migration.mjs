import {checkWorkspaceEditing} from './rust-workspace-editing.mjs';
import {expect} from '@playwright/test';
import {readFile,mkdir} from 'node:fs/promises';

/** Exercise one-way imports against the actual service and verify the source survives. */
export async function checkWorkspaceMigration(browser,origin,endpoint,request,fixture) {
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  try {
    await page.goto(origin+'/?runtime=rust&endpoint='+encodeURIComponent(endpoint)+'&scene=equipment');
    await page.getByRole('button',{name:'Import…',exact:true}).click();
    await page.getByText('Import equipment or copy a workspace').click();
    const upload=page.getByLabel('Import Forma or STEP files');
    await upload.setInputFiles(['scripts/fixtures/form-import/hardware-ir-0.2.json','scripts/fixtures/form-workflows/opencode/models/block.step']);
    await expect(page.getByTestId('rust-revision')).toHaveText('Revision 0',{timeout:30000});
    const imported=(await request('/v1/scenes/equipment')).scene;
    expect(imported.instances).toHaveLength(2);
    expect(imported.source_oi.assets.map(a=>a.source.kind).sort()).toEqual(['form','step']);
    const trigger=page.getByRole('button',{name:'Export…',exact:true});
    const menu=page.getByRole('group',{name:'Export options'});
    await expect(page.getByRole('button',{name:/^Export (native package|OI project|Forma project)$/})).toHaveCount(0);
    await mkdir('test-results',{recursive:true});
    for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
      await page.setViewportSize(viewport);
      const toolbar=page.getByRole('group',{name:'Workspace controls'});
      await expect.poll(()=>toolbar.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.offsetHeight<=60)).toBe(true);
      await trigger.focus();await page.keyboard.press('Enter');
      await expect(menu).toBeVisible();
      await expect(menu.getByRole('button',{name:'Back up workspace',exact:true})).toBeFocused();
      await expect(menu).toContainText('.forma.zip');
      await expect(menu).toContainText('.oi.json');
      await expect(menu).toContainText('.forma.json');
      const box=await menu.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(viewport.width);
      expect(box.y).toBeGreaterThanOrEqual(0);expect(box.y+box.height).toBeLessThanOrEqual(viewport.height);
      await page.screenshot({path:`test-results/export-menu-${viewport.width}.png`});
      await page.keyboard.press('Escape');await expect(menu).toBeHidden();await expect(trigger).toBeFocused();
    }
    await page.setViewportSize({width:1440,height:1000});
    await trigger.click();await page.locator('header').click();await expect(menu).toBeHidden();
    const download=page.waitForEvent('download');
    await trigger.click();
    await page.getByRole('button',{name:'Share scene',exact:true}).click();
    const shared=await download;expect(shared.suggestedFilename()).toBe('equipment.oi.json');
    const exported=JSON.parse(await readFile(await shared.path(),'utf8'));
    expect(exported.instances.map(i=>i.id)).toEqual(imported.instances.map(i=>i.id));
    await expect(menu).toBeHidden();await expect(trigger).toBeFocused();
    await page.getByRole('button',{name:'Import contract bench',exact:true}).click();
    await trigger.click();
    const equipmentDownload=page.waitForEvent('download');
    await menu.getByRole('button',{name:'Export selected equipment',exact:true}).click();
    const equipment=await equipmentDownload;
    expect(equipment.suggestedFilename()).toMatch(/\.forma\.json$/);
    const source=JSON.parse(await readFile(await equipment.path(),'utf8'));
    expect(source.overview.title).toBe('Import contract bench');
    expect(source.hardware_ir_version).toBe('0.2');
    await expect(page.getByRole('button',{name:'GIF studio',exact:true})).toHaveCount(0);
    await expect(page.locator('.capture-panel')).toHaveCount(0);
    await page.evaluate(async manifest=>{
      const {hydrateManifest,readManifest}=await import('/src/lib/workspace.ts');
      const {saveWorkspaceDraft}=await import('/src/lib/workspace-draft.ts');
      await saveWorkspaceDraft(hydrateManifest(readManifest(manifest),[]),null,'migration-source');
    },fixture);
    await page.getByLabel('Rust scene ID').fill('draft-copy');
    await page.getByRole('button',{name:'Import…',exact:true}).click();
    await page.getByRole('button',{name:'Copy active browser draft'}).click();
    await expect(page.getByRole('button',{name:'Lab workbench',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Import…',exact:true}).click();
    await page.getByRole('button',{name:'Copy active browser draft'}).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('button',{name:'Lab workbench',exact:true})).toBeVisible();
    expect((await request('/v1/scenes/draft-copy')).scene.revision).toBe(0);
    expect(await page.evaluate(async()=>{
      const {loadWorkspaceDraft}=await import('/src/lib/workspace-draft.ts');
      return (await loadWorkspaceDraft(null)).roomId;
    })).toBe('migration-source');
    await page.getByRole('button',{name:'Lab workbench',exact:true}).click();
    await page.getByRole('button',{name:'Edit mode',exact:true}).click();
    await checkWorkspaceEditing(page,0);
  } catch(error) {
    console.error(await page.locator('body').innerText());
    throw error;
  } finally {await page.close();}
}
