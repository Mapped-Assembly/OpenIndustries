import {expect} from '@playwright/test';

// Supply the same binding/run metadata as the demo launcher. State and receipts
// must come from the workbench's own GETs to the real observer proxy.
export async function observe(page,origin,endpoint,scene,asset,binding,revision){
  const view={version:1,phase:'observing',endpoint,binding,scene_revision:revision,run_id:''};
  await page.route(origin+'/api/demo',route=>route.fulfill({json:view}));
  const state=()=>page.waitForResponse(r=>r.ok()&&r.url().startsWith(origin+'/api/runtime-observer/')&&r.url().endsWith('/state'),{timeout:5000}).then(r=>r.json());
  await page.goto(origin+'/?runtime=rust&demo=1&endpoint='+encodeURIComponent(endpoint)+'&scene='+scene);
  await page.getByRole('button',{name:asset,exact:true}).click();
  await expect(page.getByTestId('selected-asset-version')).toContainText(asset+' · v0');
  async function disarmed(){
    const {telemetry}=await state();
    expect(telemetry.state).toBe('DISARMED');
    for(const axis of Object.values(telemetry.axes)){
      expect(axis.measured).toBeNull();
      expect(axis.simulated).toBeNull();
    }
    await expect(page.getByTestId('runtime-motion')).toContainText('Joint feedback is unknown');
    await expect(page.getByTestId('runtime-freshness')).toHaveText('Not live');
  }
  await disarmed();
  return {
    view,
    disarmed,
    async telemetry(){return (await state()).telemetry;},
    async receipt(runId,status){
      const receipt=page.waitForResponse(async r=>{
        if(!r.ok()||!r.url().startsWith(origin+'/api/runtime-observer/')||!r.url().endsWith('/actions/'+encodeURIComponent(runId)))return false;
        const body=await r.json();
        return body.run_id===runId&&body.status===status&&body.feedback_source==='simulated';
      },{timeout:5000});
      view.run_id=runId;
      await receipt;
      if(status==='completed')await expect(page.getByTestId('runtime-freshness')).toHaveText('Live observation');
    },
  };
}
