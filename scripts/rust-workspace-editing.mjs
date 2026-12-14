import {expect} from '@playwright/test';
import {downloadJSON} from './rust-plan-editing.mjs';

/** Exercise retained plan edits and command history against either Rust host. */
export async function checkWorkspaceEditing(page,base){
  const button=name=>page.getByRole('button',{name,exact:true});
  const revision=n=>expect(page.getByTestId('rust-revision')).toHaveText('Revision '+(base+n));
  await button('2D Plan').click();
  await page.getByRole('button',{name:'Rotate selected object right'}).click();
  await button('Apply').click();await revision(1);
  await button('Undo').click();await revision(2);
  await button('Redo').click();await revision(3);
  const document=await downloadJSON(page,'Export OI project');
  expect(document.instances).toHaveLength(1);
  expect(document.instances[0].rotation[1]).toBe(35);
  await button('New work zone').click();
  await button('Apply').click();await revision(4);
  await expect(button('Zone · Work zone')).toBeVisible();
  await button('Undo').click();await revision(5);
  await expect(button('Zone · Work zone')).toHaveCount(0);
  await button('Redo').click();await revision(6);
  await expect(button('Zone · Work zone')).toBeVisible();
}
