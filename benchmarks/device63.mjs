import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
const adb=(...a)=>execFileSync('adb',a,{encoding:'utf8'}).trim();
const root='services/engine-api/workspace/exports/v6.3/';
const web=root+'studio/';
const worker=(await import('node:fs')).readdirSync(web+'assets').find(f=>f.startsWith('generate.worker'));
let done;
const finish=new Promise(resolve=>done=resolve);
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');
 const name=url.pathname.slice(1);
 res.setHeader('Cache-Control','no-store');
 if(!name){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(`<!doctype html><meta name=viewport content="width=device-width"><style>body{background:#11191a;color:#bcf6ef;padding:28px;font:18px system-ui}</style><h2>Vigil Engine V6.3</h2><p id="status">Đang dựng mẫu Blender trên thiết bị…</p>
 <script type=module>
 const report=async x=>{document.querySelector('p').textContent=x;await fetch('/result',{method:'POST',body:x})};
 try{
 const f=new File([await (await fetch('/sample.png')).blob()],'sample.png',{type:'image/png'});
 const w=new Worker('/assets/${worker}',{type:'module'});
 const start=performance.now();
 w.onerror=e=>report('Error '+e.message);
 w.onmessage=e=>{let d=e.data;
 if(d.error){report('Error '+d.error);w.terminate()}
 if(d.binary){report(d.triangles+' tris / '+d.boneCount+' bones / '+(new DataView(d.binary).getUint32(0,true)===0x46546c67?'GLB':'invalid')+' / '+((performance.now()-start)/1000).toFixed(2)+' s');w.terminate()}
 };
 w.postMessage({file:f,scanUrl:new URL('/face/scan.js',location.href).href,config:{preserveFaceLikeness:true,personMatte:false,polyBudget:300000}});
 }catch(e){await report('Error '+e.message)}
 </script>`);return}
 if(name==='result'&&req.method==='POST'){
 let value='';for await(const chunk of req)value+=chunk;
 res.end('ok');done(value.slice(0,200));return
 }
 if(name!=='sample.png'&&!/^(face|assets)\/[a-zA-Z0-9_.\/-]+$/.test(name)){res.writeHead(404);res.end();return}
 try{
 const file=name==='sample.png'?root+'truth/05/0.png':web+name;
 res.setHeader('Content-Type',name.endsWith('.js')?'text/javascript':name.endsWith('.wasm')?'application/wasm':name.endsWith('.png')?'image/png':'application/octet-stream');
 res.end(await readFile(file))
 }catch{res.writeHead(404);res.end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const port=server.address().port;
const remote=adb('reverse','tcp:0','tcp:'+port);
let timer;
try{
 if(!/^\d+$/.test(remote))throw Error('ADB did not allocate a port');
 adb('shell','am','start','-a','android.intent.action.VIEW','-d','http://127.0.0.1:'+remote+'/','com.android.chrome');
 console.log(await Promise.race([finish,new Promise(resolve=>timer=setTimeout(()=>resolve('Timed out'),120000))]));
}finally{clearTimeout(timer);server.close();server.closeAllConnections();if(remote)adb('reverse','--remove','tcp:'+remote)}
