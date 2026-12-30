/* ============================================================================
 * Crazy Friday Workbench · V6.97 能力增强包
 * ----------------------------------------------------------------------------
 * 这个文件只做「加能力」，不改任何既有业务逻辑 —— 所有既有页面行为不受影响。
 *
 *   ① UStore  : IndexedDB 媒体层。图片原图外置，主数据包只留缩略图。
 *               解决 localStorage 5MB 上限（客户存二三十张图就写不进去 → 数据丢失）。
 *   ② ImgKit  : 图片压缩（WebP）+ 缩略图生成。
 *   ③ CmdK    : 全局命令面板（⌘K / Ctrl+K），跨模块搜索 + 快捷动作。
 *   ④ Md      : Markdown 渲染（marked + DOMPurify，先净化再渲染）+ 导出。
 *   ⑤ Insight : 数据看板增强（发布热力图 / 内容漏斗），复用已有 echarts。
 *   ⑥ Keys    : 键盘快捷键。
 *
 * 依赖（vendor/ 下，全部 MIT/Apache，自托管，不联网）：
 *   marked.min.js · purify.min.js · idb-keyval.min.js · fuse.min.js · echarts.min.js(懒加载)
 * ========================================================================== */
(function(){
  'use strict';
  if(window.__CF_UPGRADE__) return;
  window.__CF_UPGRADE__ = '6.97.0';

  var LOG = function(){ try{ console.log.apply(console, ['[CF+]'].concat([].slice.call(arguments))); }catch(e){} };

  /* 取业务数据。
   * 注意：app.js 里 Store 是 const 声明 —— 不会挂到 window 上，
   * 所以不能写 window.Store（永远是 undefined）。同一全局词法作用域里直接引用 Store 才行。
   * 用 try/catch 兜住「极端情况下 app.js 没加载完」。 */
  function SD(){
    try{ if(typeof Store !== 'undefined' && Store && Store.data) return Store.data; }catch(e){}
    return {};
  }
  /* 保存（同上，必须用词法作用域的 Store） */
  function saveStore(){
    try{ if(typeof Store !== 'undefined' && Store && typeof Store.save === 'function'){ Store.save(); return true; } }catch(e){}
    return false;
  }

  /* ==========================================================================
   * ① UStore —— IndexedDB 媒体层
   * ========================================================================== */
  var UStore = {
    DB: 'cf-media',
    STORE: 'blobs',
    _s: null,
    _ok: null,        // null=未探测 / true / false

    available(){
      if(this._ok !== null) return this._ok;
      try{ this._ok = !!(window.indexedDB && window.idbKeyval); }catch(e){ this._ok = false; }
      return this._ok;
    },
    store(){
      if(this._s) return this._s;
      if(!this.available()) return null;
      try{
        // idb-keyval UMD 全局名是 idbKeyval
        this._s = window.idbKeyval.createStore(this.DB, this.STORE);
      }catch(e){ this._ok = false; this._s = null; }
      return this._s;
    },
    put(key, val){
      var s = this.store();
      if(!s) return Promise.reject(new Error('IndexedDB 不可用'));
      return window.idbKeyval.set(key, val, s);
    },
    get(key){
      var s = this.store();
      if(!s) return Promise.resolve(null);
      return window.idbKeyval.get(key, s).catch(function(){ return null; });
    },
    del(key){
      var s = this.store();
      if(!s) return Promise.resolve();
      return window.idbKeyval.del(key, s).catch(function(){});
    },
    keys(){
      var s = this.store();
      if(!s) return Promise.resolve([]);
      return window.idbKeyval.keys(s).catch(function(){ return []; });
    },
    /* 估算占用：优先用 StorageManager（浏览器给的是整站估算），拿不到就退回字符数 */
    usage(){
      var self = this;
      var fallback = function(){
        var ls = 0;
        try{
          for(var k in localStorage){ if(Object.prototype.hasOwnProperty.call(localStorage,k)) ls += (localStorage[k]||'').length + k.length; }
        }catch(e){}
        return Promise.resolve({ lsBytes: ls*2, idbBytes: null, quota: 5*1024*1024, source:'estimate' });
      };
      if(!navigator.storage || !navigator.storage.estimate) return fallback();
      return navigator.storage.estimate().then(function(est){
        return { lsBytes: self._lsBytes(), idbBytes: (est.usage||0), quota: est.quota||0, source:'manager' };
      }).catch(fallback);
    },
    _lsBytes(){
      var n = 0;
      try{ for(var k in localStorage){ if(Object.prototype.hasOwnProperty.call(localStorage,k)) n += (localStorage[k]||'').length + k.length; } }catch(e){}
      return n*2; // UTF-16
    }
  };

  /* ==========================================================================
   * ② ImgKit —— 压缩 / 缩略图
   * ========================================================================== */
  var ImgKit = {
    _webp: null,
    supportsWebp(){
      if(this._webp !== null) return this._webp;
      try{
        var c = document.createElement('canvas'); c.width = c.height = 1;
        this._webp = c.toDataURL('image/webp').indexOf('image/webp') === 5;
      }catch(e){ this._webp = false; }
      return this._webp;
    },
    /* 从 File/DataURL 得到压缩后的 dataURL */
    compress(src, opts){
      opts = opts || {};
      var max = opts.max || 1280;
      var quality = opts.quality || 0.82;
      var mime = opts.webp === false ? 'image/jpeg' : (this.supportsWebp() ? 'image/webp' : 'image/jpeg');
      return new Promise(function(resolve, reject){
        var img = new Image();
        img.onload = function(){
          try{
            var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
            if(w > max || h > max){ var r = Math.min(max/w, max/h); w = Math.round(w*r); h = Math.round(h*r); }
            var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
            var ctx = cv.getContext('2d');
            ctx.drawImage(img, 0, 0, w, h);
            var url = cv.toDataURL(mime, quality);
            resolve({ dataURL:url, w:w, h:h, bytes: Math.round(url.length * 0.75), mime:mime });
          }catch(e){ reject(e); }
        };
        img.onerror = function(){ reject(new Error('图片解析失败')); };
        img.src = src;
      });
    },
    /* 生成缩略图（列表用，尽量小） */
    thumb(src, size){
      return this.compress(src, { max: size || 320, quality: 0.72 });
    },
    kb(bytes){ return Math.max(1, Math.round((bytes||0)/1024)); }
  };

  /* 把一张素材图从「主数据塞原图」改成「主数据只留缩略图 + IDB 存原图」 */
  function demoteAsset(asset){
    if(!asset || asset.type !== 'image') return Promise.resolve(asset);
    if(!asset.dataURL) return Promise.resolve(asset);          // 已经是外置的
    var id = asset.mediaId || ('m_' + (asset.id || Date.now()) + '_' + Math.random().toString(36).slice(2, 6));
    var full = asset.dataURL;
    asset.mediaId = id;
    return ImgKit.thumb(full, 320).then(function(t){
      asset.thumb = t.dataURL;
      asset.dataURL = null;             // 主数据里不再保留原图
      if(asset.size === undefined || asset.size === null) asset.size = ImgKit.kb(full.length*0.75) + 'KB';
      return UStore.put(id, { dataURL: full, ts: Date.now() });
    }).then(function(){ return asset; });
  }

  /* 读取素材原图（先 IDB，回退主数据） */
  function assetSrc(asset){
    if(!asset) return Promise.resolve('');
    if(asset.dataURL) return Promise.resolve(asset.dataURL);
    if(asset.mediaId){
      return UStore.get(asset.mediaId).then(function(v){
        return (v && v.dataURL) || asset.thumb || '';
      });
    }
    return Promise.resolve(asset.thumb || '');
  }
  /* 同步取（列表缩略图用，避免闪烁） */
  function assetThumb(asset){
    return (asset && (asset.thumb || asset.dataURL)) || '';
  }

  /* ==========================================================================
   * ③ CmdK —— 全局命令面板
   * ========================================================================== */
  var CmdK = {
    open: false,
    items: [],
    shown: [],
    idx: 0,
    fuse: null,
    el: null,

    /* 页面表：从 DOM 读，避免和 index.html 重复维护 */
    pageList(){
      var out = [];
      try{
        document.querySelectorAll('#sideNav .nav-item').forEach(function(a){
          var p = a.dataset.page;
          if(!p) return;
          var label = a.querySelector('span:not(.nav-ico):not(.nav-badge)');
          out.push({ kind:'页面', page:p, text:(label ? label.textContent : p).trim(), hint:'跳转' });
        });
      }catch(e){}
      return out;
    },

    /* 动态内容索引：跨模块把真实数据变成可搜条目 */
    contentItems(){
      var out = [];
      try{
        var d = SD();
        var push = function(kind, arr, toItem, page){
          (arr||[]).forEach(function(x){
            try{
              var it = toItem(x);
              if(it && it.text) { it.kind = kind; it.page = page; out.push(it); }
            }catch(e){}
          });
        };
        push('选题', d.topicPool, function(t){ return { text:t.title, hint:(t.status||'') + (t.score?(' · 分 '+t.score):''), raw:t }; }, 'topics');
        push('内容', d.contents, function(c){ return { text:c.title, hint:(c.status==='published'?'已发布':'草稿') + (c.views?(' · '+c.views+' 播放'):''), raw:c }; }, 'library');
        push('素材', d.assets, function(a){ return { text:a.name||a.title, hint:(a.type||'') + ' · ' + (a.folder||''), raw:a, thumb:assetThumb(a) }; }, 'assets');
        push('灵感', d.ideas, function(i){ return { text:(i.title||i.text||'').slice(0,60), hint:i.tag||i.date||'', raw:i }; }, 'ideas');
        push('收藏', d.favorites, function(f){ return { text:(f.title||f.text||'').slice(0,60), hint:f.from||f.date||'', raw:f }; }, 'favorites');
        push('对标', d.benchmarks, function(b){ return { text:b.name, hint:(b.fans?('粉丝 '+b.fans):'') + (b.note?(' · '+b.note):''), raw:b }; }, 'benchmark');
        push('知识库', d.knowledge, function(k){ return { text:(k.title||'').slice(0,60), hint:(k.tag||'') + ' · ' + ((k.content||'').slice(0,20)), raw:k }; }, 'create');
        /* 小彩定制版：个案与会谈（存在 Store.data.psy） */
        if(d.psy){
          push('个案', d.psy.clients, function(c){ return { text:c.name, hint:(c.topic||'') + (c.status?(' · '+c.status):''), raw:c }; }, 'psyClients');
          push('会谈', d.psy.sessions, function(s){ return { text:(s.clientName||'') + ' · ' + ((s.summary||s.note||'').slice(0,40)), hint:s.date||'', raw:s }; }, 'psySessions');
        }
      }catch(e){ LOG('content index fail', e); }
      return out;
    },

    /* 快捷动作 */
    actionItems(){
      var A = [];
      var add = function(text, hint, run){ A.push({ kind:'动作', text:text, hint:hint, run:run }); };
      add('新建选题', '选题雷达', function(){ go('topics'); });
      add('AI 写一篇笔记', 'AI 创作中心', function(){ go('create'); });
      add('看今天发什么', '今日热门', function(){ go('trending'); });
      add('给账号做体检', '账号诊断', function(){ go('diagnosis'); });
      add('记一条灵感', '灵感笔记', function(){ go('ideas'); });
      add('导出全部数据备份', '存到本地 JSON', function(){ if(typeof exportData==='function') exportData(); else if(typeof psyExportAll==='function') psyExportAll(); else Toast('当前页面不支持导出'); });
      add('查看存储占用', '设置中心', function(){ go('settings'); setTimeout(function(){ var e=document.getElementById('cfStorageCard'); if(e) e.scrollIntoView({behavior:'smooth',block:'center'}); }, 350); });
      add('切换深浅主题', '外观', function(){ var b=document.getElementById('themeBtn'); if(b) b.click(); });
      if(window.__XC_ENTRY__){
        add('新建个案档案', '个案管理', function(){ go('psyClients'); });
        add('记一次会谈', '会谈记录', function(){ go('psySessions'); });
        add('写文案前做合规自查', '文案合规', function(){ go('psyCheck'); });
      }
      return A;
    },

    build(){
      this.items = this.pageList().concat(this.actionItems(), this.contentItems());
      try{
        this.fuse = new Fuse(this.items, {
          keys: [{name:'text', weight:0.7}, {name:'hint', weight:0.2}, {name:'kind', weight:0.1}],
          threshold: 0.4, ignoreLocation: true, minMatchCharLength: 1
        });
      }catch(e){ this.fuse = null; }
    },

    query(q){
      q = (q||'').trim();
      if(!q) {
        // 空输入：先给动作，再给页面，不铺满屏幕
        var acts = this.items.filter(function(i){ return i.kind==='动作'; });
        var pages = this.items.filter(function(i){ return i.kind==='页面'; }).slice(0, 8);
        return acts.concat(pages).slice(0, 14);
      }
      if(!this.fuse) return [];
      return this.fuse.search(q).slice(0, 20).map(function(r){ return r.item; });
    },

    mount(){
      if(document.getElementById('cfCmdk')) return;
      var wrap = document.createElement('div');
      wrap.id = 'cfCmdk';
      wrap.className = 'cf-cmdk';
      wrap.innerHTML = ''
        + '<div class="cf-cmdk-mask"></div>'
        + '<div class="cf-cmdk-box" role="dialog" aria-modal="true" aria-label="全局搜索">'
        +   '<div class="cf-cmdk-head">'
        +     '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>'
        +     '<input id="cfCmdkInput" type="text" autocomplete="off" spellcheck="false" placeholder="搜索选题、内容、素材、个案… 或输入动作">'
        +     '<kbd class="cf-cmdk-esc">ESC</kbd>'
        +   '</div>'
        +   '<div class="cf-cmdk-list" id="cfCmdkList"></div>'
        +   '<div class="cf-cmdk-foot"><span><kbd>↑</kbd><kbd>↓</kbd> 选择</span><span><kbd>↵</kbd> 打开</span><span id="cfCmdkCount"></span></div>'
        + '</div>';
      document.body.appendChild(wrap);
      this.el = wrap;

      var self = this;
      wrap.querySelector('.cf-cmdk-mask').addEventListener('click', function(){ self.close(); });
      var input = wrap.querySelector('#cfCmdkInput');
      input.addEventListener('input', function(){ self.idx = 0; self.render(input.value); });
      input.addEventListener('keydown', function(e){ self.onKey(e); });
      this.render('');
      LOG('cmdk mounted');
    },

    render(q){
      var list = document.getElementById('cfCmdkList');
      if(!list) return;
      var items = this.query(q);
      this.shown = items;
      if(this.idx >= items.length) this.idx = Math.max(0, items.length-1);
      if(!items.length){
        list.innerHTML = '<div class="cf-cmdk-empty">没有匹配。试试「选题」「素材」「诊断」或按 Esc 退出。</div>';
        var c0 = document.getElementById('cfCmdkCount'); if(c0) c0.textContent = '';
        return;
      }
      var html = '';
      var lastKind = '';
      items.forEach(function(it, i){
        if(it.kind !== lastKind){
          html += '<div class="cf-cmdk-group">' + it.kind + '</div>';
          lastKind = it.kind;
        }
        var ico = it.thumb ? '<img class="cf-cmdk-thumb" src="' + it.thumb + '" alt="">'
                : '<span class="cf-cmdk-dot k-' + encodeURIComponent(it.kind) + '"></span>';
        html += '<div class="cf-cmdk-item' + (i===this.idx?' active':'') + '" data-i="' + i + '">'
              +   ico
              +   '<div class="cf-cmdk-txt"><b>' + escHtml(it.text||'') + '</b>'
              +     (it.hint ? '<em>' + escHtml(it.hint) + '</em>' : '')
              +   '</div>'
              +   '<span class="cf-cmdk-enter">↵</span>'
              + '</div>';
      }, this);
      list.innerHTML = html;
      var cnt = document.getElementById('cfCmdkCount');
      if(cnt) cnt.textContent = items.length + ' 条结果';
      var self = this;
      list.querySelectorAll('.cf-cmdk-item').forEach(function(el){
        el.addEventListener('mouseenter', function(){ self.idx = Number(el.dataset.i); self.highlight(); });
        el.addEventListener('click', function(){ self.idx = Number(el.dataset.i); self.run(); });
      });
      this.highlight();
    },

    highlight(){
      var list = document.getElementById('cfCmdkList');
      if(!list) return;
      var els = list.querySelectorAll('.cf-cmdk-item');
      els.forEach(function(el, i){ el.classList.toggle('active', i === CmdK.idx); });
      var cur = els[this.idx];
      if(cur && cur.scrollIntoView) { try{ cur.scrollIntoView({block:'nearest'}); }catch(e){} }
    },

    onKey(e){
      if(e.key === 'ArrowDown'){ e.preventDefault(); this.idx = Math.min(this.idx+1, this.shown.length-1); this.highlight(); }
      else if(e.key === 'ArrowUp'){ e.preventDefault(); this.idx = Math.max(this.idx-1, 0); this.highlight(); }
      else if(e.key === 'Enter'){ e.preventDefault(); this.run(); }
      else if(e.key === 'Escape'){ e.preventDefault(); this.close(); }
    },

    run(){
      var it = this.shown[this.idx];
      if(!it) return;
      this.close();
      setTimeout(function(){
        try{
          if(it.run){ it.run(); return; }
          if(it.page){
            if(typeof navigate === 'function') navigate(it.page);
            /* 带上搜索词，落地页如果有搜索框就直接过滤 */
            var q = (document.getElementById('cfCmdkInput')||{}).value || '';
            if(q && it.raw){
              if(it.kind === '素材' && typeof openAssetDetail === 'function') { try{ openAssetDetail(it.raw.id); }catch(e){} }
              else if(typeof Toast === 'function') Toast('已跳到「' + (it.kind||'') + '」：' + (it.text||'').slice(0,20));
            }
          }
        }catch(e){ LOG('run fail', e); }
      }, 30);
    },

    toggle(){ this.open ? this.close() : this.show(); },
    show(){
      this.mount();
      this.build();
      this.open = true;
      this.idx = 0;
      this.el.classList.add('show');
      var input = document.getElementById('cfCmdkInput');
      if(input){ input.value = ''; this.render(''); setTimeout(function(){ input.focus(); }, 40); }
      document.body.style.overflow = 'hidden';
    },
    close(){
      this.open = false;
      if(this.el) this.el.classList.remove('show');
      document.body.style.overflow = '';
    }
  };

  function escHtml(s){
    return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){
      return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c];
    });
  }
  function go(p){
    if(typeof navigate === 'function') navigate(p);
  }

  /* ==========================================================================
   * ④ Md —— Markdown 渲染 + 导出
   * ========================================================================== */
  var Md = {
    ok(){ return !!(window.marked && window.DOMPurify); },
    render(text){
      if(text == null) return '';
      if(typeof text !== 'string') text = String(text);
      if(!this.ok()) return '<pre class="cf-md-plain">' + escHtml(text) + '</pre>';
      try{
        var html = window.marked.parse(text, { breaks:true, gfm:true, mangle:false, headerIds:false });
        /* 安全：AI 输出的内容不可信，必须净化后再进 DOM */
        return window.DOMPurify.sanitize(html, { USE_PROFILES:{ html:true }, ADD_ATTR:['target'] });
      }catch(e){
        return '<pre class="cf-md-plain">' + escHtml(text) + '</pre>';
      }
    },
    /* 下载 .md */
    download(text, name){
      var blob = new Blob([text || ''], { type:'text/markdown;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = (name || ('笔记-' + new Date().toISOString().slice(0,10))) + '.md';
      document.body.appendChild(a); a.click();
      setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 500);
    },
    /* 纯文本（去掉 markdown 标记，用于粘到小红书） */
    plain(text){
      var s = String(text || '');
      if(this.ok()){
        try{
          var div = document.createElement('div');
          div.innerHTML = window.DOMPurify.sanitize(window.marked.parse(s, { breaks:true, gfm:true }));
          s = div.innerText || div.textContent || s;
        }catch(e){}
      }
      return s.replace(/\n{3,}/g, '\n\n').trim();
    }
  };

  /* ==========================================================================
   * ⑤ Insight —— 数据看板增强
   * ========================================================================== */
  /* 本地日期（不能用 toISOString —— 那是 UTC，东八区晚 8 点后会算成前一天） */
  function ymd(d){
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }

  /* echarts 没就绪（离线 / 被拦 / 还在下载）时的降级画法。
   * 目的：绝不留一块 250px 的空白，客户会以为坏了。 */
  function heatFallback(container, data, maxV){
    var shade = function(v){
      if(!v) return '#f4f4f7';
      var r = v / maxV;
      if(r <= 0.25) return '#ffd9d1';
      if(r <= 0.5)  return '#ffab97';
      if(r <= 0.75) return '#f2705a';
      return '#e8452c';
    };
    var html = '<div style="display:grid;grid-auto-flow:column;grid-template-rows:repeat(7,18px);gap:4px;justify-content:center;padding:8px 0">';
    data.forEach(function(x){
      html += '<i title="' + x[0] + '　发布 ' + x[1] + ' 条" style="width:18px;height:18px;border-radius:3px;display:block;background:' + shade(x[1]) + '"></i>';
    });
    html += '</div>';
    container.innerHTML = html;
  }

  function funnelFallback(container, raw){
    var maxV = Math.max(1, raw[0].value || 1);
    var html = '<div style="padding:6px 2px">';
    raw.forEach(function(r){
      var w = Math.max(6, Math.round((r.value / maxV) * 100));
      html += '<div style="display:flex;align-items:center;gap:8px;margin:6px 0;font-size:12px">'
            +   '<span style="width:62px;color:var(--text3);flex:none">' + r.name + '</span>'
            +   '<span style="flex:1;height:22px;background:var(--bg2,#f1f2f4);border-radius:5px;overflow:hidden">'
            +     '<span style="display:block;height:100%;width:' + w + '%;background:linear-gradient(90deg,#e8452c,#f28a74);border-radius:5px"></span>'
            +   '</span>'
            +   '<b style="width:30px;text-align:right;flex:none">' + r.value + '</b>'
            + '</div>';
    });
    html += '</div>';
    container.innerHTML = html;
  }

  var Insight = {
    /* 发布热力图：过去 8 周 × 7 天，哪天发了内容 */
    heatmap(container){
      if(!container) return;
      var d = SD();
      var days = 8 * 7;
      var start = new Date(); start.setHours(0,0,0,0); start.setDate(start.getDate() - (days - 1));
      var counts = {};
      var bump = function(ds){ if(!ds) return; var k = String(ds).slice(0,10); if(/^\d{4}-\d{2}-\d{2}$/.test(k)) counts[k] = (counts[k]||0)+1; };
      (d.contents||[]).forEach(function(c){ bump(c.date || c.createdAt); });
      (d.schedule||[]).forEach(function(s){ if(s.done || s.status==='done' || s.published) bump(s.date); });
      (d.history||[]).forEach(function(h){ bump(h.date); });

      var data = [];
      for(var i=0;i<days;i++){
        var dt = new Date(start.getTime() + i*86400000);
        data.push([ymd(dt), counts[ymd(dt)]||0]);
      }
      var maxV = Math.max(1, Math.max.apply(null, data.map(function(x){ return x[1]; })));
      if(!window.echarts){ heatFallback(container, data, maxV); return; }
      /* 降级版画过一次，容器里已经有 DOM，init 前必须清干净 */
      var oldCh = window.echarts.getInstanceByDom ? window.echarts.getInstanceByDom(container) : null;
      if(oldCh){ oldCh.dispose(); } else { container.innerHTML = ''; }
      var ch = window.echarts.init(container);
      ch.setOption({
        tooltip:{ formatter:function(p){ return p.value[0] + '　发布 ' + p.value[1] + ' 条'; } },
        visualMap:{ min:0, max:maxV, calculable:false, orient:'horizontal', left:'center', bottom:0,
          inRange:{ color:['#f4f4f7','#ffd9d1','#ffab97','#f2705a','#e8452c'] }, text:['多','少'],
          textStyle:{ color:'#9aa0aa', fontSize:10 }, itemWidth:10, itemHeight:80 },
        calendar:{
          /* cellSize 必须给固定值：用 'auto' 会在宽屏上把每格拉成 80px 的长条，很难看。
           * 24px 正方形在桌面和手机上都合适（8 周 ≈ 2 个月，最多 9 列）。 */
          /* left:'center' 让日历在宽屏里居中，不会挤在左上角 */
          top:18, left:'center', right:'auto', bottom:46, cellSize:26,
          range:[data[0][0], data[data.length-1][0]],
          splitLine:{ show:false },
          itemStyle:{ color:'transparent', borderWidth:1, borderColor:'#eceef2' },
          yearLabel:{ show:false },
          dayLabel:{ firstDay:1, nameMap:'ZH', color:'#9aa0aa', fontSize:10 },
          monthLabel:{ nameMap:'ZH', color:'#6b7280', fontSize:11 }
        },
        series:[{ type:'heatmap', coordinateSystem:'calendar', data:data, itemStyle:{ borderRadius:2 } }]
      });
      ch.resize();
      return ch;
    },
    /* 内容漏斗：从选题到发布到变现 */
    funnel(container){
      if(!container) return;
      var d = SD();
      var topics = (d.topicPool||[]).length;
      var contents = (d.contents||[]);
      var drafted = contents.length;
      var published = contents.filter(function(c){ return c.status === 'published'; }).length;
      var viral = contents.filter(function(c){ return (c.views||0) >= 1000 || (c.likes||0) >= 100; }).length;
      var money = ((d.money && d.money.records) || []).length;

      var raw = [
        { name:'选题池', value: topics },
        { name:'写成内容', value: drafted },
        { name:'已发布', value: published },
        { name:'跑出数据', value: viral },
        { name:'产生收入', value: money }
      ];
      /* 漏斗必须单调不增，否则视觉上会倒挂，看起来像 bug */
      for(var i=1;i<raw.length;i++){ if(raw[i].value > raw[i-1].value) raw[i].value = raw[i-1].value; }

      if(!window.echarts){ funnelFallback(container, raw); return; }
      var oldCh = window.echarts.getInstanceByDom ? window.echarts.getInstanceByDom(container) : null;
      if(oldCh){ oldCh.dispose(); } else { container.innerHTML = ''; }
      var ch = window.echarts.init(container);
      ch.setOption({
        /* 末段颜色不能太浅，否则白字看不见 */
        color:['#e8452c','#ef6a52','#f28a74','#e59f8c','#c98874'],
        tooltip:{ trigger:'item', formatter:'{b}：{c}' },
        series:[{
          type:'funnel', left:'8%', right:'8%', top:12, bottom:14,
          minSize:'26%', maxSize:'100%', sort:'none', gap:2,
          label:{ show:true, position:'inside', color:'#fff', fontSize:12, fontWeight:600,
                  formatter:'{b} {c}', textBorderColor:'rgba(0,0,0,.18)', textBorderWidth:2 },
          itemStyle:{ borderColor:'#fff', borderWidth:1, borderRadius:4 },
          data: raw
        }]
      });
      ch.resize();
      return ch;
    }
  };

  /* ==========================================================================
   * ⑥ 存储看板（注入设置中心）
   * ========================================================================== */
  function fmtBytes(b){
    if(b == null) return '—';
    if(b < 1024) return b + ' B';
    if(b < 1024*1024) return (b/1024).toFixed(1) + ' KB';
    return (b/1024/1024).toFixed(2) + ' MB';
  }

  function storageCardHtml(){
    return ''
      + '<div class="card" id="cfStorageCard" style="margin-top:16px">'
      +   '<div class="card-title">💾 存储与性能</div>'
      +   '<div id="cfStorageBody" style="font-size:13px;color:var(--text2);line-height:1.9">正在检测…</div>'
      + '</div>';
  }

  function refreshStorageCard(){
    var box = document.getElementById('cfStorageBody');
    if(!box) return;
    UStore.usage().then(function(u){
      var d = SD();
      var assets = (d.assets||[]);
      var inlined = assets.filter(function(a){ return a.dataURL && a.type==='image'; }).length;
      var external = assets.filter(function(a){ return a.mediaId && !a.dataURL; }).length;
      var lsMB = (u.lsBytes/1024/1024);
      var ratio = u.quota ? Math.min(100, Math.round(u.lsBytes / (5*1024*1024) * 100)) : null;
      var danger = lsMB >= 3.6;
      var warn = lsMB >= 2.4;

      var barColor = danger ? 'var(--red)' : (warn ? 'var(--orange)' : 'var(--green)');
      var msg = danger
        ? '主数据已接近浏览器 5MB 上限，再存图就会写不进去。点下面「把图片搬到本地库」立刻腾出空间。'
        : warn
          ? '主数据占用偏高。图片建议搬到本地库，给文字数据留余量。'
          : '存储健康。图片原图都存在本地库里，主数据只留缩略图，不会顶到上限。';

      box.innerHTML = ''
        + '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px">'
        +   '<div class="cf-stat"><b>' + fmtBytes(u.lsBytes) + '</b><span>主数据（文字+缩略图）</span></div>'
        +   '<div class="cf-stat"><b>' + (u.idbBytes==null?'—':fmtBytes(u.idbBytes)) + '</b><span>本地图库（IndexedDB）</span></div>'
        +   '<div class="cf-stat"><b>' + assets.length + '</b><span>素材总数</span></div>'
        +   '<div class="cf-stat"><b>' + external + '/' + (external+inlined) + '</b><span>已外置 / 待搬家</span></div>'
        + '</div>'
        + (ratio!=null ? '<div class="cf-bar"><i style="width:'+Math.min(100,ratio)+'%;background:'+barColor+'"></i></div>'
                       + '<div style="font-size:11.5px;color:var(--text3);margin:4px 0 8px">主数据配额占用约 '+ratio+'%（上限 5 MB）</div>' : '')
        + '<div style="font-size:12.5px;color:'+(danger?'var(--red)':(warn?'var(--orange)':'var(--text2)'))+';line-height:1.7;margin-bottom:10px">'+msg+'</div>'
        + '<div style="display:flex;gap:8px;flex-wrap:wrap">'
        +   (inlined ? '<button class="btn btn-primary btn-sm" onclick="CFUpgrade.migrateAssets()">把 '+inlined+' 张图片搬到本地库</button>' : '')
        +   '<button class="btn btn-ghost btn-sm" onclick="CFUpgrade.refreshStorage()">重新检测</button>'
        +   '<button class="btn btn-ghost btn-sm" onclick="CFUpgrade.exportBackup()">导出完整备份</button>'
        + '</div>'
        + '<div style="font-size:11.5px;color:var(--text3);margin-top:10px;line-height:1.7">'
        +   '说明：主数据存在 localStorage（上限 5MB，这是浏览器定的）；图片原图存在 IndexedDB（上限约几百 MB）。'
        +   '两者都在你自己的设备上，不上传服务器。'
        + '</div>';
    });
  }

  /* 把现存的内嵌图片搬到 IDB（客户点按钮触发，绝不自动跑） */
  function migrateAssets(){
    var d = SD();
    var list = (d.assets||[]).filter(function(a){ return a.dataURL && a.type==='image'; });
    if(!list.length){ Toast('没有需要搬的图片'); return; }
    if(!UStore.available()){ Toast('这台浏览器不支持本地图库（IndexedDB）'); return; }
    Toast('正在搬 ' + list.length + ' 张，别关页面…');
    var done = 0, failed = 0;
    var seq = Promise.resolve();
    list.forEach(function(a){
      seq = seq.then(function(){ return demoteAsset(a); }).then(function(){ done++; }).catch(function(e){ failed++; LOG('migrate fail', e); });
    });
    seq.then(function(){
      /* 必须 flush：Store.save 是防抖的，立刻刷新看板会读到搬家前的旧体积，
       * 客户以为没生效，又点一遍。 */
      saveStore();
      try{ if(typeof Store !== 'undefined' && Store && Store.flush) Store.flush(); }catch(e){}
      Toast('搬完 ' + done + ' 张' + (failed ? ('，' + failed + ' 张失败') : '') + '。主数据已瘦身。');
      setTimeout(refreshStorageCard, 500);
      try{ if(typeof render==='function') render(); }catch(e){}
    });
  }

  function exportBackup(){
    try{
      if(typeof exportData === 'function'){ exportData(); return; }
      if(typeof psyExportAll === 'function'){ psyExportAll(); return; }
      var d = SD();
      Md.download('# 数据备份\n\n```json\n' + JSON.stringify(d, null, 2) + '\n```', 'CrazyFriday-备份-' + new Date().toISOString().slice(0,10));
    }catch(e){ Toast('导出失败：' + (e && e.message)); }
  }

  /* ==========================================================================
   * ⑥ 键盘快捷键
   * ========================================================================== */
  function bindKeys(){
    document.addEventListener('keydown', function(e){
      var meta = e.metaKey || e.ctrlKey;
      /* ⌘K / Ctrl+K 打开命令面板 */
      if(meta && (e.key === 'k' || e.key === 'K')){
        e.preventDefault();
        CmdK.toggle();
        return;
      }
      if(e.key === 'Escape' && CmdK.open){ e.preventDefault(); CmdK.close(); return; }
      /* "/" 快速搜索（不在输入框内时） */
      if(e.key === '/' && !CmdK.open){
        var t = e.target;
        var tag = (t && t.tagName || '').toLowerCase();
        if(tag !== 'input' && tag !== 'textarea' && !(t && t.isContentEditable)){
          e.preventDefault(); CmdK.show();
        }
      }
    }, false);
  }

  /* ==========================================================================
   * 渲染后钩子：把新能力挂到既有页面（不侵入既有 render 逻辑）
   * ========================================================================== */
  var _lastHooked = '';
  function afterRender(page){
    if(page === 'settings'){
      var content = document.getElementById('content');
      if(content && !document.getElementById('cfStorageCard')){
        content.insertAdjacentHTML('beforeend', storageCardHtml());
        refreshStorageCard();
      }
    }
    if(page === 'analytics'){
      hookAnalytics();
    }
  }

  function hookAnalytics(){
    var content = document.getElementById('content');
    if(!content) return;
    /* 每次都重建：renderAnalytics 会重置 content.innerHTML，
     * 旧 DOM 被清掉后 echarts 实例已失效，留着只会画不出图。 */
    var old = document.getElementById('cfInsightWrap');
    if(old) old.remove();
    var wrap = document.createElement('div');
    wrap.id = 'cfInsightWrap';
    wrap.innerHTML = ''
      + '<div class="card" style="margin-top:16px">'
      +   '<div class="card-title">🗓 发布热力图<span style="float:right;font-size:11px;font-weight:500;color:var(--text3)">近 8 周 · 颜色越深当天发得越多</span></div>'
      +   '<div id="cfHeatmap" style="width:100%;height:250px"></div>'
      +   '<div style="font-size:12px;color:var(--text3);line-height:1.7;margin-top:6px" id="cfHeatTip"></div>'
      + '</div>'
      + '<div class="card" style="margin-top:16px">'
      +   '<div class="card-title">🔻 内容漏斗<span style="float:right;font-size:11px;font-weight:500;color:var(--text3)">选题 → 内容 → 发布 → 数据 → 收入</span></div>'
      +   '<div id="cfFunnel" style="width:100%;height:230px"></div>'
      +   '<div style="font-size:12px;color:var(--text3);line-height:1.7;margin-top:6px" id="cfFunnelTip"></div>'
      + '</div>';
    content.appendChild(wrap);

    var draw = function(){
      try{
        Insight.heatmap(document.getElementById('cfHeatmap'));
        Insight.funnel(document.getElementById('cfFunnel'));
        var d = SD();
        var days = {};
        (d.contents||[]).forEach(function(c){ var k=String(c.date||c.createdAt||'').slice(0,10); if(k) days[k]=1; });
        (d.schedule||[]).forEach(function(s){ if(s.done||s.status==='done'||s.published){ var k=String(s.date||'').slice(0,10); if(k) days[k]=1; } });
        var n = Object.keys(days).length;
        var tip = document.getElementById('cfHeatTip');
        if(tip) tip.textContent = n
          ? '你已经在 ' + n + ' 天发过内容。看空白格最多的是星期几 —— 那天就是可以补上的位置。'
          : '还没有发布记录。先把已发内容补进内容库，热力图才反映真实节奏。';
        var ft = document.getElementById('cfFunnelTip');
        var pub = (d.contents||[]).filter(function(c){return c.status==='published';}).length;
        var top = (d.topicPool||[]).length;
        if(ft) ft.textContent = (!top && !pub)
          ? '漏斗需要真实数据。选题池和内容库有记录后，这里会显示你每一步漏了多少。'
          : ('选题池 ' + top + ' → 已发布 ' + pub + '。' + (top > pub*2 ? '积压偏多，先清库存再找新选题。' : '转化正常，保持节奏。'));
      }catch(e){ LOG('insight fail', e); }
    };

    setTimeout(draw, 260);
    /* echarts 是按需加载的（335KB，首屏不下载）：先出降级图，
     * 等它到货再重画成专业图表。用户任何时刻都不会看到空白框。 */
    if(!window.echarts){
      try{
        if(typeof loadECharts === 'function') loadECharts(function(){ setTimeout(draw, 80); });
      }catch(e){ LOG('echarts lazy fail', e); }
    }
  }

  /* 包装 render：不改变任何既有行为，只在之后补挂载 */
  function wrapRender(){
    if(typeof window.render !== 'function' || window.__cfRenderWrapped) return;
    var orig = window.render;
    window.render = function(){
      var r = orig.apply(this, arguments);
      try{
        var page = currentPageOf();
        if(page !== _lastHooked){ _lastHooked = page; }
        afterRender(page);
      }catch(e){ LOG('afterRender fail', e); }
      return r;
    };
    window.__cfRenderWrapped = true;
  }
  function currentPageOf(){
    try{
      var el = document.querySelector('.nav-item.active');
      if(el && el.dataset && el.dataset.page) return el.dataset.page;
      var t = document.getElementById('topbarTitle');
      if(t){
        var map = { '工作台首页':'dashboard','功能地图':'features','图文发布':'publish','选题雷达':'topics','今日热门':'trending','爆款拆解':'viral','AI创作中心':'create','发布计划':'schedule','数据复盘':'analytics','素材管理':'assets','账号诊断':'diagnosis','对标账号':'benchmark','达人库':'creators','运营工具箱':'toolbox','灵感笔记':'ideas','变现管理':'money','一人公司变现中心':'opc','变现热点推送':'hotpush','前沿 AI 能力':'aifront','内容库':'library','灵感收藏夹':'favorites','会员中心':'membership','设置中心':'settings','帮助与常见问题':'help' };
        if(map[t.textContent.trim()]) return map[t.textContent.trim()];
      }
    }catch(e){}
    return '';
  }

  /* ==========================================================================
   * 启动
   * ========================================================================== */
  function boot(){
    bindKeys();
    wrapRender();
    /* 直接打开 ?page=analytics 或刷新设置页时，app.js 的 render 已经在
     * 本文件加载前跑完了，wrapRender 包不到那一次 —— 卡片就不会挂。
     * 这里补一次当前页的 afterRender（延迟 400ms 等 app.js 收尾 + 布局稳定）。 */
    setTimeout(function(){
      try{ afterRender(currentPageOf()); }catch(e){ LOG('boot afterRender fail', e); }
    }, 400);
    /* 命令面板的 DOM 延迟到首次使用时再建，首屏零成本 */
    LOG('ready, idb=' + UStore.available());
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* 对外 API */
  window.CFUpgrade = {
    UStore: UStore, ImgKit: ImgKit, CmdK: CmdK, Md: Md, Insight: Insight,
    demoteAsset: demoteAsset, assetSrc: assetSrc, assetThumb: assetThumb,
    migrateAssets: migrateAssets, refreshStorage: refreshStorageCard,
    exportBackup: exportBackup,
    markdown: function(t){ return Md.render(t); }
  };
})();
