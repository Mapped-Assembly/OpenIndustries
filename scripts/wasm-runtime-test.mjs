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
 assert.deepEqual(errors,[]);assert.equal(requests.filter(url=>url.includes('/api/')||url.includes('/v1/')).length,0);
 console.log('Rust WASM execution, physical position gate, scene import, edit and undo passed; zero API requests.');
}finally{await browser?.close();server.kill();}
