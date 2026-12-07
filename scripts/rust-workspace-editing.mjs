import {expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';

/** Exercise the same timeline and portable room edits against either Rust host. */
export async function checkWorkspaceEditing(page,base){
  const button=name=>page.getByRole('button',{name,exact:true});
  const revision=n=>expect(page.getByTestId('rust-revision')).toHaveText('Revision '+(base+n));
  await page.locator('summary').filter({hasText:'Animation timeline'}).click();
  await page.getByLabel('Keyframe time',{exact:true}).fill('1');
  await page.getByLabel('Keyframe position X').fill('6');
  await button('Add / update keyframe').click();await revision(1);
  await button('Undo').click();await revision(2);
  await expect(page.getByText('No keyframes for this target yet.')).toBeVisible();
  await button('Redo').click();await revision(3);
  await expect(page.getByLabel('Keyframe position X')).toHaveValue('6');
  await button('Reset to base layout').click();
  await page.locator('summary').filter({hasText:'Room and equipment'}).click();
  await page.getByLabel('Width',{exact:true}).fill('13');
  await button('Update room').click();await revision(4);
  await button('Duplicate').click();await revision(5);
  const download=page.waitForEvent('download');
  await button('Export OI project').click();
  const document=JSON.parse(await readFile(await (await download).path(),'utf8'));
  expect(document.room[0]).toBe(13);
  expect(document.animation.tracks[0].keys[0].position[0]).toBe(6);
  expect(document.instances).toHaveLength(2);
  await button('Undo').click();await revision(6);
}
