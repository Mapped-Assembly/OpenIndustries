import assert from 'node:assert/strict';
import {test} from 'node:test';
import {BoxGeometry} from 'three';
import {finalizeAsset} from '../../src/lib/scene';
import {stepToAsset} from '../../src/lib/step';
import {createWorld,visibleWorldBounds} from '../../src/lib/world';
import {fitPlanView,projectWorkspacePlan} from '../../src/lib/plan-projection';
import {choosePovSpawn,clampPovPosition,stepPov} from '../../src/lib/pov-camera';
import {emptyWorkspace} from '../../src/lib/workspace';

/** Model intentionally has a nonzero local origin, height and negative coordinates. */
function fixture() {
 const g=new BoxGeometry(2,3,4);g.translate(10,6,-20);
 const input={id:'offset',name:'offset',source:{kind:'step' as const,filename:'offset.step',digest:'offset'},parts:[{id:'body',name:'body',vertices:Array.from(g.attributes.position.array),indices:Array.from(g.index!.array),metadata:{}}],hierarchy:{id:'root',name:'root',partIds:['body'],children:[]},warnings:[]};g.dispose();return input;
}
test('import keeps source vertices; normalization is explicitly selected',()=>{
 const source=fixture(),before=structuredClone(source);
 const asset=finalizeAsset(source);
 assert.deepEqual(asset.parts[0].vertices,before.parts[0].vertices);assert.deepEqual(asset.originOffset,[0,0,0]);
 const normalized=finalizeAsset(fixture(),{origin:'ground-center'});assert.deepEqual(normalized.originOffset,[10,4.5,-20]);
 const step=stepToAsset({success:true,root:{name:'root',meshes:[0],children:[]},meshes:[{attributes:{position:{array:[10000,4500,-20000,11000,4500,-20000,10000,5500,-20000]}},index:{array:[0,1,2]}}]},'offset.step','digest',{upAxis:'Y',scale:1});
 assert.deepEqual(step.parts[0].vertices,[10,4.5,-20,11,4.5,-20,10,5.5,-20]);
});
test('view aids never add a floor or wall; grid is opt-in and independent of provenance',()=>{
 for(const kind of ['step','generated'] as const){
 const asset=finalizeAsset(fixture());asset.source=kind==='step'?asset.source:{kind:'generated',filename:'offset',digest:'offset',generator:'oi-fixture'};
 const world=createWorld([asset],[24,18,6],-1,-1,[{position:[7,2,-3],rotation:[0,0,0],visible:true,parts:{}}]);
 assert.equal(world.environment.children.length,0);
 const bounds=visibleWorldBounds(world.groups);assert.deepEqual(bounds.min.toArray(),[16,6.5,-25]);assert.deepEqual(bounds.max.toArray(),[18,9.5,-21]);
 world.setGridVisible(true);assert.equal(world.environment.children.length,1);assert.equal(world.environment.children[0].type,'GridHelper');assert.deepEqual(world.environment.children[0].position.toArray(),[17,6.495,-23]);
 world.setGridVisible(false);assert.equal(world.environment.children.length,0);world.dispose();
 }
});
test('plan fits translated/rotated visible footprints, ignoring hidden outliers and room dimensions',()=>{
 const asset=finalizeAsset(fixture());
 const workspace={...emptyWorkspace(),room:[24,18,6] as [number,number,number],items:[{id:'visible',name:'visible',asset,position:[7,2,-3] as [number,number,number],rotation:[0,90,0] as [number,number,number],visible:true},{id:'hidden',name:'hidden',asset,position:[1000,0,1000] as [number,number,number],rotation:[0,0,0] as [number,number,number],visible:false}]};
 const plan=projectWorkspacePlan(workspace);const fitted=fitPlanView(plan,1.5);
 assert(Math.abs(fitted.x+13)<1e-8);assert(Math.abs(fitted.z+13)<1e-8);
 for(const footprint of plan.footprints)for(const [x,z] of footprint.points){assert(Math.abs(x-fitted.x)<fitted.span/2);assert(Math.abs(z-fitted.z)<fitted.span/3);}
});
test('free camera retains legitimate off-center and elevated world positions',()=>{
 assert.deepEqual(clampPovPosition([20,1.65,-15],[24,18,6]),[20,1.65,-15]);
 const bounds={min:[10,5,-20] as [number,number,number],max:[34,11,-2] as [number,number,number]};
 const spawn=choosePovSpawn(bounds);assert.deepEqual(spawn.pose.position,[22,6.65,-6.5]);
 assert.equal(choosePovSpawn(bounds,()=>true).verified,false);
 assert(stepPov({position:[20,8,-15],yaw:0,pitch:0},new Set(['forward']),.05,[24,18,6]).position[2]<-15);
});
