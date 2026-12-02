import assert from 'node:assert/strict';
import {spawn, execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import os from 'node:os';
import {chromium} from 'playwright';

const python=process.env.PYTHON ?? 'python';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
await mkdir('results',{recursive:true});
let host, browser, page, hostErrors='';
const checks=[];
const check=(label,condition)=>{assert.ok(condition,label);checks.push(label);};
async function start(port=0) {
  host=spawn(python,['serve.py','--port',String(port)],{stdio:['ignore','pipe','pipe'],env:{...process.env,PYTHONPATH:''}});
  host.stderr.on('data',chunk=>{hostErrors+=chunk;});
  const endpoint=await new Promise((resolve,reject)=>{
    let output=''; const timer=setTimeout(()=>reject(new Error('Host startup timeout: '+hostErrors)),20000);
    host.once('error',error=>{clearTimeout(timer);reject(error);});
    host.once('exit',()=>{clearTimeout(timer);reject(new Error('Host exited: '+hostErrors));});
    host.stdout.on('data',chunk=>{output+=chunk;if(output.includes('\n')){clearTimeout(timer);resolve(JSON.parse(output.split('\n')[0]).endpoint);}});
  });
  for(let i=0;i<100;i++){try{if((await fetch(endpoint+'/cases.json')).ok)return endpoint;}catch{}await delay(50);}
  throw new Error('Host not ready: '+hostErrors);
}
async function stop() {
  if(host && host.exitCode===null && host.signalCode===null){const ended=once(host,'exit');host.kill('SIGTERM');await ended;}
}
function stats(values) {
  const sorted=values.toSorted((a,b)=>a-b);
  return {count:sorted.length,p50:sorted[Math.floor(sorted.length*.5)],p95:sorted[Math.floor(sorted.length*.95)],max:sorted.at(-1)};
}
try {
  const endpoint=await start();
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,
    args:['--no-sandbox','--enable-unsafe-swiftshader']});
  page=await browser.newPage({viewport:{width:1280,height:800}});
  const pageErrors=[],external=[];
  page.on('pageerror',error=>{pageErrors.push(String(error));console.error('Browser:',String(error));});
  page.on('request',request=>{if(new URL(request.url()).origin!==endpoint)external.push(request.url());});
  await page.goto(endpoint);
  await page.waitForFunction(()=>window.benchmark?.view?.fresh);
  const index=await (await fetch(endpoint+'/cases.json')).json();
  for(const {id} of index) {
    await page.evaluate(id=>window.benchmark.load(id),id);
    await page.waitForFunction(()=>window.benchmark.view?.fresh && window.benchmark.evidence.samples.at(-1)?.case===window.benchmark.doc.id);
    const before=await page.evaluate(()=>window.benchmark.capture());
    const count=await page.evaluate(()=>window.benchmark.evidence.receipts.length);
    await page.evaluate(()=>{window.taskPromise=window.benchmark.run();});
    await page.waitForFunction(count=>window.benchmark.evidence.receipts.length>count,count,{timeout:20000});
    const during=await page.evaluate(()=>window.benchmark.capture());
    check(id+': live pixels change while runtime executes',before.some((v,i)=>v!==during[i]));
    await page.evaluate(()=>window.taskPromise);
    await page.waitForFunction(()=>window.benchmark.view.telemetry.state==='DISARMED');
    const result=await page.evaluate(()=>({doc:window.benchmark.doc,view:window.benchmark.view,
      receipts:window.benchmark.evidence.receipts.filter(r=>r.case===window.benchmark.doc.id),
      samples:window.benchmark.evidence.samples.filter(s=>s.case===window.benchmark.doc.id)}));
    check(id+': all steps have completed physics receipts',result.receipts.length===result.doc.task.steps.length
      &&result.receipts.every(r=>r.status==='completed'&&r.provenance==='contact-physics'&&r.feedback_source==='simulated'
        &&r.configuration_sha256===result.doc.configuration_sha256));
    for(const [axis,target] of Object.entries(result.doc.task.steps.at(-1).parameters)) {
      check(id+': observed final '+axis,Math.abs(result.view.telemetry.axes[axis].simulated-target)<.3);
      check(id+': intermediate feedback '+axis,new Set(result.samples.map(s=>s.axes[axis].simulated.toFixed(3))).size>5);
      check(id+': simulated never relabeled measured '+axis,result.samples.every(s=>s.axes[axis].measured===null));
    }
    check(id+': exact native body translation displayed',result.samples.every(s=>s.poses.every(p=>{
      const binding=result.doc.mappings.find(b=>b.entityId===p.id),n=s.nativeBodies.find(b=>b.index===binding.bodyIndex).position_mm;
      return p.position.every((v,i)=>Math.abs(v-[n[0]/1000,n[2]/1000,-n[1]/1000][i])<1e-10);
    })));
    if(id==='radial-position') {
      // Independent analytic oracle for this nested mechanism; never part of the consumer runtime.
      check('Nested feed follows observed rotor, not independent world axes',result.samples.every(s=>{
        const tool=s.poses.find(p=>p.id==='tool'),angle=s.axes.index.simulated*Math.PI/180;
        const radius=.12+s.axes.extend.simulated/1000;
        return Math.abs(tool.position[0]-radius*Math.cos(angle))<.002
          &&Math.abs(tool.position[2]+radius*Math.sin(angle))<.002
          &&Math.abs(tool.rotation[1]-s.axes.index.simulated)<1;
      }));
    }
    await page.screenshot({path:`results/${id}.png`});
    const negatives=await page.evaluate(async()=>{
      const b=window.benchmark, results=[];
      const rejects=async(label,fn)=>{try{await fn();results.push({label,rejected:false});}catch(error){results.push({label,rejected:true,reason:String(error)});}};
      await b.client.claim('negative-checks');
      await rejects('action while disarmed',()=>b.client.command({op:'action',...b.doc.task.steps[0]}));
      await b.client.command({op:'arm'});
      await rejects('unregistered action',()=>b.client.command({op:'action',action_id:'not-registered'}));
      await rejects('out-of-range parameters',()=>b.client.command({op:'action',action_id:b.doc.task.steps[0].action_id,
        parameters:Object.fromEntries(Object.keys(b.doc.task.steps[0].parameters).map(k=>[k,1e9]))}));
      await rejects('missing scene entity',()=>{const doc=structuredClone(b.doc);doc.mappings[0].entityId='missing';
        b.validateMappings(doc,b.capabilities,b.view.telemetry);});
      await rejects('missing native body',()=>{const doc=structuredClone(b.doc);doc.mappings[0].bodyIndex=999;
        b.validateMappings(doc,b.capabilities,b.view.telemetry);});
      await rejects('wrong configuration identity',()=>{const doc=structuredClone(b.doc);doc.configuration_sha256='wrong';
        b.validateMappings(doc,b.capabilities,b.view.telemetry);});
      await rejects('duplicate mappings',()=>{const doc=structuredClone(b.doc);doc.mappings.push(doc.mappings[0]);
        b.validateMappings(doc,b.capabilities,b.view.telemetry);});
      return results;
    });
    for(const item of negatives) check(id+': rejects '+item.label,item.rejected);
    await page.waitForFunction(()=>window.benchmark.view.telemetry.state==='LINK_LOST',null,{timeout:10000});
    check(id+': read-only observer does not keep authority alive',true);
    await page.evaluate(()=>window.benchmark.client.release());
  }
  // Interrupt an active task, restart the installed host, retain the page, and
  // require read-only recovery to a new epoch without resuming execution.
  await page.waitForFunction(()=>window.benchmark.view.telemetry.state==='DISARMED');
  const epoch=await page.evaluate(()=>window.benchmark.view.epoch);
  await page.evaluate(()=>{window.taskPromise=window.benchmark.run().then(()=>({unexpectedSuccess:true}),e=>({error:String(e)}));});
  await page.waitForFunction(()=>window.benchmark.view.telemetry.state==='ARMED');
  await stop();
  await page.waitForFunction(()=>!window.benchmark.view.fresh);
  const interrupted=await page.evaluate(()=>window.taskPromise);
  check('Active task reports interruption/unknown outcome',!!interrupted.error);
  const attempts=await page.evaluate(()=>window.benchmark.evidence.commandAttempts.length);
  await start(Number(new URL(endpoint).port));
  await page.waitForFunction(old=>window.benchmark.view.fresh&&window.benchmark.view.epoch!==old,epoch,{timeout:20000});
  await delay(700);
  check('Restart stays disarmed',await page.evaluate(()=>window.benchmark.view.telemetry.state==='DISARMED'));
  check('Restart never replays an action or re-arms',attempts===await page.evaluate(()=>window.benchmark.evidence.commandAttempts.length));
  check('No browser exceptions',pageErrors.length===0);
  check('No cloud/network dependencies at runtime',external.length===0);
  const evidence=await page.evaluate(()=>window.benchmark.evidence);
  check('Only expected interruption recorded',evidence.errors.length===1 && /Observation lost|fetch|request|Failed/i.test(evidence.errors[0]));
  const pythonInfo=JSON.parse(execFileSync(python,['-c',
    'import json,platform,importlib.metadata,forma_core; print(json.dumps(dict(python=platform.python_version(),openforma=importlib.metadata.version("openforma"),module=forma_core.__file__,mujoco=importlib.metadata.version("mujoco"))))'],{encoding:'utf8',env:{...process.env,PYTHONPATH:''}}));
  const wheel=process.env.OPENFORMA_WHEEL;
  let registryArtifact=null;
  if (process.env.OPENFORMA_INSTALL_REPORT) {
    const installation=JSON.parse(await readFile(process.env.OPENFORMA_INSTALL_REPORT,'utf8'));
    const artifact=installation.install.find(item=>item.metadata.name==='openforma');
    const wheelHash=wheel?createHash('sha256').update(await readFile(wheel)).digest('hex'):null;
    check('Installed PyPI artifact matches recorded wheel',artifact?.metadata.version===pythonInfo.openforma
      &&new URL(artifact.download_info.url).hostname==='files.pythonhosted.org'
      &&wheelHash!==null&&artifact.download_info.archive_info.hashes.sha256===wheelHash);
    registryArtifact={url:artifact.download_info.url,sha256:wheelHash,version:artifact.metadata.version};
  }
  const report={passed:true,checks,environment:{...pythonInfo,node:process.version,browser:browser.version(),
    platform:os.platform(),arch:os.arch(),cpu:os.cpus()[0]?.model,logicalCPUs:os.cpus().length,
    viewport:[1280,800],softwareRendering:true,consumerDirectory:process.cwd(),
    openIndustries:JSON.parse(await readFile('node_modules/open-industries/package.json','utf8')).version,
    openformaSource:process.env.OPENFORMA_SOURCE_SHA??null,
    registryArtifact,
    wheelSHA256:wheel?createHash('sha256').update(await readFile(wheel)).digest('hex'):'unrecorded'},
    timings:Object.fromEntries(index.map(({id})=>{const samples=evidence.samples.filter(s=>s.case===id);
      return [id,{renderSubmitMs:stats(samples.map(s=>s.renderSubmitMs)),receivedToRenderMs:stats(samples.map(s=>s.receivedToRenderMs)),
        updateIntervalMs:stats(samples.slice(1).filter((s,i)=>s.epoch===samples[i].epoch).map((s)=>s.at-samples[samples.indexOf(s)-1].at))}];})),
    scope:'Native simulated joint/body feedback; no hardware, manipulation, manufacturing throughput or GPU completion claim.',
    releaseGap:registryArtifact?null:'Registry provenance unverified for this run; inspect the artifact source.'};
  await writeFile('results/evidence.json',JSON.stringify(evidence,null,2)+'\n');
  await writeFile('results/report.json',JSON.stringify(report,null,2)+'\n');
  await writeFile('results/pip-freeze.txt',execFileSync(python,['-m','pip','freeze'],{encoding:'utf8'}));
  console.log(JSON.stringify(report,null,2));
} catch (error) {
  if (page) {
    await writeFile('results/failure.json',JSON.stringify(await page.evaluate(()=>({evidence:window.benchmark?.evidence,view:window.benchmark?.view})),null,2));
    await page.screenshot({path:'results/failure.png'});
  }
  throw error;
} finally {await browser?.close();await stop();}
