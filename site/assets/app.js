/* ============================================================
   Crazy Friday — shell / interactions
   ============================================================ */
const $  = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

function brandHTML(){
  return `<a class="brand" href="index.html" aria-label="Crazy Friday 首页">
    <span class="brand-txt">Crazy Friday<span class="dot">.</span></span>
    <span class="brand-mini" aria-hidden="true"></span>
  </a>`;
}

/* ---------------- SIDEBAR ---------------- */
function renderSidebar(){
  const host = $('#sidebar'); if(!host) return;
  const page = document.body.dataset.page || 'home';

  const row = (n) => {
    const on = n.id === page ? ' on' : '';
    const tag = n.tag ? `<span class="tag ${n.tag==='每日发现'?'ai':''}">${n.tag}</span>` : '';
    const chev = n.sub ? `<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m9.5 6.5 5 5.5-5 5.5"/></svg>` : '';
    const subs = n.sub ? `<div class="nav-sub" id="sub-${n.id}">${n.sub.map(s=>
        `<a class="nav-item sub" href="${s.route}"><span class="lbl">${s.label}</span></a>`).join('')}</div>` : '';
    return `<a class="nav-item${on}" href="${n.route}" data-nav="${n.id}" title="${n.label}">
      ${ic(n.icon)}<span class="lbl">${n.label}</span>${tag}${chev}
    </a>${subs}`;
  };

  const g = (k) => NAV.filter(n => n.group === k && n.id !== 'new').map(row).join('');

  host.innerHTML = `
    <div class="side-top">
      ${brandHTML()}
      <button class="icon-btn collapse" id="sideCollapse" aria-label="收起侧栏" style="margin-left:auto">
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="4.4" width="17.6" height="15.2" rx="2"/><path d="M9.4 4.6v14.8"/></svg>
      </button>
    </div>
    <button class="side-new" id="sideNew">${ic('plus','plus')}<span>新建任务</span></button>
    <div class="side-scroll">
      <div class="nav-group">${g('top')}</div>
      <div class="nav-group"><div class="nav-cap">创造与发现</div>${g('create')}</div>
      <div class="nav-group"><div class="nav-cap">合作与经营</div>${g('biz')}</div>
    </div>
    <div class="side-foot">
      <a class="foot-row" href="module.html?m=billing" title="积分与账单">${ic('card')}<span class="lbl">积分与账单</span><span class="num">2,480</span></a>
      <a class="foot-row" href="module.html?m=notifications" title="消息通知">${ic('bell')}<span class="lbl">消息通知</span><span class="num">3</span></a>
      <div class="foot-user">
        <div class="foot-row" title="个人与设置">
          <span class="avatar">时</span><span class="lbl">时铭</span>
          <span style="color:var(--ink-4);display:grid;place-items:center">${ic('settings')}</span>
        </div>
      </div>
    </div>`;

  // 折叠
  const collapse = $('#sideCollapse');
  collapse && collapse.addEventListener('click', () => {
    document.body.classList.toggle('side-min');
    localStorage.setItem('cf_side_min', document.body.classList.contains('side-min') ? '1' : '0');
  });
  if (localStorage.getItem('cf_side_min') === '1' && window.innerWidth > 820) {
    document.body.classList.add('side-min');
  }
  // 新建任务
  $('#sideNew') && $('#sideNew').addEventListener('click', () => { location.href = 'index.html#composer'; });
  // Store 子菜单
  $$('.nav-item .chev').forEach(c => {
    c.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const wrap = c.closest('.nav-item');
      const id = wrap.dataset.nav;
      const sub = $('#sub-' + id);
      wrap.classList.toggle('open');
      sub && sub.classList.toggle('open');
    });
  });
}

