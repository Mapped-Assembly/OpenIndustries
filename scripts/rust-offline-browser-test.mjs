import {chromium,expect} from '@playwright/test';
import {createServer,preview} from 'vite';

const options={host:'127.0.0.1',port:5197,strictPort:true};
const production=process.argv.includes('--production');
const server=production?await preview({preview:options}):await createServer({server:options});
if(!production)await server.listen();
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
  const context=await browser.newContext();
  const page=await context.newPage();
  const errors=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',request=>{if(request.url().includes('/v1/'))requests.push(request.url());});
  const button=name=>page.getByRole('button',{name,exact:true});
  const revision=n=>expect(page.getByTestId('rust-revision')).toHaveText('Revision '+n);
  await page.goto(server.resolvedUrls.local[0]+'?runtime=rust&storage=browser');
  await page.getByLabel('Load OI scene file').setInputFiles('scripts/fixtures/rust-scene/room-table.oi.json');
  try {await revision(0);}catch(error){console.error(await page.locator('body').innerText(),errors);throw error;}
  await button('Lab workbench').click();
  await button('Edit mode').click();
  await page.getByLabel('X position',{exact:true}).fill('3');
  await button('Apply').click();await revision(1);
  await button('Undo').click();await revision(2);
  await button('Redo').click();await revision(3);
  await page.reload();
  await button('Open offline scene').click();await revision(3);
  await button('Lab workbench').click();
  await expect(page.getByLabel('X position',{exact:true})).toHaveValue('3');
  const other=await page.context().newPage();
  await other.goto(page.url());
  await other.getByRole('button',{name:'Open offline scene'}).click();
  await expect(other.getByTestId('rust-revision')).toHaveText('Revision 3');
  await other.getByRole('button',{name:'Lab workbench',exact:true}).click();
  await other.getByRole('button',{name:'Edit mode'}).click();
  await other.getByLabel('X position',{exact:true}).fill('4');
  await other.getByRole('button',{name:'Apply',exact:true}).click();
  await expect(other.getByTestId('rust-revision')).toHaveText('Revision 4');
  await revision(4);
  await expect(page.getByLabel('X position',{exact:true})).toHaveValue('4');
  await other.close();
  await button('New empty scene').click();
  await expect(page.getByRole('alert')).toContainText('already exists');
  await revision(4);
  expect(errors).toEqual([]);expect(requests).toEqual([]);
  console.log('PASS offline Rust import, edit, undo, redo, reopen and collision protection without a service.');
}finally{await browser.close();await server.close();}
