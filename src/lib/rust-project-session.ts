import type {sceneFactory} from '@forma/runtime';
import {emptyWorkspace,makeManifest,readManifest,type Workspace} from './workspace';
import {projectImportedInstances} from './rust-scene';
import type {RustScene} from '../sdk/rust';

type Factory=Awaited<ReturnType<typeof sceneFactory>>;

/** Adapter for portable room links and saved drafts. Rust owns every revision and undo entry. */
export class RustProjectSession {
  private editor:ReturnType<Factory>;
  private revision=0;
  constructor(private create:Factory){
    this.editor=create(makeManifest(emptyWorkspace(),true),'project');
  }
  close(){this.editor.free();}
  capabilities():{can_undo:boolean;can_redo:boolean}{return JSON.parse(this.editor.capabilities());}
  /** Start a new history only after Rust accepts the incoming document. */
  open(workspace:Workspace){
    const next=this.create(readManifest(makeManifest(workspace,true)),'project');
    this.editor.free();this.editor=next;this.revision=0;
    return this.read();
  }
  change(previous:Workspace,workspace:Workspace){
    if(previous.items===workspace.items&&previous.room===workspace.room&&previous.inspection===workspace.inspection)
      return this.apply({operation:'set_animation',animation:workspace.animation});
    if(previous.room===workspace.room&&previous.animation===workspace.animation&&previous.inspection===workspace.inspection&&previous.items.length===workspace.items.length){
      const changed=workspace.items.filter((item,i)=>item!==previous.items[i]);
      const item=changed[0],old=previous.items[workspace.items.indexOf(item)];
      if(changed.length===1&&old.id===item.id&&old.asset===item.asset&&old.name===item.name&&old.visible===item.visible&&old.cloudVersionId===item.cloudVersionId)
        return this.apply({operation:'set_instance_transform',instance_id:item.id,transform:{translation_m:item.position,rotation_xyz_deg:item.rotation}});
    }
    return this.apply({operation:'replace_oi',document:readManifest(makeManifest(workspace,true))});
  }
  history(operation:'undo'|'redo'){return this.apply({operation});}
  private apply(action:Record<string,unknown>){
    this.editor.apply(JSON.stringify({schema_version:'0.1.0',scene_id:'project',command_id:crypto.randomUUID(),expected_scene_revision:this.revision,action}));
    return this.read();
  }
  private read(){
    const scene:RustScene=JSON.parse(this.editor.snapshot());
    this.revision=scene.revision;
    return projectImportedInstances(scene);
  }
}