/* ---------------- TOPBAR ---------------- */
function renderTopbar(){
  const host = $('#topbar'); if(!host) return;
  host.innerHTML = `
    <button class="icon-btn hamburger" id="drawerBtn" aria-label="打开菜单">${ic('menu')}</button>
    <button class="ws-switch" id="wsSwitch">
      ${ic('grid','ico')}<span>个人空间</span>
      <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="color:var(--ink-3)"><path d="m6.5 9.5 5.5 5 5.5-5"/></svg>
    </button>
    <div class="top-right">
      <button class="top-search" id="cmdBtn" aria-label="全局搜索">${ic('search')}<span>搜索</span><kbd>⌘K</kbd></button>
      ${TOP_LINKS.map(l => `<a class="top-link ${l.label==='企业服务'?'hide-m':''}" href="${l.route}">${l.label}</a>`).join('')}
      <button class="btn-upgrade" id="upgradeBtn">升级方案</button>
    </div>`;

  $('#drawerBtn') && $('#drawerBtn').addEventListener('click', () => document.body.classList.add('drawer-open'));
  $('#wsSwitch') && $('#wsSwitch').addEventListener('click', () =>
    toast('工作空间切换：个人空间 / 团队空间（后端接入后生效）', 'info'));
  $('#cmdBtn') && $('#cmdBtn').addEventListener('click', () => window.__openPalette && window.__openPalette());
  $('#upgradeBtn') && $('#upgradeBtn').addEventListener('click', () =>
    toast('升级方案：积分套餐详情在「积分与账单」中查看', 'info'));
}

/* ---------------- DRAWER MASK ---------------- */
function mountDrawerMask(){
  if ($('#drawerMask')) return;
  const m = document.createElement('div');
  m.className = 'drawer-mask'; m.id = 'drawerMask';
  m.addEventListener('click', () => document.body.classList.remove('drawer-open'));
  document.body.appendChild(m);
}

/* ---------------- TOAST ---------------- */
function toast(msg, kind){
  let w = $('#toastWrap');
  if(!w){ w = document.createElement('div'); w.id='toastWrap'; w.className='toast-wrap'; document.body.appendChild(w); }
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = (kind==='ok' ? ic('check') : ic('info')) + `<span>${msg}</span>`;
  w.appendChild(t);
  setTimeout(() => { t.style.opacity='0'; t.style.transform='translateY(6px)'; t.style.transition='.25s'; }, 2600);
  setTimeout(() => t.remove(), 2950);
}

/* ---------------- COMMAND PALETTE ---------------- */
function mountPalette(){
  const mask = document.createElement('div');
  mask.className = 'palette-mask'; mask.id = 'paletteMask';
  mask.innerHTML = `<div class="palette" role="dialog" aria-modal="true" aria-label="全局搜索">
    <div class="pin">${ic('search','ico')}<input id="paletteInput" placeholder="搜索页面、产品或操作…" autocomplete="off"><span class="tag">ESC</span></div>
    <div class="res" id="paletteRes"></div>
  </div>`;
  document.body.appendChild(mask);

  const input = $('#paletteInput', mask);
  const res = $('#paletteRes', mask);

  function draw(q){
    const kw = (q||'').trim().toLowerCase();
    const navHits = NAV.filter(n => !kw || n.label.toLowerCase().includes(kw))
      .slice(0,6).map(n => ({t:n.label, d:'页面', icon:n.icon, route:n.route}));
    const pHits = PRODUCTS.filter(p => !kw || (p.name+p.one).toLowerCase().includes(kw))
      .slice(0,5).map(p => ({t:p.name, d:'产品', icon:'store', route:'product.html?slug='+p.slug}));
    const aHits = CMD_ACTIONS.filter(a => !kw || (a.t+a.d).toLowerCase().includes(kw))
      .slice(0,5).map(a => ({t:a.t, d:a.d, icon:a.icon, route:a.route}));
    const groups = [['页面',navHits],['产品',pHits],['操作',aHits]].filter(g => g[1].length);
    res.innerHTML = groups.length ? groups.map(([g, arr]) =>
      `<div class="grp">${g}</div>` + arr.map((a,i) =>
        `<a class="pitem" href="${a.route}">${ic(a.icon)}<span>${a.t}</span><span class="kbd">${g}</span></a>`).join('')
    ).join('') : `<div class="grp">没有匹配结果</div><div style="padding:10px 12px;font-size:12px;color:var(--ink-3)">换个关键词，或直接回车用输入的内容新建任务</div>`;
  }
  function open(){ mask.classList.add('open'); input.value=''; draw(''); setTimeout(()=>input.focus(),20); }
  function close(){ mask.classList.remove('open'); }

  input.addEventListener('input', e => draw(e.target.value));
  input.addEventListener('keydown', e => {
    if(e.key === 'Enter'){
      const first = $('.pitem', res);
      if(first) first.click();
      else if(input.value.trim()) location.href = 'index.html?q='+encodeURIComponent(input.value.trim());
    }
    if(e.key === 'Escape') close();
  });
  mask.addEventListener('click', e => { if(e.target === mask) close(); });
  document.addEventListener('keydown', e => {
    if((e.metaKey||e.ctrlKey) && e.key.toLowerCase() === 'k'){ e.preventDefault(); mask.classList.contains('open') ? close() : open(); }
    if(e.key === 'Escape') close();
  });
  window.__openPalette = open;
}

