// Money Map offline cache — the app works without internet once installed.
const CACHE='moneymap-v39';
const FILES=['./','./index.html','./manifest.json','./icon-192.png','./icon-512.png','./icon-maskable.png','./apple-touch-icon.png','./lib/xlsx.full.min.js','./lib/pdf.min.js','./lib/pdf.worker.min.js','./lib/fonts.css','./lib/bricolage.woff2','./lib/figtree.woff2'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE&&k!=='mm-share').map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  if(e.request.method==='POST'&&new URL(e.request.url).pathname.endsWith('/share-target')){
    e.respondWith((async()=>{try{const fd=await e.request.formData();const c=await caches.open('mm-share');for(const f of fd.getAll('statement')){if(f&&f.name)await c.put(new Request('./shared/'+encodeURIComponent(f.name)),new Response(f,{headers:{'content-type':f.type||'application/octet-stream'}}))}}catch(err){}return Response.redirect('./index.html?share=1',303)})());return}
  if(e.request.method!=='GET')return;
  const url=new URL(e.request.url);
  if(url.origin===location.origin){
    // app files: open instantly from the saved copy, then refresh it in the background (new version shows on the next open)
    e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(hit=>{
      const net=fetch(e.request).then(r=>{if(r&&r.ok){const cp=r.clone();caches.open(CACHE).then(c=>c.put(e.request,cp))}return r}).catch(()=>null);
      if(hit){e.waitUntil(net);return hit}
      return net.then(r=>r||caches.match('./index.html'));
    }));
  }else if(/fonts\.(googleapis|gstatic)\.com/.test(url.host)){
    e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request).then(res=>{const cp=res.clone();caches.open(CACHE).then(c=>c.put(e.request,cp));return res})));
  }
});
