import {expect, type Page} from '@playwright/test';

/** The saved-room timeline is available in the fullscreen workspace, not an inspector. */
export async function openTimeline(page:Page){
  const enter=page.getByRole('button',{name:'Enter fullscreen',exact:true});
  if(await enter.count())await enter.click();
  await expect(page.getByRole('button',{name:'Exit fullscreen',exact:true})).toBeVisible();
  const toggle=page.locator('.workspace-toggle');
  await expect(toggle).toBeVisible();
  if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
  await expect(page.locator('.timeline')).toBeAttached();
  await page.getByRole('button',{name:'Animate',exact:true}).click();
}

export async function closeTimeline(page:Page){
  const exit=page.getByRole('button',{name:'Exit fullscreen',exact:true});
  if(await exit.count()){
    const toggle=page.locator('.workspace-toggle');
    if(await toggle.getAttribute('aria-expanded')==='true')await toggle.click();
    await exit.click();
    await expect(exit).toHaveCount(0);
    await expect.poll(()=>page.evaluate(()=>document.fullscreenElement===null)).toBe(true);
  }
}

export async function expectFullWidthWorkbench(page:Page){
  await expect(page.locator('.rust-inspector')).toHaveCount(0);
  await expect.poll(()=>page.locator('.rust-stage').evaluate(el=>Math.round(el.getBoundingClientRect().width))).toBe(page.viewportSize()!.width);
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight&&document.documentElement.scrollWidth<=innerWidth)).toBe(true);
}
