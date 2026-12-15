import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {GifReader} from 'omggif';
import {withRenderPage} from './lib/render-browser-harness.mjs';

/** Browser rendering/storage contracts remain independent of the retired studio UI. */
const browser=await chromium.launch({headless:true});
try{
  await withRenderPage(browser,async page=>{
    const results=await page.evaluate(async()=>{
      const {ImportService}=await import('/src/lib/imports.ts');
      const {appendAssets,emptyWorkspace}=await import('/src/lib/workspace.ts');
      const {renderGif}=await import('/src/lib/gif.ts');
      const {saveLibrary,listLibrary}=await import('/src/lib/library.ts');
      const file=(title,x,y,z)=>new File([JSON.stringify({hardware_ir_version:'0.2',overview:{title},mechanical:{render_dimensions:{x_mm:x,y_mm:y,z_mm:z}}})],`${title}.json`);
      const assets=await new ImportService().files([file('Review workbench',1800,800,900),file('Outside fixture',400,400,400)],{upAxis:'Z',scale:1},()=>{});
      const workspace=appendAssets(emptyWorkspace(),assets);
      workspace.items[1].position=[2,0,0];
      const original=JSON.stringify(workspace),signal=new AbortController().signal;
      const options={scope:'section',assetIndex:0,motion:'turntable',size:320,duration:2,fps:10,region:{x:0,z:0,width:2,depth:2}};
      let invalid='';
      try{await renderGif(assets,workspace.room,{...options,region:{...options.region,width:20}},signal,()=>{},workspace);}
      catch(error){invalid=error.message;}
      const outputs=[];
      for(const variant of [{},{scope:'room'},{scope:'asset',motion:'sample'}]){
        const result=await renderGif(assets,workspace.room,{...options,...variant},signal,()=>{},workspace);
        outputs.push({metadata:result.metadata,bytes:Array.from(new Uint8Array(await result.blob.arrayBuffer()))});
      }
      const preview=new Blob([new Uint8Array(outputs[2].bytes)],{type:'image/gif'});
      const entry={id:assets[0].id,asset:assets[0],updatedAt:Date.now(),preview,previewMetadata:outputs[2].metadata};
      await saveLibrary(entry);await saveLibrary(entry);
      const stored=await listLibrary();
      const abort=new AbortController();let cancelled='';
      try{await renderGif(assets,workspace.room,{...options,scope:'room'},abort.signal,()=>abort.abort(),workspace);}
      catch(error){cancelled=error.name;}
      return {outputs,invalid,cancelled,count:stored.length,unchanged:JSON.stringify(workspace)===original,id:entry.id};
    });
    assert.match(results.invalid,/must fit inside/);
    assert.equal(results.cancelled,'AbortError');
    assert.equal(results.unchanged,true);
    assert.equal(results.count,1);
    for(const output of results.outputs){
      const gif=new GifReader(Buffer.from(output.bytes));
      assert.equal(gif.width,320);assert.equal(gif.height,320);assert.equal(gif.numFrames(),20);
      assert.equal(gif.loopCount(),0);assert.equal(gif.frameInfo(0).delay,10);
      const a=Buffer.alloc(320*320*4),b=Buffer.alloc(a.length);
      gif.decodeAndBlitFrameRGBA(0,a);gif.decodeAndBlitFrameRGBA(7,b);
      assert(!a.equals(b),'encoded frames show actual moving geometry');
    }
    assert.deepEqual(results.outputs[0].metadata.assets.map(a=>a.name),['Review workbench']);
    assert.equal(results.outputs[1].metadata.assets.length,2);
    assert.equal(results.outputs[2].metadata.motion,'sample');
    await page.reload();
    const restored=await page.evaluate(async id=>{
      const {listLibrary,deleteLibrary}=await import('/src/lib/library.ts');
      const entries=await listLibrary();
      const result={count:entries.length,motion:entries[0]?.previewMetadata?.motion,bytes:Array.from(new Uint8Array(await entries[0].preview.arrayBuffer()))};
      await deleteLibrary(id);
      return {...result,remaining:(await listLibrary()).length};
    },results.id);
    assert.equal(restored.count,1);assert.equal(restored.motion,'sample');
    assert.deepEqual(restored.bytes,results.outputs[2].bytes);assert.equal(restored.remaining,0);
  });
  console.log('PASS browser GIF section/room/asset rendering, decoded moving pixels, cancellation, scene immutability and deduplicated library persistence/reload/delete.');
}finally{await browser.close();}
