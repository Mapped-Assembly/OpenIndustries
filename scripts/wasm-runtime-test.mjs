/** Browser acceptance: real Rust/MuJoCo WASM, no control server or fabricated frames. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const fixtures=path.join(path.dirname(fileURLToPath(import.meta.resolve('@forma/runtime'))),'test-fixtures');
import {chromium,expect} from '@playwright/test';
const fixture=path.resolve(process.env.FORMA_WASM_FIXTURE??path.join(fixtures,'runtime-slide'));
const output=path.resolve('test-results/wasm-runtime');await mkdir(output,{recursive:true});
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','5174'],{stdio:'ignore'});
let browser;
try{
 for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:5174')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 const args=process.env.CHROME_ARGS?JSON.parse(await readFile(process.env.CHROME_ARGS,'utf8')):['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'];
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args});
 const page=await browser.newPage({viewport:{width:1100,height:760}}),requests=[],errors=[];
 page.on('request',r=>requests.push(r.url()));page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:5174/?runtime=wasm');
 await page.getByLabel('Package folder').setInputFiles(fixture);
 await expect(page.getByRole('button',{name:'Run',exact:true})).toBeEnabled({timeout:30000});
 await page.getByRole('button',{name:'Run',exact:true}).click();
 await expect(page.getByRole('status')).toContainText('completed',{timeout:30000});
 const receipts=JSON.parse(await page.locator('aside pre').textContent());assert.equal(receipts.length,1);assert(Math.abs(receipts[0].positions.slide-40)<=.1);
 await page.screenshot({path:path.join(output,'runtime.png')});
 await page.goto('http://127.0.0.1:5174/?runtime=rust');
 await page.getByLabel('Load OI scene file').setInputFiles(path.join(fixtures,'room-table.oi.json'));
 await expect(page.getByTestId('rust-revision')).toHaveText('Revision 0');
 await page.getByRole('button',{name:'Edit mode',exact:true}).click();
 await page.getByRole('button',{name:'New work zone',exact:true}).click();
 await page.getByRole('button',{name:'Apply',exact:true}).click();
 await expect(page.getByTestId('rust-revision')).toHaveText('Revision 1');
 await page.getByRole('button',{name:'Undo',exact:true}).click();
 await expect(page.getByTestId('rust-revision')).toHaveText('Revision 2');
 await page.screenshot({path:path.join(output,'editor.png')});
 // Native snapshots retain optional colors through the bundled Rust WASM core.
 const original=JSON.parse(await readFile(path.join(fixtures,'room-table.oi.json'),'utf8'));
 const colors=[[0.8,0.005,0.005],[0.005,0.6,0.005],[0.005,0.005,0.8],null];
 const names=['Red','Green','Blue','Default white'];
 const sourceAssets=colors.map((color,i)=>{const asset=structuredClone(original.assets[0]);asset.id='color-'+i;asset.name=names[i];return asset;});
 const instances=sourceAssets.map((asset,i)=>({id:'item-'+i,name:names[i],asset_id:asset.id,cloud_version_id:null,parent_id:null,visible:true,transform:{translation_m:[(i%2)*2.5,0,Math.floor(i/2)*2],rotation_xyz_deg:[0,0,0]}}));
 const document={schema_version:'0.1.0',id:'color-proof',revision:0,coordinates:{units:'m',up_axis:'Y',handedness:'right'},room_width_depth_height_m:[7,6,3],regions:[],instances,
  assets:sourceAssets.map((a,i)=>({id:a.id,source_digest:a.source.digest,project_revision:a.projectRevision??null,dimensions_xyz_m:a.dimensions,...(colors[i]?{color_rgb:colors[i]}:{})})),
  source_oi:{...original,assets:sourceAssets,bundledAssets:sourceAssets.map(ref=>{const a=structuredClone(original.bundledAssets[0]);a.id=ref.id;a.name=ref.name;for(const part of a.parts)delete part.color;return a;}),bundledVersions:[],instances:[],animation:{duration:3,loop:false,tracks:[]}}};
 await page.getByLabel('Rust scene ID').fill('color-proof');
 await page.getByLabel('Load OI scene file').setInputFiles({name:'colors.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(document))});
 await expect(page.getByTestId('rust-revision')).toHaveText('Revision 0');
 await expect(page.locator('.rust-item-card img')).toHaveCount(4);
 const counts=await page.locator('.rust-item-card img').evaluateAll(async images=>Promise.all(images.map(async(image,index)=>{
  await image.decode();const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
  const context=canvas.getContext('2d');context.drawImage(image,0,0);const pixels=context.getImageData(0,0,canvas.width,canvas.height).data;let matches=0;
  for(let p=0;p<pixels.length;p+=4){const rgb=[pixels[p],pixels[p+1],pixels[p+2]];
   if(index===3?Math.min(...rgb)>180&&Math.max(...rgb)-Math.min(...rgb)<45:rgb[index]>100&&rgb[index]>rgb[(index+1)%3]*1.5&&rgb[index]>rgb[(index+2)%3]*1.5)matches++;
  }return matches;
 })));
 assert(counts.every(n=>n>100),'Expected visible red, green, blue, and default-white rendered pixels: '+counts);
 await page.getByRole('button',{name:'3D',exact:true}).click();
 await page.setViewportSize({width:1200,height:1100});
 await page.waitForTimeout(500);
 await page.screenshot({path:path.join(output,'colors.png')});
 const beforeColorRefresh=await page.locator('.rust-item-card img').first().getAttribute('src');
 document.assets[0].color_rgb=[0.005,0.6,0.005];
 await page.getByLabel('Load OI scene file').setInputFiles({name:'recolored.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(document))});
 await expect.poll(()=>page.locator('.rust-item-card img').first().getAttribute('src')).not.toBe(beforeColorRefresh);
 console.log('Rendered pixel counts for red, green, blue and omitted/default white:',counts);
 assert.deepEqual(errors,[]);assert.equal(requests.filter(url=>url.includes('/api/')||url.includes('/v1/')).length,0);
 console.log('Rust WASM execution, physical position gate, scene import, edit and undo passed; zero API requests.');
}finally{await browser?.close();server.kill();}
