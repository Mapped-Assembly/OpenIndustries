/** Synthetic geometry fixture for item presentation, not a physical robot model. */
import {BoxGeometry,CylinderGeometry,ConeGeometry,Box3,Vector3} from 'three';
import {createHash} from 'node:crypto';

export function logicalItemsFixture() {
  const assets=[],bundledAssets=[],instances=[];
  function asset(id,name,shapes) {
    const bounds=new Box3();
    const parts=shapes.map(([geometry,translation,color],index)=>{
      geometry.translate(...translation);geometry.computeBoundingBox();bounds.union(geometry.boundingBox);
      const part={id:id+'/'+index,name,vertices:Array.from(geometry.attributes.position.array),indices:Array.from(geometry.index.array),color,metadata:{representation:'Synthetic UI acceptance geometry'}};
      geometry.dispose();return part;
    });
    const source={kind:'generated',generator:'oi-fixture',filename:id+'.json',digest:createHash('sha256').update(JSON.stringify(parts)).digest('hex')};
    const dimensions=bounds.getSize(new Vector3()).toArray();
    const value={id,name,source,dimensions};assets.push(value);
    bundledAssets.push({...value,schemaVersion:1,units:'m',upAxis:'Y',originOffset:[0,0,0],parts,hierarchy:{id:id+'/root',name,partIds:parts.map(p=>p.id),children:[]},warnings:['Synthetic UI acceptance geometry']});
    return id;
  }
  const orange=[.9,.45,.12],gray=[.32,.38,.4];
  const base=asset('base','Base',[[new CylinderGeometry(.25,.3,.15,20),[0,.075,0],gray]]);
  const upper=asset('upper','Upper link',[[new BoxGeometry(.15,.65,.15),[0,.325,0],orange]]);
  const forearm=asset('forearm','Forearm',[[new BoxGeometry(.55,.13,.13),[.275,0,0],orange],[new BoxGeometry(.06,.25,.06),[.55,-.1,-.09],gray],[new BoxGeometry(.06,.25,.06),[.55,-.1,.09],gray]]);
  const table=asset('table','Table',[[new BoxGeometry(1.5,.08,.8),[0,.8,0],[.55,.35,.18]],...[-.6,.6].flatMap(x=>[-.3,.3].map(z=>[new BoxGeometry(.08,.8,.08),[x,.4,z],gray]))]);
  const lamp=asset('lamp','Lamp',[[new CylinderGeometry(.15,.18,.05,20),[0,.025,0],gray],[new CylinderGeometry(.025,.025,.45,12),[0,.25,0],gray],[new ConeGeometry(.2,.23,24),[0,.55,0],[.9,.85,.55]]]);
  for(const [id,name,assetId,position] of [['base-1','Turret',base,[-1,0,0]],['upper-1','Upper',upper,[-1,.15,0]],['forearm-1','Forearm',forearm,[-1,.8,0]],['table-1','table_1',table,[1,0,0]],['lamp-1','table lamp',lamp,[1,.85,0]]])instances.push({id,name,assetId,position,rotation:[0,0,0],visible:true});
  return {document:{format:'astra.scene',version:1,units:'m',upAxis:'Y',room:[6,5,3],assets,instances,bundledAssets,bundledVersions:[],animation:{duration:3,loop:false,tracks:[]}},items:[{id:'robot-1',name:'robot arm_1',instance_ids:['base-1','upper-1','forearm-1']}]};
}
