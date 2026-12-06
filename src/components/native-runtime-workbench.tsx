import './native-runtime-workbench.css';
import {useEffect,useRef,useState} from 'react';
import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {openWorkerRuntime} from '@forma/runtime';
import {createNativeView,applyNativeFrame} from '../lib/native-machine-view';

/** Display binding only: FormaRust WASM owns execution, controls, clocks and receipts. */
export function NativeRuntimeWorkbench(){
 const host=useRef<HTMLDivElement>(null),simulation=useRef<any>(null),sequence=useRef(0);
 const [files,setFiles]=useState<Map<string,Uint8Array>|null>(null),[task,setTask]=useState('task.json'),[packageName,setPackageName]=useState('machine-package.json');
 const [info,setInfo]=useState<any>(null),[error,setError]=useState(''),[status,setStatus]=useState('Load a machine package folder');
 const [stats,setStats]=useState({fps:0,ratio:0});
 async function load(input:FileList|null){
  if(!input)return;
  const next=new Map<string,Uint8Array>();for(const file of Array.from(input)){const path=file.webkitRelativePath.split('/').slice(1).join('/')||file.name;next.set(path,new Uint8Array(await file.arrayBuffer()));}
  setFiles(next);
 }
 useEffect(()=>{
  if(!files)return;const ticket=++sequence.current;let dispose=()=>{},stopped=false;
  setError('');setStatus('Loading FormaRust + MuJoCo WASM');
  void(async()=>{try{
   const sim=await openWorkerRuntime(files,packageName,task);
   if(stopped||ticket!==sequence.current){sim.dispose();return;}simulation.current=sim;
   const view=createNativeView(sim.model),scene=new THREE.Scene();scene.background=new THREE.Color('#162631');scene.add(view.root);
   scene.add(new THREE.HemisphereLight(0xffffff,0x56616b,2));const light=new THREE.DirectionalLight(0xffffff,3);light.position.set(1000,-1000,2500);scene.add(light);
   const renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));
   const camera=new THREE.PerspectiveCamera(42,1,.1,100000);camera.up.set(0,0,1);host.current!.appendChild(renderer.domElement);
   const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;
   applyNativeFrame(view,sim.model,sim.frame());
   const box=new THREE.Box3().setFromObject(view.root),center=box.getCenter(new THREE.Vector3()),radius=box.getSize(new THREE.Vector3()).length()/2;
   const fit=()=>{const element=host.current!;renderer.setSize(element.clientWidth,element.clientHeight);camera.aspect=element.clientWidth/element.clientHeight;camera.updateProjectionMatrix();};
   fit();const angle=Math.min(THREE.MathUtils.degToRad(camera.fov)/2,Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov)/2)*camera.aspect));
   controls.target.copy(center);camera.position.copy(center).add(new THREE.Vector3(1,-1,.75).normalize().multiplyScalar(radius/Math.sin(angle)*1.05));controls.update();
   const observer=new ResizeObserver(fit);observer.observe(host.current!);
   let last=performance.now(),reportAt=last,count=0,simAt=0;
   setStatus('Ready · FormaRust WASM');setInfo(sim.snapshot());
   renderer.setAnimationLoop(now=>{
    try{
     last=now;
     applyNativeFrame(view,sim.model,sim.frame());controls.update();renderer.render(scene,camera);count++;
     if(now-reportAt>=500){const snapshot=sim.snapshot();setInfo(snapshot);if(snapshot.error)setError(snapshot.error);setStatus(`${snapshot.status} · FormaRust WASM · MuJoCo ${sim.engineVersion}`);setStats({fps:count*1000/(now-reportAt),ratio:(snapshot.feedback.time_s-simAt)*1000/(now-reportAt)});simAt=snapshot.feedback.time_s;count=0;reportAt=now;}
    }catch(e){setInfo(sim.snapshot());setStatus('Display interrupted · execution state may be stale');setError(String(e));renderer.setAnimationLoop(null);}
   });
   dispose=()=>{renderer.setAnimationLoop(null);observer.disconnect();controls.dispose();view.dispose();renderer.dispose();renderer.domElement.remove();sim.dispose();simulation.current=null;};
  }catch(e){if(!stopped){setError(String(e));setStatus('Load failed');}}})();
  return()=>{stopped=true;dispose();};
 },[files,task,packageName]);
 return <main className="native-runtime"><header><b>OPENINDUSTRIES · FormaRust WASM</b><a href="/?runtime=rust">Scene editor</a>
  <label>Package folder<input aria-label="Package folder" type="file" multiple ref={element=>{if(element)element.webkitdirectory=true;}} onChange={e=>void load(e.target.files)}/></label>
  <label>Package<input aria-label="Package filename" value={packageName} onChange={e=>setPackageName(e.target.value)}/></label>
  <label>Task<input aria-label="Task filename" value={task} onChange={e=>setTask(e.target.value)}/></label>
  <button disabled={!info||!['ready','paused'].includes(info.status)} onClick={()=>{try{simulation.current.start();setInfo(simulation.current.snapshot());}catch(e){setError(String(e));}}}>Run</button>
  <button onClick={()=>{simulation.current?.pause();if(simulation.current)setInfo(simulation.current.snapshot());}}>Pause</button>
  <button onClick={()=>{simulation.current?.cancel();if(simulation.current)setInfo(simulation.current.snapshot());}}>Cancel</button>
  <span role="status">{status}</span>{error&&<p role="alert">{error}</p>}</header>
  <section className="native-runtime-layout"><div ref={host} className="native-runtime-canvas"/><aside><h2>Execution</h2><p>Local WASM · no OF server or state polling</p><p>{stats.fps.toFixed(1)} render FPS · {stats.ratio.toFixed(2)}× simulated/wall time</p>
   {info&&<><p>{info.status} · {info.feedback.time_s.toFixed(3)} s</p><p>{info.action_index} / {info.action_count} actions completed</p><details><summary>Rust completion receipts</summary><pre style={{whiteSpace:'pre-wrap'}}>{JSON.stringify(info.receipts,null,2)}</pre></details><details><summary>Runtime snapshot</summary><pre data-testid="execution-snapshot">{JSON.stringify(info)}</pre></details></>}
  </aside></section></main>;
}
