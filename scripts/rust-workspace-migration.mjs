import {checkWorkspaceEditing} from './rust-workspace-editing.mjs';
import {expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';

/** Exercise one-way imports against the actual service and verify the source survives. */
export async function checkWorkspaceMigration(browser,origin,endpoint,request,fixture) {
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  try {
    await page.goto(origin+'/?runtime=rust&endpoint='+encodeURIComponent(endpoint)+'&scene=equipment');
    await page.getByText('Import equipment or copy a workspace').click();
    const upload=page.getByLabel('Import Forma or STEP files');
    await upload.setInputFiles(['scripts/fixtures/form-import/hardware-ir-0.2.json','scripts/fixtures/form-workflows/opencode/models/block.step']);
    await expect(page.getByTestId('rust-revision')).toHaveText('Revision 0',{timeout:30000});
    const imported=(await request('/v1/scenes/equipment')).scene;
    expect(imported.instances).toHaveLength(2);
    expect(imported.source_oi.assets.map(a=>a.source.kind).sort()).toEqual(['form','step']);
    const download=page.waitForEvent('download');
    await page.getByRole('button',{name:'Export OI project'}).click();
    const exported=JSON.parse(await readFile(await (await download).path(),'utf8'));
    expect(exported.instances.map(i=>i.id)).toEqual(imported.instances.map(i=>i.id));
    await page.getByRole('button',{name:'GIF studio',exact:true}).click();
    await page.getByLabel('GIF resolution').selectOption('320');
    await page.locator('.capture-panel').getByLabel('Duration').selectOption('2');
    await page.getByRole('button',{name:'Render GIF',exact:true}).click();
    await expect(page.getByText('Download GIF',{exact:true})).toBeVisible({timeout:90000});
    await page.getByLabel('Close GIF studio').click();
    await page.evaluate(async manifest=>{
      const {hydrateManifest,readManifest}=await import('/src/lib/workspace.ts');
      const {saveWorkspaceDraft}=await import('/src/lib/workspace-draft.ts');
      await saveWorkspaceDraft(hydrateManifest(readManifest(manifest),[]),null,'migration-source');
    },fixture);
    await page.getByLabel('Rust scene ID').fill('draft-copy');
    await page.getByRole('button',{name:'Copy active browser draft'}).click();
    await expect(page.getByRole('button',{name:'Lab workbench',exact:true})).toBeVisible();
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
