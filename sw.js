/* Service Worker - 离线缓存支持 V7.2.1 */
const CACHE = 'xhs-wb-v137';
const FILES = ['./','./index.html','./css/styles.css','./js/data.js','./js/license.js','./js/app.js','./js/skills.js','./js/cockpit.js','./js/pgy.js','./js/pro-tools.js','./js/pro-psy.js','./js/upgrade.js','./vendor/marked.min.js','./vendor/purify.min.js','./vendor/idb-keyval.min.js','./manifest.json','./icon-180.png','./icon-192.png','./icon-512.png','./icon-maskable-512.png','./img/bg/bg1.jpg','./img/bg/bg2.jpg','./img/bg/bg3.jpg','./img/bg/bg4.jpg','./img/bg/bg5.jpg','./img/bg/bg6.jpg','./seller.html','./buy.html','./p-home.html','./products.html'];
self.addEventListener('install', e=>{
  e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate', e=>{
  e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch', e=>{
  if(e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if(url.origin !== location.origin) return;
  /* 官网（/site/）不归 SW 管：它是营销页，改了要立刻生效，
   * 也不能让离线回退把工作台首页顶给访客。 */
  if(url.pathname === '/site' || url.pathname.indexOf('/site/') === 0) return;
  // HTML 页面：network-first + 1.5s 超时回退缓存（V6.29：慢网秒开，不再等网络超时）
  const isHtml = e.request.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname === '/' || url.pathname.endsWith('/');
  if(isHtml){
    e.respondWith(
      new Promise(resolve=>{
        let done = false;
        const timer = setTimeout(()=>{
          if(done) return;
          done = true;
          caches.match(e.request).then(res=>resolve(res || caches.match('./index.html')));
        }, 1500);
        fetch(e.request).then(r=>{
          if(done) return;
          done = true;
          clearTimeout(timer);
          const copy = r.clone(); caches.open(CACHE).then(c=>c.put(e.request, copy));
          resolve(r);
        }).catch(()=>{
          if(done) return;
          done = true;
          clearTimeout(timer);
          caches.match(e.request).then(res=>resolve(res || caches.match('./index.html')));
        });
      })
    );
    return;
  }
  /* JS/CSS 策略（V6.93 改）：
   * 原来是 stale-while-revalidate —— 先给缓存、后台更新，**下一次**打开才生效。
   * 结果：客户那台机器一直跑旧版 app.js，新加的菜单画得出来但点了没反应，
   * 客户看到的就是「有入口点不动」。这种"新旧文件对不上"的故障排查成本极高。
   * 改成 network-first + 1.5 秒回退缓存：网好时永远是最新，网差时照样秒开。 */
  if(/\.(js|css)$/.test(url.pathname)){
    e.respondWith(
      new Promise(resolve=>{
        let done = false;
        const timer = setTimeout(()=>{
          if(done) return; done = true;
          caches.match(e.request).then(res=>resolve(res || fetch(e.request)));
        }, 1500);
        fetch(e.request).then(r=>{
          if(done) return; done = true;
          clearTimeout(timer);
          const copy = r.clone();
          caches.open(CACHE).then(c=>c.put(e.request, copy));
          resolve(r);
        }).catch(()=>{
          if(done) return; done = true;
          clearTimeout(timer);
          caches.match(e.request).then(res=>resolve(res));
        });
      })
    );
    return;
  }
  if(false){
    e.respondWith(
      caches.match(e.request).then(cached=>{
        const fetchP = fetch(e.request).then(r=>{
          const copy = r.clone(); caches.open(CACHE).then(c=>c.put(e.request, copy));
          return r;
        }).catch(()=>cached);
        return cached || fetchP;
      })
    );
    return;
  }
  // V6.37 动态接口：绝不缓存（授权 / 热点 / 日报 / 机会 / AI 等必须实时走网络）。
  // 旧逻辑把它们当静态资源 cache-first 缓存 → 热点/日报永远不更新。
  // V6.60 追加 keywords（热搜词榜，按时段轮换必须实时）+ xh-proxy（达人库链接抓取）。
  if(/^\/(ping|verify|recover|issue|revoke|unrevoke|del-license|ai\b|ai-config|ai-ready|hotdaily|dailyreport|opportunity|dailytip|keywords|xh-proxy|status|heartbeat|data-backup|backup-export|daily-snapshot|api\/|products|safety|today-due)/.test(url.pathname)){
    e.respondWith(fetch(e.request));
    return;
  }
  // 其他静态资源 cache-first 保证性能
  e.respondWith(
    caches.match(e.request).then(res=>res || fetch(e.request).then(r=>{
      const copy = r.clone(); caches.open(CACHE).then(c=>c.put(e.request, copy));
      return r;
    }).catch(()=>caches.match('./index.html')))
  );
});
