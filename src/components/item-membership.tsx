import type {RustScene,RustSceneItem} from '../sdk/rust';

/** Submit the complete inventory against the displayed revision. Rust validates membership. */
export function ItemMembership({scene,disabled,commit}:{
  scene:RustScene;
  disabled:boolean;
  commit:(items:RustSceneItem[])=>void;
}){
  const items=scene.items??[];
  const assigned=new Set(items.flatMap(item=>item.instance_ids));
  const available=scene.instances.filter(instance=>!assigned.has(instance.id));
  return <details>
    <summary>Group components</summary>
    <p>Groups share a thumbnail and selection. Their positions and parent frames stay unchanged.
      Save a Rust snapshot to keep groups. Ungroup before exporting a portable OI project.</p>
    <fieldset disabled={disabled}>
      {items.map(item=><button key={item.id} type="button"
        onClick={()=>commit(items.filter(other=>other.id!==item.id))}>Ungroup {item.name}</button>)}
      <form key={scene.revision} onInput={event=>{
        (event.currentTarget.elements.namedItem('name') as HTMLInputElement).setCustomValidity('');
      }} onSubmit={event=>{
        event.preventDefault();
        const data=new FormData(event.currentTarget);
        const name=String(data.get('name')).trim();
        const instance_ids=data.getAll('member').map(String);
        const input=event.currentTarget.elements.namedItem('name') as HTMLInputElement;
        input.setCustomValidity(!name?'Enter a group name.':!instance_ids.length?'Select at least one component.':'');
        if(!input.reportValidity())return;
        commit([...items,{id:crypto.randomUUID(),name,instance_ids}]);
      }}>
        <label>Group name<input name="name" required/></label>
        {available.map(instance=><label key={instance.id}>
          <input type="checkbox" name="member" value={instance.id}/> {instance.name} ({instance.id})
        </label>)}
        <button disabled={!available.length}>Create group</button>
      </form>
    </fieldset>
  </details>;
}