/* ---------------- 通用：产品卡 ---------------- */
function productCard(p){
  const act = p.integration === 'external' ? '访问官网' : p.integration === 'service' ? '咨询' : (p.status==='live'?'立即使用':'体验内测');
  const own = p.ownership === 'official' ? '<span class="tag green" style="height:20px">自营</span>' : '';
  const st = p.status === 'beta' ? '<span class="tag" style="height:20px">内测</span>' :
             p.status === 'planned' ? '<span class="tag warn" style="height:20px">筹备</span>' : '';
  return `<a class="pcard" href="product.html?slug=${p.slug}">
    <div class="top">
      <span class="pico" style="background:${p.color}">${p.mark}</span>
      <div style="min-width:0;flex:1">
        <h3>${p.name}</h3>
        <p class="one">${p.one}</p>
      </div>
    </div>
    <div class="tags">
      ${p.tags.slice(0,3).map(t=>`<span class="tag">${t}</span>`).join('')}
      ${own}${st}
    </div>
    <div class="bottom">
      <span>${p.integration==='external'?'站外':p.integration==='service'?'服务':'原生'}</span>
      <span style="color:var(--ink-4)">·</span>
      <span>${p.price}</span>
      <span class="act">${act} →</span>
    </div>
  </a>`;
}

/* ---------------- REVEAL ---------------- */
function mountReveal(){
  const els = $$('[data-reveal]');
  if(!els.length) return;
  const show = (e) => e.classList.add('in');
  // 首屏内的直接显示，避免一进来就是空白
  els.forEach(e => { if(e.getBoundingClientRect().top < window.innerHeight - 20) show(e); });
  if(!('IntersectionObserver' in window)){ els.forEach(show); return; }
  const io = new IntersectionObserver((entries) => {
    entries.forEach(en => { if(en.isIntersecting){ show(en.target); io.unobserve(en.target); } });
  }, {rootMargin:'0px 0px 120px 0px'});
  els.forEach(e => { if(!e.classList.contains('in')) io.observe(e); });
  // 兜底：任何异常情况下 2.5 秒后全部显示
  setTimeout(() => els.forEach(show), 2500);
}

/* ---------------- INIT ---------------- */
document.addEventListener('DOMContentLoaded', () => {
  renderSidebar();
  renderTopbar();
  mountDrawerMask();
  mountPalette();
  mountReveal();
  if($('#composer') || document.body.dataset.page==='home'){
    const hash = location.hash;
    if(hash === '#composer'){ const t = $('#composerInput'); t && setTimeout(()=>t.focus(), 300); }
  }
});
