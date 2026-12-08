// Loads a fixture-only bundle in the Chef debug app, then restores its original USB mapping.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { WebSocketServer } = require('ws');
const run = require('node:util').promisify(require('node:child_process').execFile);
const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));

module.exports = async function openPhone({bundle, id, chefGet, register}) {
  const adbPath=path.join(process.env.LOCALAPPDATA,'Android','Sdk','platform-tools','adb.exe');
  const adb=async (...args)=>(await run(adbPath,args,{windowsHide:true,timeout:20000,maxBuffer:2e6})).stdout;
  const screenTimeout=(await adb('shell','settings','get','system','screen_off_timeout')).trim();
  const mapping=await adb('reverse','--list');
  const apiMapping=mapping.match(/\btcp:5002 (tcp:\d+)\b/)?.[1];
  const previous=mapping.match(/\btcp:8081 (tcp:\d+)\b/)?.[1];
  if(mapping.includes('tcp:18763 ')) throw Error('Fixture port 18763 already mapped');
  const app='com.rotihai.partner';
  const data=fs.readFileSync(bundle);
  let bundleReads=0, orderReads=0;
  const server=http.createServer(async(req,res)=>{
    const url=new URL(req.url,'http://localhost');
    if(url.pathname.endsWith('.bundle')) {
      bundleReads++;
      res.writeHead(200,{'Content-Type':'application/javascript','Content-Length':data.length}).end(data);
    } else if(url.pathname==='/api/partner/orders' && req.method==='GET') {
      orderReads++;
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'private, no-store'}).end(JSON.stringify(await chefGet()));
    } else if(url.pathname==='/api/roti-settings') res.writeHead(200,{'Content-Type':'application/json'}).end('{}');
    else if(url.pathname.startsWith('/api/') && req.method==='GET') res.writeHead(200,{'Content-Type':'application/json'}).end('null');
    else if(url.pathname==='/status') res.end('packager-status:running');
    else res.writeHead(404).end();
  });
  const sockets=new WebSocketServer({noServer:true});
  server.on('upgrade',(req,socket,head)=>{
    if(req.url!=='/ws?type=chef&token=usb-fixture-only') return socket.destroy();
    sockets.handleUpgrade(req,socket,head,ws=>register(ws,req));
  });
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
  const local='tcp:'+server.address().port;
  const stop=()=>adb('shell','am','force-stop',app);
  const launch=async()=>{
    await stop();
    await adb('shell','input','keyevent','KEYCODE_WAKEUP');
    await adb('shell','cmd','statusbar','collapse');
    await adb('shell','wm','dismiss-keyguard');
    await adb('shell','am','start','-n',app+'/.MainActivity');
  };
  const close=async()=>{
    try {
      await stop();
      if(apiMapping) await adb('reverse','tcp:5002',apiMapping);
      else await adb('reverse','--remove','tcp:5002').catch(()=>{});
      if(previous) await adb('reverse','tcp:8081',previous);
      else await adb('reverse','--remove','tcp:8081');
      await adb('reverse','--remove','tcp:18763');
    } finally {
      if (screenTimeout==='null') await adb('shell','settings','delete','system','screen_off_timeout');
      else await adb('shell','settings','put','system','screen_off_timeout',screenTimeout);
      sockets.clients.forEach(ws=>ws.terminate());
      server.closeAllConnections();
      await new Promise(resolve=>server.close(resolve));
    }
  };
  async function verify(label) {
    await adb('shell','input','keyevent','KEYCODE_WAKEUP');
    await adb('shell','cmd','statusbar','collapse');
    await adb('shell','wm','dismiss-keyguard');
    let labels = [];
    for(let i=0;i<8;i++){
      await pause(600);
      const file='/data/local/tmp/chef-lifecycle-ui.xml';
      await adb('shell','uiautomator','dump',file);
      const tree=await adb('shell','cat',file);
      labels=[...tree.matchAll(/<node [^>]+>/g)].map(m=>m[0]).filter(n=>n.includes('package="'+app+'"'))
        .flatMap(n=>[...n.matchAll(/(?:text|content-desc)="([^"]+)"/g)].map(m=>m[1]));
      if(labels.some(value=>value.includes(label)) && labels.some(value=>value.includes(id.slice(0,8)))) return;
      // Some debug builds restore the regular Home navigator after process death.
      // Open its real history tab while all order reads point to the fixture.
      if(label==='Delivered' && !labels.includes('View details')) {
        const target=labels.includes('View orders')?'View orders':'All / history';
        const entry=[...tree.matchAll(/<node [^>]+>/g)].map(m=>m[0]).find(n=>n.includes('package="'+app+'"') &&
          (n.includes('text="'+target+'"')||n.includes('content-desc="'+target+',')||n.includes('content-desc="'+target+'"')));
        const bounds=entry?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
        if(bounds) await adb('shell','input','tap',String(Math.floor((+bounds[1]+ +bounds[3])/2)),String(Math.floor((+bounds[2]+ +bounds[4])/2)));
      }
    }
    throw Error('Android did not render '+label+' (fixture bundle reads '+bundleReads+', order reads '+orderReads+')');
  }
  try {
    await adb('shell','settings','put','system','screen_off_timeout','300000');
    await adb('reverse','tcp:5002',local);
    await adb('reverse','tcp:18763',local);
    await adb('reverse','tcp:8081',local);
    await launch();
    await verify('Ready for pickup');
    return {verify,close,restart:async()=>{
      const before=orderReads;
      await launch();
      for(let i=0;i<16 && orderReads<=before;i++) await pause(500);
      await verify('Delivered');
      if(orderReads<=before) throw Error('Restart did not fetch the persisted order');
    }};
  } catch(error) { await close(); throw error; }
};
