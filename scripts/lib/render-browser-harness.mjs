import {createServer} from 'vite';

/** Exercise browser-only render libraries without exposing a test route in the shipped editor. */
export async function withRenderPage(browser,run){
  const web=await createServer({configFile:false,envFile:false,server:{host:'127.0.0.1',port:0}});
  web.middlewares.use('/__render_test__',(_request,response)=>{
    response.setHeader('Content-Type','text/html');
    response.end('<!doctype html><title>Render library regression</title>');
  });
  let page;
  try{
    await web.listen();
    page=await browser.newPage();
    await page.goto(new URL('/__render_test__',web.resolvedUrls.local[0]).href);
    return await run(page);
  }finally{await page?.close();await web.close();}
}
