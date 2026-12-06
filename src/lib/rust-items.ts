import type { RustScene } from '../sdk/rust';

export type SceneItemCard = {id:string;name:string;instanceIds:string[];assembly:boolean};

/** Use only explicit membership; parents, names and shared assets never imply an item. */
export function sceneItemCards(scene:RustScene):SceneItemCard[] {
  const members=new Set<string>(),ids=new Set<string>();
  const cards=(scene.items??[]).map(item=>{
    if(ids.has(item.id)||!item.instance_ids.length)throw new Error('Invalid logical item inventory');
    ids.add(item.id);
    for(const id of item.instance_ids){
      if(members.has(id)||!scene.instances.some(instance=>instance.id===id))throw new Error('Invalid logical item membership');
      members.add(id);
    }
    return {id:item.id,name:item.name,instanceIds:item.instance_ids,assembly:true};
  });
  return [...cards,...scene.instances.filter(instance=>!members.has(instance.id)).map(instance=>({id:instance.id,name:instance.name,instanceIds:[instance.id],assembly:false}))];
}

/** Group loose instances for display only; explicit logical assemblies remain intact. */
export function sceneAssetCards(scene:RustScene, names:ReadonlyMap<string,string>=new Map()):SceneItemCard[] {
  const cards:SceneItemCard[]=[], groups=new Map<string,SceneItemCard>();
  const instances=new Map(scene.instances.map(instance=>[instance.id,instance]));
  for(const card of sceneItemCards(scene)) {
    if(card.assembly){cards.push(card);continue;}
    const instance=instances.get(card.id)!;
    const key=JSON.stringify([instance.asset_id,instance.asset_version??null,instance.cloud_version_id]);
    const existing=groups.get(key);
    if(existing){existing.instanceIds.push(instance.id);continue;}
    const group={...card,name:names.get(instance.id)??instance.asset_id,instanceIds:[instance.id]};
    groups.set(key,group);cards.push(group);
  }
  return cards;
}
