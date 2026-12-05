/** Exercise the delivered archive from a fresh directory and offline Python environment. */
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {existsSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
const archive=process.env.FORMA_AGENT_DEMO_ARCHIVE;
if(!archive)throw new Error('Set FORMA_AGENT_DEMO_ARCHIVE');
const work=await mkdtemp(path.join(tmpdir(),'forma-installed-agent-'));
const evidence=path.resolve('test-results/installed-agent-demo');await mkdir(evidence,{recursive:true});
const env={...process.env,PYTHONPATH:'',PIP_NO_INDEX:'1'};
let child,browser,page,ready;
/** Start the single public command; no checkout-specific service or interpreter paths. */
async function start(extra=[]){
 const general=existsSync(path.join(work,'forma-demo/run-forma.py'));
 if(process.env.FORMA_GENERAL_MOTION==='1')assert(general,'General bundle must expose the public Forma command');
 const args=general?[path.join(work,'forma-demo/run-forma.py'),'motion-example','--workspace',path.join(work,'project')]:[path.join(work,'forma-demo/run-agent-demo.py'),'--data-dir',path.join(work,'runs')];
 child=spawn(process.env.FORMA_PYTHON??'python3',[...args,'--no-browser',...extra],{cwd:work,env,stdio:['ignore','pipe','pipe']});
 let logs='',timer;child.stderr.on('data',s=>logs=(logs+s).slice(-12000));
 const lines=createInterface({input:child.stdout});
 try{
  ready=await Promise.race([new Promise(resolve=>lines.on('line',line=>{const value=JSON.parse(line);if(value.status==='ready')resolve(value);})),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Startup timed out '+logs)),180000);child.once('error',reject);child.once('exit',code=>reject(new Error('Early exit '+code+' '+logs)));})]);
 }finally{clearTimeout(timer);lines.close();}
}
/** Stop only the installed launcher; it must close all owned services itself. */
async function stop(){
 if(child?.exitCode===null){const done=once(child,'exit');child.kill('SIGTERM');const [code]=await done;assert.equal(code,0);}
}
try{
 execFileSync('tar',['xzf',path.resolve(archive),'-C',work]);
 await start();
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 page=await browser.newPage({viewport:{width:1700,height:1200}});
 const requests=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(r.url().includes('/api/runtime-observer/'))requests.push({method:r.method(),url:r.url()});});
 await page.goto(ready.url);
 // No Connect, binding paste, Observe or action buttons are needed.
 await expect(page.getByTestId('demo-phase')).toHaveText('Demo: completed',{timeout:180000});
 await expect(page.getByTestId('rust-revision')).toHaveText('Revision 6',{timeout:15000});
 await expect(page.getByRole('button',{name:'forearm',exact:true})).toBeVisible();
 await expect(page.getByTestId('runtime-freshness')).toHaveText('Live observation',{timeout:15000});
 await expect(page.getByTestId('runtime-receipt')).toContainText('completed',{timeout:15000});
 await expect(page.getByTestId('runtime-shoulder-simulated')).toHaveText('-30');
 await expect(page.getByTestId('runtime-elbow-simulated')).toHaveText('60');
 await expect(page.getByTestId('runtime-motion')).toContainText('CAD driven');
 const angle=-30*Math.PI/180,expected=[-.15+.25*Math.cos(angle),.15,-.25*Math.sin(angle)];
 await expect.poll(async()=>{const actual=JSON.parse(await page.getByTestId('runtime-motion').getAttribute('data-world-positions'));return Math.max(...actual.forearm.map((value,index)=>Math.abs(value-expected[index])));}).toBeLessThan(1e-8);
 const origin=new URL(ready.url).origin;
 assert.equal((await fetch(origin+'/api/runtime-observer/api/control/v2/machines/arm/claim',{method:'POST'})).status,405);
 await page.getByTestId('runtime-receipt').scrollIntoViewIfNeeded();
 await page.screenshot({path:path.join(evidence,'completed.png'),fullPage:true});
 const first=ready;
 const execution=JSON.parse(await readFile(path.join(first.run_dir,'execution.json'),'utf8'));
 assert.equal(execution.first.receipt.status,'completed');assert.equal(execution.second.receipt.status,'completed');
 assert.notEqual(execution.binding.runtime_epoch,execution.rebound.runtime_epoch);
 assert.deepEqual(execution.scene.instances.map(i=>i.asset_version),[0,1]);
 assert.equal(execution.first.authoredTransformsUnchanged,true);assert.equal(execution.second.authoredTransformsUnchanged,true);
 assert.equal(execution.scene.revision,6);assert(requests.length>0);assert(requests.every(r=>r.method==='GET'));assert.deepEqual(errors,[]);
 await stop();
 await assert.rejects(fetch(first.endpoint+'/health'));await assert.rejects(fetch(origin+'/api/demo'));
 await start(['--once']);assert.notEqual(ready.run_dir,first.run_dir);
 // A second invocation starts fresh, and does not erase or silently resume the first.
 await expect.poll(async()=>{try{return JSON.parse(await readFile(path.join(ready.run_dir,'execution.json'),'utf8')).second.receipt.status;}catch{return ''; }},{timeout:180000}).toBe('completed');
 if(child.exitCode===null)await once(child,'exit');assert.equal(child.exitCode,0);
 assert.equal(await readFile(path.join(first.run_dir,'execution.json'),'utf8'),JSON.stringify(execution,null,2)+'\n');
 await writeFile(path.join(evidence,'execution.json'),JSON.stringify(execution,null,2)+'\n');
 await writeFile(path.join(evidence,'result.json'),JSON.stringify({passed:true,versions:first.versions,automatic_observation:true,offline_install:true,fresh_second_run:true,shutdown_verified:true,dashboardRequests:requests},null,2)+'\n');
 console.log('PASS installed agent archive: offline bootstrap, automatic observation, two executions, edit/rebind, retained evidence, shutdown and fresh second run');
}catch(error){if(page)await page.screenshot({path:path.join(evidence,'failure.png'),fullPage:true}).catch(()=>{});throw error;}
finally{await browser?.close();await stop();await rm(work,{recursive:true,force:true});}
