import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { RustScene } from '../sdk/rust';
import type { Target } from '../lib/rust-scene';
import { sceneItemCards } from '../lib/rust-items';
import type { Workspace } from '../lib/workspace';
import { evaluateWorkspace } from '../lib/workspace';
import { createWorld } from '../lib/world';

type Props={scene:RustScene;workspace:Workspace;selection:Target|null;selectedItem:string|null;onItem:(id:string)=>void;onComponent:(target:Target)=>void};

/** One renderer creates static previews from the exact loaded component meshes and poses. */
export function RustItemHierarchy(props:Props) {
  const cards=sceneItemCards(props.scene);
  const [images,setImages]=useState<Record<string,string>>({});
  const current=useRef(props);current.current=props;
  const key=JSON.stringify([cards,props.workspace.items.map(i=>[i.id,i.asset.source.digest,i.asset.parts.map(p=>p.color??null),i.position,i.rotation,i.visible])]);
  useEffect(()=>{
    const {workspace,scene}=current.current;
    let renderer:THREE.WebGLRenderer|undefined;
    let world:ReturnType<typeof createWorld>|undefined;
    try {
      renderer=new THREE.WebGLRenderer({antialias:true});renderer.setSize(240,160);renderer.setPixelRatio(1);
      world=createWorld(workspace.items.map(i=>i.asset),workspace.room,-1,-1,evaluateWorkspace(workspace.items,workspace.animation,null),'lite');
      world.environment.visible=false;
      const previews:Record<string,string>={};
      for(const card of sceneItemCards(scene)) {
        const bounds=new THREE.Box3();
        world.groups.forEach((group,index)=>{
          group.visible=card.instanceIds.includes(workspace.items[index].id)&&workspace.items[index].visible;
          if(group.visible)bounds.expandByObject(group);
        });
        if(bounds.isEmpty())continue;
        const center=bounds.getCenter(new THREE.Vector3()),radius=Math.max(bounds.getSize(new THREE.Vector3()).length()/2,.001);
        const camera=new THREE.PerspectiveCamera(35,1.5,radius/100,radius*100);
        camera.position.copy(center).add(new THREE.Vector3(1,.75,1).normalize().multiplyScalar(radius/Math.sin(THREE.MathUtils.degToRad(17.5))*1.15));
        camera.lookAt(center);renderer.render(world.scene,camera);
        previews[card.id]=renderer.domElement.toDataURL('image/png');
      }
      setImages(previews);
    } catch {setImages({});}
    finally {world?.dispose();renderer?.dispose();renderer?.forceContextLoss();}
  },[key]);
  return <aside className="rust-hierarchy" aria-label="Assets and work zones">
    <div className="eyebrow">ITEMS / WORK ZONES</div>
    {cards.map(card=><div className="rust-item" key={card.id} data-item-id={card.id}>
      <button className={'asset rust-item-card '+((card.assembly?props.selectedItem===card.id:props.selection?.id===card.id)?'active':'')} aria-label={card.name} title={card.name}
        aria-pressed={card.assembly?props.selectedItem===card.id:props.selection?.id===card.id}
        onClick={()=>card.assembly?props.onItem(card.id):props.onComponent({kind:'instance',id:card.id})}>
        {images[card.id]?<img src={images[card.id]} alt=""/>:<span className="rust-item-placeholder">Preview unavailable</span>}
        <span>{card.name}</span>
      </button>
      {card.assembly&&<details><summary>Components ({card.instanceIds.length})</summary>
        {card.instanceIds.map(id=>{const instance=props.scene.instances.find(i=>i.id===id)!;return <button key={id} aria-pressed={props.selection?.kind==='instance'&&props.selection.id===id} onClick={()=>props.onComponent({kind:'instance',id})}>
          {instance.name}{instance.asset_version!==undefined&&<small> · v{instance.asset_version}</small>}
        </button>;})}
      </details>}
    </div>)}
    {props.scene.regions.map(region=><button className={'asset '+(props.selection?.id===region.id?'active':'')} key={region.id} aria-pressed={props.selection?.id===region.id} onClick={()=>props.onComponent({kind:'region',id:region.id})}>Zone · {region.name}</button>)}
  </aside>;
}
