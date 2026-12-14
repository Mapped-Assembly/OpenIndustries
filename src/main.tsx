import {createRoot} from 'react-dom/client';
import './style.css';
import './workspace.css';
import {installedWorkspace} from './lib/service-connection';

const root=createRoot(document.getElementById('root')!);

/** Existing room, share and OAuth URLs keep their storage and recovery semantics. */
async function start(url:URL){
  const query=url.searchParams,runtime=query.get('runtime');
  if(runtime==='wasm'){
    const {NativeRuntimeWorkbench}=await import('./components/native-runtime-workbench');
    return root.render(<NativeRuntimeWorkbench/>);
  }
  if(runtime!=='rust'&&query.get('run')==='so101'){
    const {EmbodiedWorkbench}=await import('./components/embodied-workbench');
    return root.render(<EmbodiedWorkbench/>);
  }
  const hash=new URLSearchParams(url.hash.slice(1));
  const callback=['code','error','error_description'].some(key=>query.has(key)||hash.has(key));
  const linked=query.has('sceneId')||query.has('localSceneId')||(query.get('scene')==='cleanroom'&&!query.has('endpoint')&&!query.has('storage'));
  if(runtime==='project'||query.get('storage')==='rooms'||(runtime!=='rust'&&(linked||callback))){
    if(runtime==='project'||(callback&&!runtime)){
      query.delete('runtime');query.set('storage','rooms');history.replaceState(history.state,'',url);
    }
    const [{initializeSupabase},{sceneFactory},{SavedRooms}]=await Promise.all([
      import('./lib/supabase'),import('@forma/runtime'),import('./saved-rooms'),
    ]);
    const [,create]=await Promise.all([initializeSupabase(),sceneFactory()]);
    return root.render(<SavedRooms create={create}/>);
  }
  const {RustWorkbench}=await import('./components/rust-workbench');
  root.render(<RustWorkbench installed={await installedWorkspace()}/>);
}
void start(new URL(location.href)).catch(error=>root.render(<p role="alert">{String(error)}</p>));
