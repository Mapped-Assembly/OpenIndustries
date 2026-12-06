import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { RustScene } from '../sdk/rust';
import type { Target } from '../lib/rust-scene';
import { sceneAssetCards } from '../lib/rust-items';
import type { Workspace } from '../lib/workspace';
import { evaluateWorkspace } from '../lib/workspace';
import { createWorld } from '../lib/world';

type Props={scene:RustScene;workspace:Workspace;selection:Target|null;selectedItem:string|null;onItem:(id:string)=>void;onComponent:(target:Target)=>void};

/** One renderer creates static previews from the exact loaded component meshes and poses. */
export function RustItemHierarchy(props:Props) {
  const cards=sceneAssetCards(props.scene,new Map(props.workspace.items.map(item=>[item.id,item.asset.name])));
  const [images,setImages]=useState<Record<string,string>>({});
  const current=useRef(props);current.current=props;
  const key=JSON.stringify([cards,props.workspace.items.map(i=>[i.id,i.asset.source.digest,i.asset.parts.map(p=>p.color??null),i.position,i.rotation,i.visible])]);
  useEffect(()=>{
    const {workspace,scene}=current.current;
    let renderer:THREE.WebGLRenderer|undefined;
    let world:ReturnType<typeof createWorld>|undefined;
    try {
      renderer=new THREE.WebGLRenderer({antialias:true});renderer.setSize(240,160);renderer.setPixelRatio(1);
      const previews:Record<string,string>={};
      const cached=new Map<string,string>();
      const instances=new Map(workspace.items.map(item=>[item.id,item]));
      for(const card of sceneAssetCards(scene)) {
        const members=card.instanceIds.map(id=>instances.get(id)!).filter(Boolean);
        const items=card.assembly?members:[members.find(item=>item.visible)??members[0]].filter(Boolean).map(item=>({...item,visible:true}));
        // A repeated single asset has the same isolated thumbnail regardless of placement.
        // Assemblies retain relative transforms and exact geometry in their cache key.
        const key=JSON.stringify(items.map(item=>[item.asset.id,item.asset.source.digest,
          item.asset.parts,item.rotation,item.visible,items.length===1?null:item.position]));
        const prior=cached.get(key);
        if(prior){previews[card.id]=prior;continue;}
        world=createWorld(items.map(i=>i.asset),workspace.room,-1,-1,evaluateWorkspace(items,workspace.animation,null),'lite');
        world.environment.visible=false;
        const bounds=new THREE.Box3();
        world.groups.forEach(group=>{if(group.visible)bounds.expandByObject(group);});
        if(!bounds.isEmpty()) {
          const center=bounds.getCenter(new THREE.Vector3()),radius=Math.max(bounds.getSize(new THREE.Vector3()).length()/2,.001);
          const camera=new THREE.PerspectiveCamera(35,1.5,radius/100,radius*100);
          camera.position.copy(center).add(new THREE.Vector3(1,.75,1).normalize().multiplyScalar(radius/Math.sin(THREE.MathUtils.degToRad(17.5))*1.15));
          camera.lookAt(center);renderer.render(world.scene,camera);
          previews[card.id]=renderer.domElement.toDataURL('image/png');cached.set(key,previews[card.id]);
        }
        world.dispose();world=undefined;
      }
      setImages(previews);
    } catch {setImages({});}
    finally {world?.dispose();renderer?.dispose();renderer?.forceContextLoss();}
  },[key]);
  return <aside className="rust-hierarchy" aria-label="Assets and work zones">
    <div className="eyebrow">ITEMS / WORK ZONES</div>
    {cards.map(card=><div className="rust-item" key={card.id} data-item-id={card.id}>
      <button className={'asset rust-item-card '+((card.assembly?props.selectedItem===card.id:props.selection?.kind==='instance'&&card.instanceIds.includes(props.selection.id))?'active':'')} aria-label={card.name}
        aria-pressed={card.assembly?props.selectedItem===card.id:props.selection?.kind==='instance'&&card.instanceIds.includes(props.selection.id)}
        onClick={()=>card.assembly?props.onItem(card.id):props.onComponent({kind:'instance',id:card.instanceIds.find(id=>props.scene.instances.find(instance=>instance.id===id)?.visible)??card.instanceIds[0]})}>
        {images[card.id]?<img src={images[card.id]} alt=""/>:<span className="rust-item-placeholder">Preview unavailable</span>}
        <span>{card.name}{!card.assembly&&<small> · {card.instanceIds.length} instance{card.instanceIds.length===1?'':'s'}</small>}</span>
      </button>
      {(card.assembly||card.instanceIds.length>1)&&<details><summary>{card.assembly?'Components':'Instances'} ({card.instanceIds.length})</summary>
        {card.instanceIds.map(id=>{const instance=props.scene.instances.find(i=>i.id===id)!;return <button key={id} aria-pressed={props.selection?.kind==='instance'&&props.selection.id===id} onClick={()=>props.onComponent({kind:'instance',id})}>
          {instance.name}{!instance.visible&&<small> · hidden</small>}{instance.asset_version!==undefined&&<small> · v{instance.asset_version}</small>}
        </button>;})}
      </details>}
    </div>)}
    {props.scene.regions.map(region=><button className={'asset '+(props.selection?.id===region.id?'active':'')} key={region.id} aria-pressed={props.selection?.id===region.id} onClick={()=>props.onComponent({kind:'region',id:region.id})}>Zone · {region.name}</button>)}
  </aside>;
}
