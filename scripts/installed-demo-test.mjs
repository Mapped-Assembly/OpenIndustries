// Test the extracted distribution from a fresh venv and cwd outside both source repos.
import { chromium, expect } from '@playwright/test';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const archive=process.env.FORMA_DEMO_ARCHIVE;
if(!archive)throw Error('Set FORMA_DEMO_ARCHIVE to the built tar.gz');
const work=await mkdtemp(path.join(os.tmpdir(),'forma-installed-'));
const evidence=path.resolve('test-results/installed-demo');
await mkdir(evidence,{recursive:true});
const env={...process.env};delete env.PYTHONPATH;
let child,browser,info;
async function start(){
  child=spawn(path.join(work,'venv/bin/forma-demo'),['--bundle',path.join(work,'forma-demo'),'--data-dir',path.join(work,'data')],{cwd:work,env,stdio:['ignore','pipe','pipe']});
  let logs='';child.stderr.on('data',x=>logs+=x);
  const lines=createInterface({input:child.stdout});
  let timer;
  try {
    const [line]=await Promise.race([once(lines,'line'),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Startup timeout '+logs)),25000);child.once('error',reject);child.once('exit',code=>reject(Error('Startup exit '+code+' '+logs)));})]);
    info=JSON.parse(line);
  }finally{clearTimeout(timer);lines.close();}
}
async function stop(){if(child&&child.exitCode===null){const ended=once(child,'exit');child.kill('SIGTERM');await ended;}}
function pythonSnapshot(){return JSON.parse(execFileSync(path.join(work,'venv/bin/python'),['-c',`import json;from forma_client import Client;print(json.dumps(Client(${JSON.stringify(info.endpoint)}).snapshot('room-table')))`],{cwd:work,env,encoding:'utf8'}));}
try{
  execFileSync('tar',['xzf',path.resolve(archive),'-C',work]);
  execFileSync('python3',['-m','venv',path.join(work,'venv')]);
  execFileSync(path.join(work,'venv/bin/pip'),['install','--no-index','--find-links',path.join(work,'forma-demo/wheels'),'forma-rust-client==0.1.0'],{cwd:work,env});
  await start();
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(info.url);await page.getByRole('button',{name:'Connect',exact:true}).click();
  await page.getByRole('button',{name:'Lab workbench',exact:true}).click();
  await page.getByRole('button',{name:'Edit mode',exact:true}).click();
  await page.getByLabel('X position',{exact:true}).fill('3.25');
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await expect(page.getByTestId('rust-revision')).toHaveText('Revision 1');
  await page.getByRole('button',{name:'New work zone',exact:true}).click();
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await expect(page.getByTestId('rust-revision')).toHaveText('Revision 2');
  await page.getByLabel('Region width').fill('2.5');
  await page.getByLabel('Region depth').fill('1.75');
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await expect(page.getByTestId('rust-revision')).toHaveText('Revision 3');
  await page.getByRole('button',{name:'Save scene',exact:true}).click();
  await expect(page.locator('footer [role=status]')).toHaveText('Saved revision 3 to disk.');
  const before=pythonSnapshot();
  expect(before.instances[0].transform.translation_m[0]).toBe(3.25);
  expect(before.regions[0].size_xz_m).toEqual([2.5,1.75]);
  await stop();await start();
  await page.goto(info.url);await page.getByRole('button',{name:'Connect',exact:true}).click();
  await expect(page.getByTestId('rust-revision')).toHaveText('Revision 3');
  expect(pythonSnapshot()).toEqual(before);
  await page.getByRole('button',{name:'2D Plan',exact:true}).click();
  await page.getByRole('button',{name:'Zone · Work zone',exact:true}).click();
  await expect(page.getByLabel('Region width')).toHaveValue('2.5');
  await page.screenshot({path:path.join(evidence,'reopened.png'),fullPage:true});
  expect(errors).toEqual([]);
  await writeFile(path.join(evidence,'result.json'),JSON.stringify({passed:true,versions:info.versions,revision:before.revision,full_scene_equal_after_restart:true,installed_without_source_checkouts:true},null,2));
  console.log('PASS: offline wheel install, UI move/create/resize/save, restart, full Python snapshot equality, actual UI capture');
}finally{await browser?.close();await stop();await rm(work,{recursive:true,force:true});}
