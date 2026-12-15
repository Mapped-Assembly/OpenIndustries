import { oiEnv } from '../server/oi-environment.mjs';
import {chromium,expect} from '@playwright/test';
import {openTimeline} from './workbench-browser-helpers.ts';
const browser=await chromium.launch({headless:true});const page=await browser.newPage();
const base=oiEnv('BASE_URL')||'http://127.0.0.1:8787';const errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
  await page.goto(new URL('/?storage=rooms', base).href);
  await expect(page.getByRole('button',{name:'+ Import project',exact:true})).toBeEnabled();
  await page.locator('input[aria-label="Import files"]').setInputFiles({name:'position.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({hardware_ir_version:'0.2',overview:{title:'Position fixture'},mechanical:{render_dimensions:{x_mm:1000,y_mm:500,z_mm:700}}}))});
  const position=page.getByLabel('Position fixture X position',{exact:true});await position.fill('3');
  await page.getByRole('button',{name:'Undo',exact:true}).click();await expect(position).toHaveValue('0');
  await page.getByRole('button',{name:'Redo',exact:true}).click();await expect(position).toHaveValue('3');
  await expect(page.getByRole('button',{name:'GIF studio',exact:true})).toHaveCount(0);
  await position.fill('.5');
  const event=page.waitForEvent('download');await page.getByRole('button',{name:'Export OI project',exact:true}).click();const file=await event;const stream=await file.createReadStream();const chunks=[];for await(const chunk of stream)chunks.push(chunk);const manifest=JSON.parse(Buffer.concat(chunks));expect(manifest.instances[0].position[0]).toBe(.5);
  await page.getByRole('button',{name:'Duplicate',exact:true}).click();await expect(page.locator('.asset')).toHaveCount(2);await page.getByLabel('Position fixture copy X position',{exact:true}).fill('4');expect(Number(await position.inputValue())).toBe(.5);
  await page.locator('.asset').first().click();await openTimeline(page);
  const timeline=page.getByRole('region',{name:'Animation timeline'});await timeline.getByRole('button',{name:'Add / update keyframe'}).click();
  await timeline.getByLabel('Keyframe time',{exact:true}).fill('2');await timeline.getByLabel('Keyframe position X',{exact:true}).fill('1.5');await timeline.getByRole('button',{name:'Add / update keyframe'}).click();
  await timeline.getByLabel('Keyframe time',{exact:true}).fill('0');await timeline.getByRole('button',{name:'Play animation'}).click();await expect.poll(async()=>Number(await timeline.getByLabel('Keyframe time',{exact:true}).inputValue())).toBeGreaterThan(.1);await timeline.getByRole('button',{name:'Pause animation'}).click();const paused=await timeline.getByLabel('Keyframe time',{exact:true}).inputValue();await page.waitForTimeout(150);await expect(timeline.getByLabel('Keyframe time',{exact:true})).toHaveValue(paused);
  await timeline.getByRole('button',{name:'Reset to base layout'}).click();expect(Number(await position.inputValue())).toBe(.5);await timeline.getByRole('button',{name:'Delete keyframe at 2 seconds'}).click();await expect(timeline.getByRole('button',{name:'Delete keyframe at 2 seconds'})).toHaveCount(0);
  expect(errors).toEqual([]);console.log('PASS exported placement, undo/redo, independent duplicates, authored playback/pause/reset, and key deletion without the studio.');
}finally{await browser.close();}
