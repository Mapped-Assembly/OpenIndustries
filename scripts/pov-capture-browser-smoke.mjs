import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import {withRenderPage} from './lib/render-browser-harness.mjs';

/** Browser contract: synthetic POV PNG/GIF, mounted transform, and paired evidence. */
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1400,height:900},acceptDownloads:true});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));

try{
  await page.goto('http://127.0.0.1:8787/?storage=rooms');
  await page.locator('canvas').waitFor();
  // Canvas mounting precedes async draft/auth restoration; importing while busy
  // causes load() to return without processing any file.
  await expect(page.getByRole('button',{name:'+ Import project',exact:true})).toBeEnabled({timeout:20000});
  const fixture={name:'pov-fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
    hardware_ir_version:'0.2',overview:{title:'POV camera fixture'},
    mechanical:{render_dimensions:{x_mm:750,y_mm:620,z_mm:540}},
  }))};
  await page.getByLabel('Import files').setInputFiles([fixture]);
  await expect(page.locator('.asset')).toHaveCount(1,{timeout:20000});
  await expect(page.locator('footer [role=status]')).toContainText('Imported 1 asset(s)',{timeout:20000});
  await page.getByRole('button',{name:'POV',exact:true}).click();
  await expect.poll(()=>page.locator('canvas').getAttribute('data-camera-mode')).toBe('pov');
  await expect(page.getByRole('button',{name:'GIF studio',exact:true})).toHaveCount(0);
  await expect(page.locator('.capture-panel')).toHaveCount(0);
  const captures=await withRenderPage(browser,renderPage=>renderPage.evaluate(async source=>{
    const {ImportService}=await import('/src/lib/imports.ts');
    const {appendAssets,emptyWorkspace}=await import('/src/lib/workspace.ts');
    const {worldPresetFromSession,attachedPreset,storePovPresets,loadPovPresets}=await import('/src/lib/pov-capture.ts');
    const {renderPovScreenshot}=await import('/src/lib/pov-screenshot.ts');
    const {renderGif}=await import('/src/lib/gif.ts');
    const assets=await new ImportService().files([new File([JSON.stringify(source)],'pov.json')],{upAxis:'Z',scale:1},()=>{});
    const workspace=appendAssets(emptyWorkspace(),assets);
    const preset=worldPresetFromSession({pov:{position:[0,1.65,2],yaw:0,pitch:-.2}},'Inspection POV','fixture',null);
    storePovPresets(localStorage,'fixture',[preset]);
    const restored=loadPovPresets(localStorage,'fixture','fixture')[0];
    const signal=new AbortController().signal;
    const png=await renderPovScreenshot(workspace,restored,0,320,signal);
    const gif=await renderGif(assets,workspace.room,{scope:'room',assetIndex:0,motion:'pov',pov:restored,size:320,duration:2,fps:10},signal,()=>{},workspace);
    const mounted=attachedPreset(workspace,workspace.items[0].id,'Mounted fixture','fixture',null);
    const attached=await renderPovScreenshot(workspace,mounted,0,320,signal);
    return {png:Array.from(new Uint8Array(await png.blob.arrayBuffer())),pngMetadata:png.metadata,
      gif:Array.from(new Uint8Array(await gif.blob.arrayBuffer())),gifMetadata:gif.metadata,attached:attached.metadata,restored};
  },JSON.parse(fixture.buffer.toString())));
  assert.equal(Buffer.from(captures.png).subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  const {pngMetadata,gifMetadata,attached}=captures;
  assert.equal(captures.restored.name,'Inspection POV');
  assert.equal(pngMetadata.sourceClassification,'synthetic_scene_render');
  assert.equal(pngMetadata.mediaType,'image/png');
  assert.equal(pngMetadata.frames.length,1);
  assert.match(pngMetadata.sceneSha256,/^[a-f0-9]{64}$/);
  assert.equal(pngMetadata.preset.binding.kind,'worldPose');
  assert.equal(pngMetadata.assets.length,1);
  assert.match(pngMetadata.mediaSha256,/^[a-f0-9]{64}$/);
  assert.equal(Buffer.from(captures.gif).subarray(0,6).toString(),'GIF89a');
  assert.equal(gifMetadata.pov.sourceClassification,'synthetic_scene_render');
  assert.equal(gifMetadata.pov.frames.length,20);
  assert.equal(gifMetadata.pov.sceneSha256,pngMetadata.sceneSha256);
  assert.match(gifMetadata.pov.mediaSha256,/^[a-f0-9]{64}$/);

  assert.equal(attached.preset.binding.kind,'attachedPose');
  assert.equal(attached.frames[0].parentInstanceId,attached.assets[0].instanceId);
  assert.deepEqual(errors,[]);
  console.log('PASS studio-free editor and independent POV PNG/GIF render libraries, preset storage, source metadata and instance attachment.');
}finally{await browser.close();}
