import {openScene} from '@forma/runtime';
import {RustError, type Command, type RustCapabilities, type RustScene} from '../sdk/rust';
import {renderScene} from './rust-scene';

type Editor = Awaited<ReturnType<typeof openScene>>;

function database(){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('oi-rust-scenes',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('scenes');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}

/** Read only IDs so the picker never loads every scene's geometry. */
export async function offlineSceneIds():Promise<string[]>{
  const db=await database();
  try{
    return await new Promise<string[]>((resolve,reject)=>{
      const request=db.transaction('scenes').objectStore('scenes').getAllKeys();
      request.onsuccess=()=>resolve(request.result.map(String));
      request.onerror=()=>reject(request.error);
    });
  }finally{db.close();}
}

/** Store complete Rust snapshots. A read/write transaction serializes competing tabs. */
async function withSnapshot(id:string, update?: (previous?:string)=>string):Promise<string|undefined> {
  const db=await database();
  try {
    return await new Promise<string|undefined>((resolve,reject)=>{
      const transaction=db.transaction('scenes',update?'readwrite':'readonly');
      const store=transaction.objectStore('scenes');
      const read=store.get(id);
      let value:string|undefined, failure:unknown;
      read.onsuccess=()=>{
        try {
          value=read.result;
          if(update){value=update(value);store.put(value,id);}
        }catch(error){failure=error;transaction.abort();}
      };
      transaction.oncomplete=()=>resolve(value);
      transaction.onabort=()=>reject(failure??transaction.error??new Error('Offline storage failed.'));
    });
  }finally{db.close();}
}

/** The WASM editor owns validation, commands, revisions and session undo history. */
export class OfflineRustScene {
  readonly endpoint='Browser storage (Rust/WASM)';
  private invalid=false;
  private constructor(private id:string, private editor:Editor) {}

  static async open(id:string,document?:unknown):Promise<OfflineRustScene>{
    const saved=document===undefined?await withSnapshot(id):undefined;
    if(document===undefined&&!saved)throw new Error('No offline scene with this ID. Create one or import a project.');
    const editor=await openScene(saved?JSON.parse(saved):document,id);
    try {
      const snapshot=editor.snapshot();
      const scene:RustScene=JSON.parse(snapshot);
      if(scene.id!==id)throw new Error('Stored scene ID mismatch.');
      renderScene(scene);
      if(!saved)await withSnapshot(id,previous=>{
        if(previous!==undefined)throw new Error('Offline scene already exists. Choose another ID or open the saved scene.');
        return snapshot;
      });
      return new OfflineRustScene(id,editor);
    }catch(error){editor.free();throw error;}
  }

  close(){this.editor.free();this.invalid=true;}

  async snapshot(id:string){
    if(this.invalid||id!==this.id)throw new Error('Reopen the offline scene.');
    const saved=await withSnapshot(id);
    if(!saved)throw new Error('The offline snapshot is unavailable. Reopen the scene.');
    const scene:RustScene=JSON.parse(saved);
    if(scene.revision!==JSON.parse(this.editor.snapshot()).revision){
      const next=await openScene(scene,id);
      if(this.invalid){next.free();throw new Error('Reopen the offline scene.');}
      this.editor.free();this.editor=next;
    }
    return {scene};
  }

  async capabilities(){
    return {capabilities:JSON.parse(this.editor.capabilities()) as RustCapabilities};
  }

  async submit(command:Command){
    let applied=false;
    try {
      await withSnapshot(this.id,previous=>{
        if(this.invalid||!previous||JSON.parse(previous).revision!==command.expected_scene_revision)
          throw new RustError('Offline scene changed. Refresh before editing.','REVISION_CONFLICT',409);
        this.editor.apply(JSON.stringify(command));
        applied=true;
        return this.editor.snapshot();
      });
    }catch(error){
      // A storage abort after Rust accepted a command must never expose the unsaved state.
      if(applied)this.invalid=true;
      if(error instanceof RustError)throw error;
      throw new RustError(String(error)+(applied?' Reopen the last saved revision.':''),'OFFLINE_EDIT',409);
    }
  }
}
