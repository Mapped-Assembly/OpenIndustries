import {useEffect,useRef,type ComponentProps,type ReactNode,type Ref} from 'react';
import {createPortal} from 'react-dom';
import {WorkspaceViewer} from './workspace-viewer';
import {PlanViewer} from './plan-viewer';
import {AttachedCameraControls} from './attached-camera-controls';
import {CaptureTools} from './capture-tools';
import {Timeline} from './timeline';
import {SystemInspector} from './system-inspector';
import {ProjectInspector} from './project-inspector';
import './rust-workbench.css';

type Mode='3d'|'plan'|'pov'|'mounted';
type Profile='lite'|'detailed';

/** Playback only advances display time. Both storage adapters commit edits through Rust. */
export function usePlayback(time:number|null,setTime:(t:number)=>void,playing:boolean,setPlaying:(p:boolean)=>void,duration:number,loop:boolean){
  const clock=useRef(0);
  clock.current=time??0;
  useEffect(()=>{
    if(!playing)return;
    let frame=0,previous=performance.now();
    const tick=(now:number)=>{
      const next=clock.current+Math.max(0,now-previous)/1000;
      previous=now;
      if(next>=duration&&!loop){setTime(duration);setPlaying(false);return;}
      clock.current=next%duration;
      setTime(clock.current);
      frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
    return()=>cancelAnimationFrame(frame);
  },[playing,duration,loop,setTime,setPlaying]);
}

type Storage='browser'|'service'|'rooms';

/** Select a storage destination without copying or publishing the current scene. */
export function SceneStorage({value,disabled,select}:{value:Storage;disabled:boolean;select:(next:Storage)=>void}){
  return <label>Scene storage<select disabled={disabled} value={value} onChange={e=>select(e.target.value as Storage)}>
    <option value="browser">Offline Rust/WASM</option>
    <option value="service">Shared FormaRust service</option>
    <option value="rooms">Saved rooms and project files</option>
  </select></label>;
}

interface EditorProps {
  header:ReactNode;
  controls?:ReactNode;
  footer?:ReactNode;
  stageRef?:Ref<HTMLDivElement>;
  expanded?:boolean;
  timelineHost?:HTMLElement|null;
  timelineOpen?:boolean;
  drop?:(files:File[])=>void;
  overlay?:ReactNode;
  empty?:ReactNode;
  hierarchy:ReactNode;
  inspector?:ReactNode;
  mode:Mode;
  setMode:(mode:Mode)=>void;
  profile:Profile;
  setProfile:(profile:Profile)=>void;
  viewer?:ComponentProps<typeof WorkspaceViewer>;
  plan?:ComponentProps<typeof PlanViewer>;
  mounted?:ComponentProps<typeof AttachedCameraControls>;
  capture?:ComponentProps<typeof CaptureTools> & {key:string};
  timeline?:ComponentProps<typeof Timeline>;
  system?:ComponentProps<typeof SystemInspector>;
  part?:ComponentProps<typeof ProjectInspector>;
}

/** One viewport, timeline and inspector for browser rooms, offline snapshots and service scenes. */
export function SceneEditor(p:EditorProps){
  const timeline=p.timeline&&<details open={p.timelineOpen}><summary>Animation timeline</summary><Timeline {...p.timeline}/></details>;
  const capture=p.capture;
  function renderCapture({key,...props}:NonNullable<EditorProps["capture"]>){return <CaptureTools key={key} {...props}/>;}
  return <div className="rust-workbench">
    <header className="app-header"><div className="brand">OPENINDUSTRIES</div><b>Rust scene editor</b>
      <a href="/?runtime=wasm" target="_blank" rel="noreferrer">Physical task execution</a>
      {p.header}
    </header>
    {p.controls}
    <main className="rust-layout" onDragOver={p.drop?e=>e.preventDefault():undefined}
      onDrop={p.drop?e=>{e.preventDefault();p.drop!(Array.from(e.dataTransfer.files));}:undefined}>
      <div ref={p.stageRef} className={'rust-stage stage'+(p.expanded?' stage-expanded':'')}>
        {p.viewer&&<div className="oi-view-mode" role="group" aria-label="Viewport mode">
          {(['3d','plan','pov','mounted'] as const).map((mode,i)=>
            <button key={mode} aria-pressed={p.mode===mode} onClick={()=>p.setMode(mode)}>{['3D','2D Plan','POV','Mounted POV'][i]}</button>)}
          <label className="oi-profile-label">3D quality <select aria-label="3D render profile" value={p.profile}
            onChange={e=>p.setProfile(e.target.value==='lite'?'lite':'detailed')}>
            <option value="lite">3D Lite</option><option value="detailed">3D Detailed</option>
          </select></label>
        </div>}
        {p.overlay}
        {p.mode==='plan'&&p.plan?<PlanViewer {...p.plan}/>:p.viewer?<WorkspaceViewer {...p.viewer}/>:p.empty}
        {p.mode==='mounted'&&p.mounted&&<AttachedCameraControls {...p.mounted}/>}
        {capture&&renderCapture(capture)}
      </div>
      {p.hierarchy}
      <aside className="rust-inspector inspector" aria-label="Rust inspector">
        {timeline&&p.timelineHost?createPortal(timeline,p.timelineHost):timeline}
        {p.system&&<SystemInspector {...p.system}/>}
        {p.inspector}
        {p.part&&<ProjectInspector {...p.part}/>}
      </aside>
    </main>
    {p.footer}
  </div>;
}
