/** Real installed OpenForma -> Rust -> OI browser acceptance. No mocked authoring results. */
import {chromium,expect} from '@playwright/test';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {mkdtemp,readFile,mkdir,rm,rename} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const binary=process.env.FORMA_SERVICE_BIN,python=process.env.FORMA_OPENFORMA_PYTHON;
if(!binary||!python)throw new Error('Set FORMA_SERVICE_BIN and FORMA_OPENFORMA_PYTHON to installed service/adapter entrypoints.');
const root=await mkdtemp(path.join(os.tmpdir(),'oi-authoring-'));
const port=Number(process.env.OI_TEST_PORT??5184),origin=`http://127.0.0.1:${port}`;
const service=spawn(binary,['serve','--port','0','--allow-origin',origin,'--data-dir',path.join(root,'data'),'--asset-workspace',path.join(root,'workspace'),'--openforma-python',python],{stdio:['ignore','pipe','pipe']});
const ui=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:['ignore','pipe','pipe']});
let logs='',browser;for(const child of [service,ui]){child.stderr.on('data',s=>logs+=s);child.on('error',e=>logs+=e.message);}
const evidence=process.env.OI_EVIDENCE_DIR??'test-results/rust-authoring';await mkdir(evidence,{recursive:true});
try{
  const lines=createInterface({input:service.stdout});let timer;
  const [line]=await Promise.race([once(lines,'line'),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Service readiness timeout '+logs)),15000);})]);clearTimeout(timer);lines.close();
  const endpoint=JSON.parse(line).endpoint;
  const identity=(await(await fetch(endpoint+'/health')).json()).identity;
  for(let n=0;n<100;n++){try{if((await fetch(origin)).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  const api=async(route,body)=>{const response=await fetch(endpoint+route,{method:body===undefined?'GET':'POST',headers:{'X-Forma-Workspace':identity.workspace_id,'X-Forma-Session':identity.session_id,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});const data=await response.json();if(!response.ok)throw new Error(JSON.stringify(data));return data;};
  const snapshot=async()=>(await api('/v1/scenes/authoring')).scene;
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:1500,height:1100}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/?runtime=rust&endpoint='+encodeURIComponent(endpoint)+'&scene=authoring');
  await page.getByRole('button',{name:'New empty scene',exact:true}).click();
  await expect(page.getByTestId('rust-revision')).toHaveText('Revision 0');
  await page.getByRole('button',{name:'Edit mode',exact:true}).click();
  await page.getByRole('button',{name:'Generate asset',exact:true}).click();
  await expect(page.getByTestId('asset-job-state')).toContainText(/queued|running/);
  await expect(page.getByTestId('asset-job-state')).toContainText('Authoring: succeeded',{timeout:90000});
  expect((await snapshot()).instances).toHaveLength(0);
  await page.getByRole('button',{name:'Apply authored version',exact:true}).click();
  await expect(page.getByTestId('rust-revision')).toHaveText('Revision 1',{timeout:20000});
  await expect(page.getByTestId('selected-asset-version')).toContainText('v0');
  const generated=(await snapshot()).instances[0];
  await page.screenshot({path:path.join(evidence,'01-generated.png'),fullPage:true});
  await page.route(endpoint+'/v1/scenes/authoring/publications',async route=>{await route.fetch();await route.abort('failed');},{times:1});
  await page.getByRole('button',{name:'Add another instance',exact:true}).click();
  await expect(page.getByRole('button',{name:'Retry exact request',exact:true})).toBeEnabled();
  await page.getByRole('button',{name:'Retry exact request',exact:true}).click();
  await expect(page.getByTestId('rust-revision')).toHaveText('Revision 2');
  await page.getByRole('button',{name:'Generated table · v0',exact:true}).click();
  await page.screenshot({path:path.join(evidence,'02-two-v0.png'),fullPage:true});
  await page.getByRole('button',{name:'Edit selected asset',exact:true}).click();
  const editor=page.getByLabel('Asset design declaration');
  await expect(page.getByRole('button',{name:'Submit asset edit',exact:true})).toBeEnabled();
  const spec=JSON.parse(await editor.inputValue());spec.operations[0].size.x_mm=1600;await editor.fill(JSON.stringify(spec,null,2));
  const canvas=page.locator('.rust-stage canvas');const bounds=await canvas.boundingBox();
  await page.mouse.move(bounds.x+bounds.width*.5,bounds.y+bounds.height*.5);await page.mouse.down();await page.mouse.move(bounds.x+bounds.width*.55,bounds.y+bounds.height*.52,{steps:6});await page.mouse.up();
  let previousCamera='',stableSamples=0;await expect.poll(async()=>{const position=await canvas.getAttribute('data-camera-position');stableSamples=position===previousCamera?stableSamples+1:0;previousCamera=position;return stableSamples;},{timeout:25000,intervals:[300]}).toBeGreaterThan(3);
  const camera=async()=>{const link=page.getByRole('link',{name:'Download Lite metadata'});const old=await link.count()?await link.getAttribute('href'):null;await page.getByRole('button',{name:'Capture Lite PNG'}).click();await expect(link).toHaveAttribute('href',/blob:/);if(old)await expect(link).not.toHaveAttribute('href',old);return await link.evaluate(async el=>(await(await fetch(el.href)).json()).camera);};
  const cameraBefore=await camera();
  const before=await snapshot();
  await page.getByRole('button',{name:'Submit asset edit',exact:true}).click();
  await expect(page.getByTestId('asset-job-state')).toContainText('Authoring: succeeded',{timeout:90000});
  expect(await snapshot()).toEqual(before);
  // Introduce an actual competing command immediately before publication reaches Rust.
  await page.route(endpoint+'/v1/scenes/authoring/publications',async route=>{
    const scene=await snapshot();const other=scene.instances.find(i=>i.id!==generated.id);
    await api('/v1/scenes/authoring/commands',{schema_version:'0.1.0',command_id:'competing-placement',scene_id:scene.id,expected_scene_revision:scene.revision,action:{operation:'set_instance_transform',instance_id:other.id,transform:{...other.transform,translation_m:[2.2,0,0]}}});
    await route.continue();
  },{times:1});
  await page.getByRole('button',{name:'Apply authored version',exact:true}).click();
  await expect(page.getByRole('button',{name:'Reapply to current revision',exact:true})).toBeEnabled();
  expect((await snapshot()).instances.every(i=>i.asset_version===0)).toBe(true);
  // Remove actual geometry after the commit, before the browser reads it. Rust must reject it.
  let missingPath;
  await page.route('**/versions/1/preview',async route=>{
    const current=await snapshot();const ref=current.assets.find(a=>a.filesystem_version===1);
    missingPath=path.join(root,'workspace',path.dirname(ref.manifest_path),'model.stl');
    await rename(missingPath,missingPath+'.held');await route.continue();
  },{times:1});
  await page.getByRole('button',{name:'Reapply to current revision',exact:true}).click();
  await expect(page.getByRole('button',{name:'Retry geometry loading',exact:true})).toBeVisible({timeout:20000});
  await expect(page.getByTestId('rust-revision')).toHaveText('Revision 3');
  await expect(page.getByTestId('rust-service-revision')).toHaveText('Service revision 4');
  expect((await snapshot()).instances.find(i=>i.id===generated.id).asset_version).toBe(1);
  await page.screenshot({path:path.join(evidence,'03-load-failure.png'),fullPage:true});
  // Hold both polling and manual geometry requests until the retry click completes.
  // Restoring first lets a background poll remove the button before Playwright clicks.
  let releaseGeometry;
  const geometryRestored=new Promise(resolve=>{releaseGeometry=resolve;});
  const holdGeometry=async route=>{await geometryRestored;await route.continue();};
  await page.route('**/versions/1/preview',holdGeometry);
  try {
    await page.getByRole('button',{name:'Retry geometry loading',exact:true}).click();
    await rename(missingPath+'.held',missingPath);
  } finally {releaseGeometry();}

  await expect(page.getByTestId('rust-revision')).toHaveText('Revision 4',{timeout:20000});
  await expect(page.getByTestId('selected-asset-version')).toContainText('v1');
  const after=await snapshot();
  expect(after.instances.find(i=>i.id===generated.id).transform).toEqual(generated.transform);
  expect(after.instances.find(i=>i.id!==generated.id).asset_version).toBe(0);
  expect(after.assets.filter(a=>a.id===generated.asset_id)).toHaveLength(2);
  const cameraAfter=await camera();cameraAfter.position.forEach((v,i)=>expect(v).toBeCloseTo(cameraBefore.position[i],2));cameraAfter.quaternion.forEach((v,i)=>expect(v).toBeCloseTo(cameraBefore.quaternion[i],3));
  await page.screenshot({path:path.join(evidence,'04-selected-v1.png'),fullPage:true});
  // Cancel a real queued/running request. It never reaches the scene.
  await page.getByRole('button',{name:'New asset',exact:true}).click();
  await page.getByRole('button',{name:'Generate asset',exact:true}).click();
  await page.getByRole('button',{name:'Cancel authoring',exact:true}).click();
  await expect(page.getByTestId('asset-job-state')).toContainText('Authoring: cancelled');
  expect(await snapshot()).toEqual(after);
  // Unsupported declaration reaches the actual adapter and returns a terminal error.
  await editor.fill('{"schema_id":"unsupported","operations":[]}');
  await page.getByRole('button',{name:'Generate asset',exact:true}).click();
  await expect(page.getByTestId('asset-job-state')).toContainText('Authoring: failed',{timeout:90000});
  expect(await snapshot()).toEqual(after);
  // A real declared runtime dependency blocks publication and is rendered as remediation.
  await api('/v1/scenes/authoring/commands',{schema_version:'0.1.0',command_id:'bind-runtime',scene_id:'authoring',expected_scene_revision:after.revision,action:{operation:'set_dependency',dependency:{id:'live-collision',entity_id:generated.id,instance_id:generated.id,kind:'collision',reference_id:null}}});
  await expect(page.getByTestId('rust-revision')).toHaveText('Revision 5');
  await page.getByRole('button',{name:'Edit selected asset',exact:true}).click();
  await expect(page.getByRole('button',{name:'Submit asset edit',exact:true})).toBeEnabled();
  await page.getByLabel('First box width (mm)').fill('1700');
  await page.getByRole('button',{name:'Submit asset edit',exact:true}).click();
  await expect(page.getByTestId('asset-job-state')).toContainText('Authoring: succeeded',{timeout:90000});
  await page.getByRole('button',{name:'Apply authored version',exact:true}).click();
  await expect(page.getByLabel('Unresolved dependencies')).toContainText('RUNTIME_ADAPTER_REQUIRED');
  await expect(page.getByTestId('asset-job-state')).toContainText('Scene application: blocked');
  expect((await snapshot()).instances.find(i=>i.id===generated.id).asset_version).toBe(1);
  expect(errors).toEqual([]);
  console.log(JSON.stringify({result:'PASS',scene_revision:after.revision,instances:after.instances.map(i=>({id:i.id,version:i.asset_version,placement:i.transform})),checks:['real CAD generate/edit','explicit publication','queued/running status','selected scope','revision conflict/reapply','missing actual artifact retains old display','geometry retry','cancellation','authoring failure','camera preserved','runtime dependency remediation','lost copy response retries without duplication'],evidence},null,2));
}catch(e){console.error(logs);throw e;}finally{await browser?.close();for(const child of [ui,service]){child.kill('SIGTERM');await Promise.race([once(child,'exit'),new Promise(r=>setTimeout(r,4000))]);if(child.exitCode===null)child.kill('SIGKILL');}await rm(root,{recursive:true,force:true});}
