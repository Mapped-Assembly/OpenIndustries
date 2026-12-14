import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';

/**
 * Browser-level check for the first-person viewport. Run against an already
 * started local production server (npm run build && npm start).
 */
const browser = await chromium.launch({ headless: true });
const errors = [];
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', error => errors.push(error.message));
try {
  await page.goto('http://127.0.0.1:8787/?scene=cleanroom');
  await page.locator('canvas').waitFor();
  await page.getByRole('button', { name: 'POV', exact: true }).click();
  const canvas = page.locator('.oi-pov-viewport canvas');
  await expect(canvas).toBeVisible();
  await expect.poll(() => canvas.getAttribute('data-camera-mode')).toBe('pov');
  await expect(page.getByLabel('Viewport frame rate')).toHaveText(/^[1-9]\d* FPS$/);
  const starting = await canvas.getAttribute('data-camera-position');
  assert.ok(starting, 'POV exposes a camera pose for inspection');
  const position=async()=> (await canvas.getAttribute('data-camera-position')).split(',').map(Number);
  const rotation=async()=> (await canvas.getAttribute('data-camera-rotation')).split(',').map(Number);
  const evidence=process.env.POV_EVIDENCE_DIR;
  if(evidence){await mkdir(evidence,{recursive:true});await page.screenshot({path:join(evidence,'keyboard-start.png')});}

  // Focus the viewport while avoiding reliance on browser pointer-lock policy.
  await canvas.evaluate(element => element.focus());
  const initialRotation=await rotation();
  for(const [key,axis,sign] of [['w',2,-1],['s',2,1],['a',0,-1],['d',0,1]]){
    const before=await position();
    await page.keyboard.down(key);
    try{await expect.poll(async()=>((await position())[axis]-before[axis])*sign).toBeGreaterThan(.05);}
    finally{await page.keyboard.up(key);}
    assert.deepEqual(await rotation(),initialRotation,`${key} moves without turning`);
  }
  const lookPosition=await position();
  for(const [key,axis,sign] of [['ArrowLeft',1,1],['ArrowRight',1,-1],['ArrowUp',0,1],['ArrowDown',0,-1]]){
    const before=await rotation();
    await page.keyboard.down(key);
    try{await expect.poll(async()=>((await rotation())[axis]-before[axis])*sign).toBeGreaterThan(.05);}
    finally{await page.keyboard.up(key);}
    assert.deepEqual(await position(),lookPosition,`${key} looks without walking`);
  }
  // Walking after a turn must follow the rendered view.
  await page.keyboard.down('ArrowRight');
  try{await expect.poll(async()=>(await rotation())[1]).toBeLessThan(-.3);}
  finally{await page.keyboard.up('ArrowRight');}
  if(evidence)await page.screenshot({path:join(evidence,'keyboard-look-right.png')});
  const beforeWalk=await position(),heading=(await rotation())[1];
  await page.keyboard.down('w');
  try{await expect.poll(async()=>beforeWalk[2]-(await position())[2]).toBeGreaterThan(.05);}
  finally{await page.keyboard.up('w');}
  const afterWalk=await position();
  const dx=afterWalk[0]-beforeWalk[0],dz=afterWalk[2]-beforeWalk[2];
  assert.ok(dx>0,'W travels rightward after looking right');
  assert.ok(Math.abs(dx*Math.cos(heading)-dz*Math.sin(heading))<.005,'walking follows the camera heading');
  // Losing focus must stop held camera controls and leave form inputs alone.
  await page.keyboard.down('ArrowUp');
  await page.getByRole('button',{name:'Reset POV'}).focus();
  const paused=await rotation(),frames=Number(await canvas.getAttribute('data-render-frames'));
  await expect.poll(async()=>Number(await canvas.getAttribute('data-render-frames'))).toBeGreaterThan(frames+2);
  assert.deepEqual(await rotation(),paused,'blur stops held look keys');
  await page.keyboard.up('ArrowUp');
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await rotation(),paused,'keys outside the viewport do not steer the camera');
  const moved = await canvas.getAttribute('data-camera-position');
  const looked = await canvas.getAttribute('data-camera-rotation');

  await page.getByRole('button', { name: '2D Plan' }).click();
  await expect(page.getByLabel('Interactive 2D floor plan')).toBeVisible();
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect.poll(() => page.locator('canvas').getAttribute('data-camera-mode')).toBe('orbit');
  await page.getByRole('button', { name: 'POV', exact: true }).click();
  await expect.poll(() => page.locator('canvas').getAttribute('data-camera-mode')).toBe('pov');
  const returned = await page.locator('canvas').getAttribute('data-camera-position');
  assert.equal(returned, moved, 'a POV pose should survive switching through Plan');
  assert.equal(await page.locator('canvas').getAttribute('data-camera-rotation'),looked,'look direction survives switching through Plan');

  await page.getByRole('button', { name: 'Reset POV' }).click();
  await expect.poll(() => page.locator('canvas').getAttribute('data-camera-position')).not.toBe(moved);

  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect.poll(() => page.locator('canvas').getAttribute('data-camera-mode')).toBe('orbit');
  await expect(page.getByRole('button', { name: 'POV', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByLabel('Width', { exact: true })).toHaveValue(/^[0-9.]+$/);
  assert.deepEqual(errors, [], 'no uncaught browser exceptions');
  console.log('PASS POV WASD movement, arrow-key look, heading-relative walking, focus isolation, Plan switching, camera restoration and reset.');
} finally {
  await browser.close();
}
