import {expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';

/** Use real pointer gestures in the metric plan rather than removed position fields. */
export async function movePlan(page,id,dx,dz){
  await page.getByRole('button',{name:'2D Plan',exact:true}).click();
  const shape=page.locator(`[data-instance-id="${id}"]`);
  await expect(shape).toBeVisible();
  const points=await shape.evaluate((element,[dx,dz])=>{
    const polygon=element.querySelector('polygon');
    const box=polygon.getBBox(),matrix=polygon.getScreenCTM();
    const from=new DOMPoint(box.x+box.width/2,box.y+box.height/2).matrixTransform(matrix);
    const to=new DOMPoint(box.x+box.width/2+dx,box.y+box.height/2+dz).matrixTransform(matrix);
    return {from:{x:from.x,y:from.y},to:{x:to.x,y:to.y}};
  },[dx,dz]);
  await page.mouse.move(points.from.x,points.from.y);
  await page.mouse.down();
  await page.mouse.move(points.to.x,points.to.y,{steps:8});
  await page.mouse.up();
}

export async function downloadJSON(page,name){
  if(name==='Back up workspace'||name==='Share scene')await page.getByRole('button',{name:'Export…',exact:true}).click();
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name,exact:true}).click();
  return JSON.parse(await readFile(await (await pending).path(),'utf8'));
}
