/* ==========================================================================
   V7.3 蒲公英商单中心（js/pgy.js）
   --------------------------------------------------------------------------
   为什么要做这一页：
   竞品后台里挂了个「蒲公英」入口，点进去是几张截图 + 一段说明文字 ——
   看着像打通了官方平台，其实什么也没连。客户一用就知道是壳。

   蒲公英（pgy.xiaohongshu.com）是小红书官方**唯一**的商单平台，
   没有对第三方开放任何 API —— 所以任何声称"自动同步蒲公英订单"的产品，
   要么是让客户交账号密码（有封号风险），要么是编数据。
   这两条我们都不做。

   这一页能真做的事：
     ① 资格自检：把 4 个硬门槛一条条对照客户自己的真实数据算，
        缺哪条、怎么补，说清楚。不达标就明说"现在进不去"。
     ② 报价测算：粉丝 × 单价系数 × 互动率系数 × 垂类系数，
        给出图文/视频/合集三档区间，扣掉平台 10% 服务费后给实收。
        所有系数和来源写在页面上，客户能自己复核。
     ③ 商单台账：从洽谈到结款的 7 个节点，谁卡在哪一眼看到；
        逾期未结款飘红；结款后自动进「变现管理」，营收直接进驾驶舱。
     ④ Brief 工作台：把品牌方发来的需求贴进来，拆出卖点/禁忌/档期，
        再一键送进「技能中心 · 笔记成稿」，写稿时 Brief 已经在上下文里。
     ⑤ 半自动入库：蒲公英后台的订单列表用 Ctrl+A 复制过来，
        这里解析成台账（不碰账号密码，不做伪造接口）。

   纯新增文件，不改 app.js 任何现有逻辑（走 SkillPages 扩展点）。
   ========================================================================== */
(function(){
'use strict';

var $  = function(s, r){ return (r||document).querySelector(s); };
var $$ = function(s, r){ return Array.prototype.slice.call((r||document).querySelectorAll(s)); };
function esc(s){
  return String(s==null?'':s).replace(/[&<>"']/g, function(c){
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
  });
}
function num(n){ n = Number(n); return isNaN(n) ? 0 : n; }
function nf(n){
  n = num(n);
  if(Math.abs(n) >= 10000) return (n/10000).toFixed(1).replace(/\.0$/,'') + '万';
  return n.toLocaleString('zh-CN');
}
function money(n){
  n = Math.round(num(n));
  return '¥' + n.toLocaleString('zh-CN');
}
function today(){
  var d = new Date();
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function daysAgo(n){
  var d = new Date(); d.setDate(d.getDate()-n);
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function daysBetween(a, b){
  if(!a || !b) return 0;
  var t1 = new Date(String(a).slice(0,10)+'T00:00:00').getTime();
  var t2 = new Date(String(b).slice(0,10)+'T00:00:00').getTime();
  if(isNaN(t1) || isNaN(t2)) return 0;
  return Math.round((t2-t1)/86400000);
}
function uid(p){ return (p||'pg') + Date.now().toString(36) + Math.random().toString(36).slice(2,6); }

/* Store 是 app.js 里的 const，不挂 window —— 必须用 typeof 判断，
   写 window.Store 会永远拿到 undefined，整页静默空态。（这个坑踩过一次） */
function store(){
  try{ if(typeof Store !== 'undefined' && Store && Store.data) return Store.data; }catch(e){}
  return null;
}
function save(){ try{ if(typeof Store !== 'undefined' && Store) Store.save(); }catch(e){} }
function toast(t){ try{ Toast(t); }catch(e){ console.log(t); } }

/* ==========================================================================
   一、蒲公英的平台事实（写死在代码里，来源写在页面上，客户能自己核）
   --------------------------------------------------------------------------
   这些数字会变。所以每一条都在 UI 上标了"平台规则可能调整，以官方为准"，
   并且做成 CONFIG 常量，改一处全站生效 —— 不做成散落在模板里的魔法数字。
   ========================================================================== */
var RULE = {
  fanGate: 1000,            // 主流口径：粉丝 ≥ 1000
  fanGateLow: 500,          // 美妆/家居/母婴/穿搭等垂类可申请人工复核，最低 500
  postGate: 10,             // 近 30 天原创笔记 ≥ 10 篇
  serviceFee: 0.10,         // 平台服务费 10%
  settleDays: 7,            // 定制合作：发布后 7 天自动结算
  unitLow: 0.10,            // 图文报价 ≈ 粉丝 × 0.10 ~ 0.30 元
  unitHigh: 0.30,
  portal: 'https://pgy.xiaohongshu.com',
  entry: '我 → 创作中心 → 博主合作 → 立即入驻（仅 App 端可提交）'
};
/* 垂类溢价：转化越强、品牌越愿意付，报价系数越高 */
var CAT_FACTOR = [
  { k:['知识','课','教育','培训','咨询'], name:'知识付费 / 教育', f:1.25 },
  { k:['职场','成长','副业','创业','一人公司'], name:'职场 / 成长', f:1.15 },
  { k:['健身','减脂','运动','瑜伽'], name:'健身', f:1.20 },
  { k:['美妆','护肤','彩妆','个护'], name:'美妆个护', f:1.15 },
  { k:['母婴','育儿','亲子'], name:'母婴', f:1.15 },
  { k:['家居','家装','收纳'], name:'家居', f:1.10 },
  { k:['穿搭','服饰','时尚','ootd'], name:'穿搭', f:1.05 },
  { k:['数码','科技','手机','电脑'], name:'数码', f:1.10 },
  { k:['美食','烘焙','探店'], name:'美食', f:0.95 },
  { k:['旅行','旅游','户外'], name:'旅行', f:1.00 },
  { k:['宠物','猫','狗'], name:'宠物', f:1.00 }
];
/* 互动率基准（近 30 天互动 / 曝光）。用于判断"你的互动算好还是差"。 */
var ENG_BASE = { good: 5.0, normal: 3.0, low: 1.5 };

var FORM = ['图文','视频','合集','探店','直播'];
var FORM_MUL = { '图文':1.0, '视频':1.6, '合集':2.0, '探店':1.3, '直播':2.5 };
var STEPS = [
  { k:'talk',      n:'洽谈中',   c:'#a8a8ad' },
  { k:'brief',     n:'已收 Brief', c:'#0a84ff' },
  { k:'making',    n:'创作中',   c:'#ff9500' },
  { k:'submitted', n:'已交稿',   c:'#bf5af2' },
  { k:'posted',    n:'已发布',   c:'#34c759' },
  { k:'paid',      n:'已结款',   c:'#1a1a1a' },
  { k:'rejected',  n:'被退回',   c:'#ff2442' }
];
function stepOf(k){
  for(var i=0;i<STEPS.length;i++) if(STEPS[i].k === k) return STEPS[i];
  return STEPS[0];
}
function stepIdx(k){
  for(var i=0;i<STEPS.length;i++) if(STEPS[i].k === k) return i;
  return 0;
}

/* ==========================================================================
   二、数据
   ========================================================================== */
function data(create){
  var d = store();
  if(!d) return null;
  if(!d.pgy || typeof d.pgy !== 'object'){
    if(!create) return { gate:{}, orders:[], briefs:[], quote:null, drafts:[] };
    d.pgy = { gate:{}, orders:[], briefs:[], quote:null, drafts:[] };
  }
  var p = d.pgy;
  if(!p.gate || typeof p.gate !== 'object') p.gate = {};
  if(!Array.isArray(p.orders)) p.orders = [];
  if(!Array.isArray(p.briefs)) p.briefs = [];
  if(!p.drafts) p.drafts = [];
  return p;
}

/* ---------- 资格自检：能拿到的数据全部自动算，拿不到的才让人勾 ---------- */
function gateInfo(){
  var d = store() || {};
  var p = data(false) || { gate:{} };
  var g = p.gate || {};
  var fansTotal = num((d.analytics && d.analytics.overview && d.analytics.overview.fans))
                || num(d.fans && d.fans.total) || 0;

  /* 近 30 天原创发布数：内容库里 status=published 且日期在 30 天内 */
  var since = daysAgo(30);
  var contents = Array.isArray(d.contents) ? d.contents : [];
  var posts30 = contents.filter(function(c){
    if(!c) return false;
    var st = String(c.status||'');
    if(st !== 'published' && st !== '已发布') return false;
    var dt = String(c.date || c.publishedAt || '').slice(0,10);
    return dt && dt >= since;
  }).length;

  var trackName = (d.userProfile && d.userProfile.accountType) || '';
  var freeCat = /美妆|护肤|彩妆|家居|家装|母婴|育儿|穿搭|时尚|收纳/.test(trackName);

  var items = [
    { k:'fans', name:'粉丝 ≥ ' + RULE.fanGate,
      ok: fansTotal >= RULE.fanGate,
      soft: fansTotal < RULE.fanGate && fansTotal >= RULE.fanGateLow && freeCat,
      have: fansTotal ? nf(fansTotal) + ' 粉' : '还没录',
      /* 一个数都没有时别硬算"还差 1000 粉" —— 那不是诊断，是吓人。
         先指向"去把数录进来"这条最省事的动作。 */
      fix: !fansTotal
        ? '本地还没有你的粉丝数。去「数据复盘」录入一次（或驾驶舱建档），这里会自动识别'
        : fansTotal < RULE.fanGateLow
          ? ('还差 ' + (RULE.fanGateLow - fansTotal) + ' 粉到垂类人工复核线（' + RULE.fanGateLow + '），差 ' + Math.max(0, RULE.fanGate - fansTotal) + ' 到常规线')
          : (freeCat ? '差一点点。美妆/家居/母婴/穿搭这类垂类可以申请人工复核，最低放宽到 500' : '还差 ' + (RULE.fanGate - fansTotal) + ' 粉'),
      act: fansTotal ? 'fan' : 'data',
      note: '够 1000 就能走常规审核' + (freeCat ? '；你这个垂类还有 500 粉的人工复核通道' : ''),
      auto: true },
    { k:'verify', name:'实名认证 + 年满 18',
      ok: !!g.verified,
      have: g.verified ? '已确认' : '待确认',
      fix: 'App 里实名过一次就行；身份证姓名要和银行卡一致，否则结算会卡',
      note: '实名信息与银行卡一致，否则结款会卡在提现',
      act: 'gate', auto: false },
    { k:'pro', name:'升级个人专业号',
      ok: !!g.pro,
      have: g.pro ? '已升级' : '待确认',
      fix: '企业专业号不能接别的品牌商单，必须是个人专业号 —— 这条是硬限制',
      note: '个人专业号，可以接商单',
      act: 'gate', auto: false },
    { k:'posts', name:'近 30 天原创 ≥ ' + RULE.postGate + ' 篇',
      ok: posts30 >= RULE.postGate || !!g.postsOk,
      have: g.postsOk && posts30 < RULE.postGate
        ? '内容库记了 ' + posts30 + ' 篇，实际已确认达标'
        : (posts30 ? posts30 + ' 篇' : '内容库没记录'),
      /* 内容库是"你想写的稿"，不等于"你真发了多少"。客户不一定会把发过的都记进来，
         所以这里必须允许手动确认 —— 否则明明达标也被判死。 */
      fix: posts30 >= RULE.postGate ? ''
        : (g.postsOk ? '已手动确认达标'
          : (posts30 ? '还差 ' + (RULE.postGate - posts30) + ' 篇' : '内容库里没有近 30 天已发布的笔记')
            + '。把发过的笔记记进「内容库」，或者确实发够了就直接点右边确认'),
      act: g.postsOk ? 'post_undo' : 'post',
      note: posts30 >= RULE.postGate ? '近 30 天更新稳定，接单权重会更高' : '你已手动确认实际发布数达标',
      auto: true },
    { k:'clean', name:'近 30 天无违规 / 无处罚',
      ok: !!g.clean,
      have: g.clean ? '干净' : '待确认',
      fix: '有一次社区处罚，审核基本过不了。先去「账号诊断」扫一遍红线',
      note: '没有处罚记录',
      act: 'gate', auto: false }
  ];
  var hardNo = items.filter(function(x){ return !x.ok && !x.soft; }).length;
  var pass = hardNo === 0 && items.every(function(x){ return x.ok; });

  return {
    fansTotal: fansTotal, posts30: posts30, freeCat: freeCat, trackName: trackName,
    items: items, pass: pass, hardNo: hardNo,
    doneN: items.filter(function(x){ return x.ok; }).length,
    softN: items.filter(function(x){ return !x.ok && x.soft; }).length
  };
}

/* ---------- 互动率：优先 30 天明细，其次录入的概览 ---------- */
function engRate(){
  var d = store() || {};
  var an = d.analytics || {};
  var days30 = Array.isArray(an.days30) ? an.days30.filter(function(x){ return x && x.date; }) : [];
  if(days30.length >= 3){
    var v=0,i=0;
    days30.forEach(function(x){ v += num(x.views); i += num(x.likes)+num(x.collects)+num(x.comments); });
    if(v>0) return +(i/v*100).toFixed(2);
  }
  var ov = an.overview || {};
  if(num(ov.views7d) > 0){
    var inter = num(ov.likes7d)+num(ov.collects7d)+num(ov.comments7d);
    return +(inter/num(ov.views7d)*100).toFixed(2);
  }
  var base = (d.cockpit && d.cockpit.baseline) || null;
  if(base && num(base.views) > 0){
    var it = num(base.likes)+num(base.collects)+num(base.comments);
    return +(it/num(base.views)*100).toFixed(2);
  }
  return 0;
}
function catFactor(){
  var d = store() || {};
  var t = String((d.userProfile && d.userProfile.accountType) || '');
  if(!t) return { name:'未设置赛道', f:1.0 };
  for(var i=0;i<CAT_FACTOR.length;i++){
    for(var j=0;j<CAT_FACTOR[i].k.length;j++){
      if(t.indexOf(CAT_FACTOR[i].k[j]) >= 0) return { name:CAT_FACTOR[i].name, f:CAT_FACTOR[i].f };
    }
  }
  return { name:t, f:1.0 };
}
/* 报价测算：粉丝 × 单价 × 互动系数 × 垂类系数 */
function quoteCalc(){
  var g = gateInfo();
  var fans = g.fansTotal;
  var er = engRate();
  var cat = catFactor();
  var engF = 1.0, engTag = '没数据，按中性算';
  if(er > 0){
    if(er >= ENG_BASE.good){ engF = 1.20; engTag = '互动 ' + er + '%，高于基准 ' + ENG_BASE.good + '%，可以往上要'; }
    else if(er >= ENG_BASE.normal){ engF = 1.05; engTag = '互动 ' + er + '%，在正常区间'; }
    else if(er >= ENG_BASE.low){ engF = 0.92; engTag = '互动 ' + er + '%，偏低，先别报高'; }
    else { engF = 0.80; engTag = '互动 ' + er + '%，明显偏低，报高会被拒'; }
  }
  var unit = RULE.unitLow * engF * cat.f;
  var unit2 = RULE.unitHigh * engF * cat.f;
  var out = { fans:fans, er:er, engF:engF, engTag:engTag, cat:cat, unit:unit, unit2:unit2, tiers:[] };
  ['图文','视频','合集','探店'].forEach(function(fm){
    var mul = FORM_MUL[fm] || 1;
    var lo = Math.max(50, Math.round(fans * unit * mul / 50) * 50);
    var hi = Math.max(lo + 50, Math.round(fans * unit2 * mul / 50) * 50);
    out.tiers.push({ form:fm, lo:lo, hi:hi, netLo:Math.round(lo*(1-RULE.serviceFee)), netHi:Math.round(hi*(1-RULE.serviceFee)) });
  });
  return out;
}

/* ==========================================================================
   三、渲染
   ========================================================================== */
var uiTab = 'gate';

function renderPage(){
  var box = $('#content');
  if(!box) return;
  var g = gateInfo();
  var p = data(true);

  var body = uiTab === 'orders' ? viewOrders(g)
           : uiTab === 'brief'  ? viewBrief(g)
           : viewGate(g);

  box.innerHTML = ''
  + '<div class="section-head pg-head"><h2>🤝 蒲公英商单中心</h2>'
  +   '<div class="section-actions">'
  +     '<button class="btn btn-ghost btn-sm" onclick="CFPgy.refresh()">↻ 重算资格</button>'
  +     '<button class="btn btn-ghost btn-sm" onclick="CFPgy.goPortal()">官方后台 ↗</button>'
  +   '</div>'
  + '</div>'
  + '<div class="pg-tabs">'
  +   tabBtn('gate',  '① 接单资格与报价', g)
  +   tabBtn('orders','② 商单台账', p.orders.length)
  +   tabBtn('brief', '③ Brief 工作台', p.briefs.length)
  + '</div>'
  + body
  + '<div class="pg-foot">蒲公英是小红书官方唯一的商单平台，没有对第三方开放 API。'
  + '本页的数据全部来自你自己录入和内容库统计，<b>不会、也做不到</b>替你登录官方后台 —— '
  + '任何要你交账号密码的"自动同步"都有封号风险。平台规则随时调整，最终以官方后台为准。</div>';

  $$('.pg-tab').forEach(function(el){
    el.onclick = function(){ uiTab = el.dataset.tab; renderPage(); };
  });
}
function tabBtn(k, label, badge){
  var b = '';
  if(typeof badge === 'number' && badge > 0) b = '<i class="pg-tab-n">' + badge + '</i>';
  return '<span class="pg-tab' + (uiTab===k?' on':'') + '" data-tab="' + k + '">' + label + b + '</span>';
}

function card(cls, title, sub, body){
  return '<div class="pg-card pg-card--' + cls + '">'
    + '<div class="pg-card-hd"><b>' + title + '</b>'
    +   (sub ? '<span class="pg-card-sub">' + sub + '</span>' : '') + '</div>'
    + '<div class="pg-card-bd">' + body + '</div></div>';
}

/* ---------- Tab 1：资格与报价 ---------- */
function viewGate(g){
  var q = quoteCalc();
  var head = g.pass
    ? '<div class="pg-verdict pg-verdict--ok">✅ 5 个门槛全过了，可以去 App 申请入驻'
      + '<span>入口：' + esc(RULE.entry) + '。审核一般 1–3 个工作日，结果走站内信。</span></div>'
    : (g.hardNo === 0
      ? '<div class="pg-verdict pg-verdict--soft">≈ 常规门槛没全过，但你的垂类可以走人工复核'
        + '<span>粉丝差一点点的话，提交时附上垂类内容证明（近 30 天高互动的 3 篇），有一定概率放行。'
        + '别指望它，但值得试一次。</span></div>'
      : '<div class="pg-verdict pg-verdict--no">⛔ 现在还进不去，差 ' + g.hardNo + ' 项'
        + '<span>下面标红的补完再申请，否则初审就退 —— 退过一次，下次审核会更慢。</span></div>');

  var gates = g.items.map(function(it){
    var st = it.ok ? 'ok' : (it.soft ? 'soft' : 'no');
    var mark = it.ok ? '✓' : (it.soft ? '≈' : '✕');
    /* 按钮只在"没达标"时出现 —— 打勾的行还挂个「怎么涨」会让人以为没达标 */
    var actBtn = '';
    if(it.ok){
      if(it.act === 'post_undo') actBtn = '<button class="pg-mini" onclick="CFPgy.toggleGate(\'posts\')">改回未达</button>';
    }
    else if(it.act === 'data') actBtn = '<button class="pg-mini" onclick="CFPgy.goPage(\'analytics\')">去录数据</button>';
    else if(it.act === 'fan') actBtn = '<button class="pg-mini" onclick="CFPgy.actFan()">怎么涨</button>';
    else if(it.act === 'post') actBtn = '<button class="pg-mini" onclick="CFPgy.goPage(\'library\')">记笔记</button>'
      + '<button class="pg-mini" onclick="CFPgy.toggleGate(\'posts\')">我发够了</button>';
    else if(it.act === 'gate') actBtn = '<button class="pg-mini" onclick="CFPgy.toggleGate(\'' + it.k + '\')">我确认已满足</button>';
    return '<div class="pg-gate pg-gate--' + st + '">'
      + '<span class="pg-gate-mk">' + mark + '</span>'
      + '<div class="pg-gate-main"><b>' + esc(it.name) + '</b>'
      +   '<span class="pg-gate-have">当前：' + esc(it.have) + '</span>'
      +   (it.ok ? (it.note ? '<span class="pg-gate-note">' + esc(it.note) + '</span>' : '')
                : (it.fix ? '<span class="pg-gate-fix">' + esc(it.fix) + '</span>' : ''))
      + '</div>'
      + (actBtn ? '<span class="pg-gate-act">' + actBtn + '</span>' : '')
      + '</div>';
  }).join('');

  var tiers = q.tiers.map(function(t){
    return '<tr><td><b>' + t.form + '</b></td>'
      + '<td class="pg-num">' + money(t.lo) + ' – ' + money(t.hi) + '</td>'
      + '<td class="pg-num pg-net">' + money(t.netLo) + ' – ' + money(t.netHi) + '</td></tr>';
  }).join('');

  var quoteCard = q.fans > 0
    ? '<table class="pg-tbl"><thead><tr><th>形式</th><th>报价区间</th><th>扣 10% 服务费实收</th></tr></thead><tbody>' + tiers + '</tbody></table>'
      + '<div class="pg-calc">'
      +   '<div class="pg-calc-row"><span>粉丝基数</span><b>' + nf(q.fans) + '</b></div>'
      +   '<div class="pg-calc-row"><span>基础单价</span><b>' + RULE.unitLow.toFixed(2) + ' ~ ' + RULE.unitHigh.toFixed(2) + ' 元/粉</b></div>'
      +   '<div class="pg-calc-row"><span>互动系数</span><b>×' + q.engF.toFixed(2) + '</b><i>' + esc(q.engTag) + '</i></div>'
      +   '<div class="pg-calc-row"><span>垂类系数</span><b>×' + q.cat.f.toFixed(2) + '</b><i>' + esc(q.cat.name) + '</i></div>'
      + '</div>'
      + '<div class="pg-hint">视频 ≈ 图文 ×1.6，合集 ×2.0，探店 ×1.3。定制合作的成交价通常是自报价的 80%–120%，'
      + '开价往上取，留出让价空间。发布后 ' + RULE.settleDays + ' 天平台自动结算。</div>'
      + '<div class="pg-row2">'
      +   '<button class="btn btn-red btn-sm" onclick="CFPgy.pushQuote()">写入变现管理报价表</button>'
      +   '<button class="btn btn-ghost btn-sm" onclick="CFPgy.copyQuote()">复制报价话术</button>'
      + '</div>'
    : '<div class="pg-empty">还缺粉丝数 —— 先去「数据复盘」把当前粉丝总量填上，或者到「经营驾驶舱」建档。</div>';

  var comp = ''
  + '<div class="pg-rule"><b>① 必须报备</b>所有商业笔记走蒲公英报备，笔记上要带「本笔记已参与品牌合作」标识。'
  +   '线下置换、送样品也算商业合作，同样要报备。</div>'
  + '<div class="pg-rule"><b>② 严禁水下</b>私下交易一经查实，双方都罚：轻则限流，重则封号。'
  +   '品牌方让你"别走平台、私下转钱"，这单宁可不接。</div>'
  + '<div class="pg-rule"><b>③ 极限词照旧管</b>报备了也一样限流。「最 / 第一 / 100% / 全网」这些词在商单里出现，'
  +   '品牌方审稿会打回，平台也同样判违规。</div>'
  + '<div class="pg-rule"><b>④ 导流红线</b>商单笔记里留微信号、引导私信加群，比普通笔记查得更严。</div>';

  return head
  + '<div class="pg-grid">'
  +   cell(7, card('gate', '🚪 入驻门槛自检', g.doneN + '/5 已满足', gates
        + '<div class="pg-hint">粉丝数和近 30 天发布数是从你的内容库/数据复盘里自动算的，不是手填。'
        + '实名、专业号、违规记录这三项本地拿不到，你自己确认后点勾。</div>'))
  +   cell(5, card('quote', '💰 报价测算', q.fans ? '按你的真实数据算' : '缺数据', quoteCard))
  +   cell(12, card('comp', '⚖️ 商单四条红线', '报备 · 水下 · 极限词 · 导流', comp))
  + '</div>';
}
function cell(span, html){ return '<div class="pg-cell pg-span-' + span + '">' + html + '</div>'; }

/* ---------- Tab 2：商单台账 ---------- */
function viewOrders(g){
  var p = data(true);
  var list = p.orders.slice().sort(function(a,b){
    return String(a.postDate||a.dueDate||'9999').localeCompare(String(b.postDate||b.dueDate||'9999'));
  });
  var t = today();
  var sumAll = 0, sumPaid = 0, pending = 0, overdue = 0;
  list.forEach(function(o){
    var v = num(o.price);
    sumAll += v;
    if(o.status === 'paid') sumPaid += v;
    else if(o.status !== 'rejected'){ pending += v; if(o.dueDate && o.dueDate < t) overdue++; }
  });

  var kpi = '<div class="pg-kpi">'
  + kpiBox('商单数', list.length, '共 ' + list.filter(function(o){return o.status!=='rejected';}).length + ' 单在跑')
  + kpiBox('应收', money(sumAll), '含已结款')
  + kpiBox('已收', money(sumPaid), sumAll ? Math.round(sumPaid/sumAll*100) + '% 回款率' : '—')
  + kpiBox('待收', money(pending), overdue ? overdue + ' 单已过约定日' : '都在期内', overdue ? 'warn' : '')
  + '</div>';

  var rows = list.length ? list.map(function(o, i){
    var st = stepOf(o.status);
    var late = o.status !== 'paid' && o.status !== 'rejected' && o.dueDate && o.dueDate < t;
    return '<div class="pg-ord' + (late?' pg-ord--late':'') + '">'
      + '<div class="pg-ord-l">'
      +   '<div class="pg-ord-brand">' + esc(o.brand || '未填品牌')
      +     (o.reportNo ? '<i class="pg-rep">已报备 ' + esc(o.reportNo) + '</i>' : '<i class="pg-rep pg-rep--no">未填报备号</i>')
      +   '</div>'
      +   '<div class="pg-ord-prod">' + esc(o.product || '') + (o.form ? ' · ' + esc(o.form) : '') + '</div>'
      +   '<div class="pg-ord-meta">'
      +     (o.postDate ? '发布 ' + esc(o.postDate) : '未定档')
      +     (o.dueDate ? ' · 约定结款 ' + esc(o.dueDate) : '')
      +     (late ? ' · <b class="pg-late">逾期 ' + daysBetween(o.dueDate, t) + ' 天未结</b>' : '')
      +   '</div>'
      + '</div>'
      + '<div class="pg-ord-r">'
      +   '<div class="pg-ord-price">' + money(o.price)
      +     '<i>' + money(num(o.price)*(1-RULE.serviceFee)) + ' 实收</i></div>'
      +   '<span class="pg-st" style="--st:' + st.c + '">' + st.n + '</span>'
      + '</div>'
      + '<div class="pg-ord-acts">'
      +   (o.status !== 'paid' && o.status !== 'rejected'
            ? '<button class="pg-mini pg-mini--pri" onclick="CFPgy.next(\'' + o.id + '\')">推进 →</button>' : '')
      +   '<button class="pg-mini" onclick="CFPgy.openOrder(\'' + o.id + '\')">编辑</button>'
      +   (o.status === 'paid' ? '' : '<button class="pg-mini" onclick="CFPgy.settle(\'' + o.id + '\')">标记结款</button>')
      +   '<button class="pg-mini" onclick="CFPgy.toNote(\'' + o.id + '\')">写笔记</button>'
      +   '<button class="pg-mini pg-mini--del" onclick="CFPgy.del(\'' + o.id + '\')">删</button>'
      + '</div>'
      + '</div>';
  }).join('') : '<div class="pg-empty">还没有商单。接到的每一单都记进来 —— '
     + '状态推进到最后会自动进「变现管理」，营收直接进驾驶舱，不用再抄一遍。</div>';

  return kpi
  + card('orders', '📒 商单台账', list.length ? (list.length + ' 单 · 按发布日排序') : '',
      '<div class="pg-row2 pg-row2--head">'
      + '<button class="btn btn-red btn-sm" onclick="CFPgy.openOrder()">+ 新建商单</button>'
      + '<button class="btn btn-ghost btn-sm" onclick="CFPgy.importUi()">从官方后台批量粘贴</button>'
      + '</div>'
      + '<div class="pg-ords">' + rows + '</div>')
  + '<div class="pg-hint pg-hint--block">「推进 →」按 洽谈 → 已收 Brief → 创作中 → 已交稿 → 已发布 → 已结款 走。'
  + '走到「已结款」时自动写一条收入进变现管理（金额 = 报价 × 90%，已扣平台服务费），可在变现管理里改。</div>';
}
function kpiBox(label, val, sub, cls){
  return '<div class="pg-kpib' + (cls?' pg-kpib--' + cls:'') + '">'
    + '<span>' + label + '</span><b>' + val + '</b><i>' + esc(sub) + '</i></div>';
}

/* ---------- Tab 3：Brief 工作台 ---------- */
function viewBrief(g){
  var p = data(true);
  var list = p.briefs.length ? p.briefs.map(function(b){
    return '<div class="pg-br">'
      + '<div class="pg-br-hd"><b>' + esc(b.brand || '未填品牌') + '</b>'
      +   '<span>' + esc(b.product || '') + '</span>'
      +   '<i>' + esc((b.at||'').slice(0,10)) + '</i></div>'
      + '<div class="pg-br-body">' + esc(String(b.parsed || b.raw || '').slice(0,220)) + '</div>'
      + '<div class="pg-br-acts">'
      +   '<button class="pg-mini pg-mini--pri" onclick="CFPgy.toNoteBrief(\'' + b.id + '\')">拿去写稿</button>'
      +   '<button class="pg-mini" onclick="CFPgy.auditBrief(\'' + b.id + '\')">完整度体检</button>'
      +   '<button class="pg-mini" onclick="CFPgy.checkBrief(\'' + b.id + '\')">合规过一遍</button>'
      +   '<button class="pg-mini pg-mini--del" onclick="CFPgy.delBrief(\'' + b.id + '\')">删</button>'
      + '</div></div>';
  }).join('') : '<div class="pg-empty">还没有 Brief。品牌方发来的需求（微信、邮件、后台消息）直接粘进来。</div>';

  /* 右侧这 7 条 = 一份 Brief 该有的东西。缺哪条后面都会变成扯皮：
     缺卖点 → 写完被退改；缺禁忌 → 报备被打回；缺档期 → 逾期违约；
     缺结算方式 → 发完拿不到钱。新博主最常吃的亏全在这。 */
  var AUDIT = briefAudit({ raw:'', brand:'', product:'', points:'', must:'', taboo:'', due:'', budget:'', form:'' });
  var checkList = AUDIT.map(function(a){
    return '<div class="pg-aud"><span class="pg-aud-mk">·</span>'
      + '<div><b>' + esc(a.name) + '</b><span>' + esc(a.why) + '</span></div></div>';
  }).join('');

  return '<div class="pg-grid">'
  + cell(7, card('brief', '📋 粘贴 Brief，拆成能写的东西', '不联外网，不上传你的聊天记录',
      '<textarea id="pgBriefRaw" class="input pg-brief-ta" placeholder="把品牌方发来的需求整段粘进来，格式随意，能认出来的（品牌/产品/卖点/必提/禁忌/档期/预算）都会自动拆。"></textarea>'
      + '<div class="pg-row2">'
      +   '<button class="btn btn-red btn-sm" onclick="CFPgy.parseBrief()">🔍 拆解并核对完整度</button>'
      +   '<button class="btn btn-ghost btn-sm" onclick="CFPgy.aiBrief()">🤖 让 AI 出创作方案</button>'
      + '</div>'
      + '<div id="pgBriefOut" class="pg-brief-out"></div>'))
  + cell(5, card('audit', '🧾 一份 Brief 该有的 7 样东西', '缺一条，后面都会扯皮',
      '<div class="pg-auds">' + checkList + '</div>'
      + '<div class="pg-hint">品牌方给的资料往往只有卖点。缺的那几条你主动问，比写完被退改省事得多 —— '
      + '尤其「结算方式」，一定要在开工前问清：走不走平台、什么时候打款、改稿几轮内免费。</div>'))
  + cell(12, card('briefs', '📚 已存的 Brief', p.briefs.length ? p.briefs.length + ' 份' : '', list))
  + '</div>';
}

/* Brief 完整度体检：7 项逐条核对，缺的给出"为什么必须有" */
function briefAudit(b){
  var raw = String(b.raw || '');
  var has = function(re){ return re.test(raw); };
  var nonEmpty = function(x){ return !!String(x || '').trim(); };
  return [
    { k:'who', name:'品牌 + 产品是什么',
      ok: nonEmpty(b.brand) && nonEmpty(b.product),
      why:'说不清给谁写什么，写到一半方向就偏了' },
    { k:'point', name:'核心卖点（至少 2 条）',
      ok: nonEmpty(b.points) || has(/卖点|亮点|核心|功效|成分/),
      why:'没有卖点，你只能自己编，编错品牌方必退改' },
    { k:'must', name:'必须提到的点',
      ok: nonEmpty(b.must) || has(/必须|务必|一定要|必提/),
      why:'品牌方有 KPI 词，漏了等于白写，直接不给结款' },
    { k:'taboo', name:'禁忌 / 不能提什么',
      ok: nonEmpty(b.taboo) || has(/禁忌|不要提|不能说|禁用/),
      why:'踩了竞品或医疗功效，报备会被打回，重写一遍' },
    { k:'form', name:'形式与规格（几张图 / 多长）',
      ok: new RegExp(b.form || '图文|视频|合集|探店').test(raw) && has(/\d+\s*(图|张|秒|分钟)/),
      why:'9 图和 4 图是两倍工作量，谈价前必须知道' },
    { k:'due', name:'发布 / 交稿档期',
      ok: nonEmpty(b.due) || has(/档期|发布|交稿|截稿|前发布/),
      why:'没档期就没有排期，逾期算你违约' },
    { k:'money', name:'预算与结算方式',
      ok: nonEmpty(b.budget) || has(/预算|报价|费用|结算|打款|账期|预付/),
      why:'最常见的一坑：发完才谈钱。走不走平台、几天打款，开工前定死' }
  ];
}
function auditBrief(id){
  var p = data(true); if(!p) return;
  var b = p.briefs.filter(function(x){ return x.id === id; })[0];
  if(!b) return;
  var rows = briefAudit(b);
  var miss = rows.filter(function(r){ return !r.ok; });
  var body = '<div class="pg-auds">' + rows.map(function(r){
    return '<div class="pg-aud pg-aud--' + (r.ok ? 'ok' : 'no') + '">'
      + '<span class="pg-aud-mk">' + (r.ok ? '✓' : '✕') + '</span>'
      + '<div><b>' + esc(r.name) + '</b><span>' + esc(r.why) + '</span></div></div>';
  }).join('') + '</div>'
  + (miss.length
      ? '<div class="pg-flag pg-flag--1" style="margin-top:10px"><b>缺 ' + miss.length + ' 项</b>'
        + '<span>建议先回品牌方把这 ' + miss.length + ' 条问清再动笔：' + esc(miss.map(function(m){ return m.name; }).join('、')) + '</span></div>'
      : '<div class="pg-ok">7 项都齐了，可以直接开写。</div>');
  try{ Modal.open('🧾 Brief 完整度体检 · ' + (b.brand || ''), body, true); }catch(e){}
}

/* ==========================================================================
   四、交互
   ========================================================================== */
function toggleGate(k){
  var p = data(true); if(!p) return;
  var map = { verify:'verified', pro:'pro', clean:'clean', posts:'postsOk' };
  var key = map[k] || k;
  p.gate[key] = !p.gate[key];
  save();
  toast(p.gate[key] ? '已标记满足' : '已取消');
  renderPage();
}
function actFan(){
  try{ if(typeof CFSkills !== 'undefined'){ CFSkills.open('account-checkup'); return; } }catch(e){}
  goPage('diagnosis');
}
function goPage(pg){
  try{ if(typeof navigate === 'function') navigate(pg); }catch(e){}
}
function goPortal(){
  toast('在手机 App 里操作：' + RULE.entry);
  try{ window.open(RULE.portal, '_blank'); }catch(e){}
}
function refresh(){ toast('已重算'); renderPage(); }

/* ---------- 报价落地 ---------- */
function quoteCalcRows(){
  var q = quoteCalc();
  return [
    { fans: nf(q.fans) + ' 粉', price: money(q.tiers[0].lo) + ' – ' + money(q.tiers[0].hi), note: '图文 · 自动测算 ' + today() },
    { fans: nf(q.fans) + ' 粉', price: money(q.tiers[1].lo) + ' – ' + money(q.tiers[1].hi), note: '视频 · 自动测算 ' + today() },
    { fans: nf(q.fans) + ' 粉', price: money(q.tiers[2].lo) + ' – ' + money(q.tiers[2].hi), note: '合集 · 自动测算 ' + today() }
  ];
}
function pushQuote(){
  var d = store(); if(!d) return;
  var q = quoteCalc();
  if(!q.fans){ toast('还没有粉丝数'); return; }
  d.money = d.money || {};
  var rows = quoteCalcRows();
  /* 只替换"自动测算"的行，客户自己加的报价行一条不动 */
  var keep = (Array.isArray(d.money.quote) ? d.money.quote : []).filter(function(r){
    return !r || String(r.note||'').indexOf('自动测算') < 0;
  });
  d.money.quote = rows.concat(keep);
  save();
  toast('已写入变现管理 → 报价表');
}
function copyQuote(){
  var q = quoteCalc();
  var t = '【我的蒲公英报价】' + nf(q.fans) + ' 粉 · ' + q.cat.name + '\n'
    + q.tiers.map(function(x){ return x.form + '：' + money(x.lo) + ' – ' + money(x.hi); }).join('\n')
    + '\n\n含脚本、拍摄、修图、发布，' + RULE.settleDays + ' 个工作日内交付初稿；\n'
    + '报备走蒲公英，平台服务费我这边承担；不接受水下合作。';
  try{ if(typeof copyText === 'function'){ copyText(t); return; } }catch(e){}
  try{ navigator.clipboard.writeText(t); toast('已复制'); }catch(e){ toast('复制失败，手动选一下'); }
}

/* ---------- 商单 CRUD ---------- */
function openOrder(id){
  var p = data(true); if(!p) return;
  var o = id ? p.orders.filter(function(x){ return x.id === id; })[0] : null;
  o = o || { form:'图文', status:'talk' };
  var formOpts = FORM.map(function(f){ return '<option' + (o.form===f?' selected':'') + '>' + f + '</option>'; }).join('');
  var stOpts = STEPS.map(function(s){ return '<option value="' + s.k + '"' + (o.status===s.k?' selected':'') + '>' + s.n + '</option>'; }).join('');
  var html = ''
  + '<div class="pg-form2">'
  +   '<div class="form-group"><label class="label">品牌</label><input class="input" id="pgOBrand" value="' + esc(o.brand||'') + '" placeholder="例：XX 美妆"></div>'
  +   '<div class="form-group"><label class="label">产品</label><input class="input" id="pgOProd" value="' + esc(o.product||'') + '" placeholder="例：烟酰胺精华水"></div>'
  +   '<div class="form-group"><label class="label">形式</label><select class="input" id="pgOForm">' + formOpts + '</select></div>'
  +   '<div class="form-group"><label class="label">报价（元）</label><input class="input" id="pgOPrice" inputmode="numeric" value="' + esc(o.price||'') + '" placeholder="例：1500"></div>'
  +   '<div class="form-group"><label class="label">约定发布日</label><input class="input" type="date" id="pgOPost" value="' + esc(o.postDate||'') + '"></div>'
  +   '<div class="form-group"><label class="label">约定结款日</label><input class="input" type="date" id="pgODue" value="' + esc(o.dueDate||'') + '"></div>'
  +   '<div class="form-group"><label class="label">报备单号（蒲公英后台给）</label><input class="input" id="pgORep" value="' + esc(o.reportNo||'') + '" placeholder="没报备就留空，这里会飘红"></div>'
  +   '<div class="form-group"><label class="label">状态</label><select class="input" id="pgOSt">' + stOpts + '</select></div>'
  + '</div>'
  + '<div class="form-group"><label class="label">备注</label><input class="input" id="pgONote" value="' + esc(o.note||'') + '" placeholder="改稿几轮 / 品牌联系人 / 特殊要求"></div>'
  + '<button class="btn btn-red btn-block" onclick="CFPgy.saveOrder(' + (id ? "'" + id + "'" : 'null') + ')">保存</button>';
  try{ Modal.open(id ? '编辑商单' : '新建商单', html, true); }catch(e){}
}
function saveOrder(id){
  var p = data(true); if(!p) return;
  var v = function(k){ var el = $('#pg' + k); return el ? String(el.value||'').trim() : ''; };
  var brand = v('OBrand');
  if(!brand){ toast('品牌总得填一个'); return; }
  var rec = {
    brand: brand,
    product: v('OProd'),
    form: v('OForm') || '图文',
    price: num(v('OPrice')),
    postDate: v('OPost'),
    dueDate: v('ODue'),
    reportNo: v('ORep'),
    status: v('OSt') || 'talk',
    note: v('ONote'),
    at: Date.now()
  };
  if(id){
    var hit = p.orders.filter(function(x){ return x.id === id; })[0];
    if(hit){
      var wasPaid = hit.status === 'paid';
      Object.keys(rec).forEach(function(k){ hit[k] = rec[k]; });
      if(!wasPaid && hit.status === 'paid') settleMoney(hit, false);
    }
  }else{
    rec.id = uid('pg');
    p.orders.unshift(rec);
    if(rec.status === 'paid') settleMoney(rec, false);
  }
  save();
  try{ Modal.close(); }catch(e){}
  toast(id ? '已更新' : '已加入台账');
  renderPage();
}
function del(id){
  var p = data(true); if(!p) return;
  var o = p.orders.filter(function(x){ return x.id === id; })[0];
  if(!o) return;
  if(!confirm('删掉「' + (o.brand||'这单') + '」？删了不会影响已经记进变现管理的收入。')) return;
  p.orders = p.orders.filter(function(x){ return x.id !== id; });
  save(); renderPage(); toast('已删除');
}
/* 状态推进：按 STEPS 顺序走，跳过「被退回」 */
var FLOW = ['talk','brief','making','submitted','posted','paid'];
function next(id){
  var p = data(true); if(!p) return;
  var o = p.orders.filter(function(x){ return x.id === id; })[0];
  if(!o) return;
  var i = FLOW.indexOf(o.status);
  var nx = FLOW[Math.min(i + 1, FLOW.length - 1)];
  if(o.status === 'paid'){ toast('这单已经结款了'); return; }
  o.status = nx;
  if(nx === 'posted' && !o.postDate) o.postDate = today();
  if(nx === 'paid') settleMoney(o, true);
  save(); renderPage();
}
function settle(id){
  var p = data(true); if(!p) return;
  var o = p.orders.filter(function(x){ return x.id === id; })[0];
  if(!o) return;
  o.status = 'paid';
  settleMoney(o, true);
  save(); renderPage();
}
/* 打通变现管理：结款 → 自动写一条收入（扣 10% 平台服务费） */
function settleMoney(o, notify){
  var d = store(); if(!d) return;
  d.money = d.money || {};
  d.money.records = Array.isArray(d.money.records) ? d.money.records : [];
  var dup = d.money.records.filter(function(r){ return r && r.src === 'pgy' && r.srcId === o.id; })[0];
  var net = Math.round(num(o.price) * (1 - RULE.serviceFee));
  var md = (o.postDate || today()).slice(5);
  if(dup){ dup.income = net; dup.title = (o.brand||'') + ' 商单'; dup.date = md; }
  else{
    d.money.records.unshift({
      id: uid('m'), title: (o.brand||'') + ' 商单', product: (o.product||'') + ' · 蒲公英报备',
      income: net, date: md, src: 'pgy', srcId: o.id
    });
  }
  if(notify) toast('已结款 ' + money(net) + '，同步进变现管理');
}

/* ---------- 从官方后台批量粘贴 ---------- */
function importUi(){
  var html = '<div class="pg-hint">在蒲公英后台「我的合作 → 订单列表」整页 Ctrl+A 复制，粘在下面。'
  + '识别品牌名、金额、日期这几项，识别不出来的留空，保存后可以逐条改。'
  + '<b>不会</b>要你登录，也不上传任何东西。</div>'
  + '<textarea id="pgImpRaw" class="input pg-brief-ta" placeholder="（直接粘贴）"></textarea>'
  + '<button class="btn btn-red btn-block" onclick="CFPgy.doImport()">解析并入库</button>';
  try{ Modal.open('批量导入商单', html, true); }catch(e){}
}
function parseOrders(text){
  var lines = String(text||'').split(/\r?\n/).map(function(s){ return s.trim(); }).filter(Boolean);
  var out = [];
  lines.forEach(function(ln){
    /* 一笔至少要有金额，否则这行不是订单 */
    var m = ln.match(/([¥￥]\s*[\d,]+(?:\.\d+)?)|(\b\d{3,6}(?:\.\d+)?\s*元)/);
    if(!m) return;
    var price = num(String(m[0]).replace(/[^\d.]/g,''));
    if(!price) return;
    var date = '';
    var dm = ln.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if(dm) date = dm[1] + '-' + String(dm[2]).padStart(2,'0') + '-' + String(dm[3]).padStart(2,'0');
    var brand = ln.replace(m[0], '').replace(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/g,'')
      .replace(/待结算|已结算|进行中|已完成|已取消|广告|图文|视频|合集|探店|直播/g,'')
      .replace(/[|｜\t]/g,' ').replace(/\s{2,}/g,' ').trim();
    if(!brand) return;
    out.push({ brand: brand.slice(0,30), product:'', form:'图文', price: price,
               postDate: date, dueDate:'', reportNo:'', status:'talk', note:'批量导入' });
  });
  return out;
}
function doImport(){
  var el = $('#pgImpRaw'); var raw = el ? el.value : '';
  var list = parseOrders(raw);
  if(!list.length){ toast('没认出订单。至少要有一行带金额，比如「XX 精华 已结算 ¥1500」'); return; }
  var p = data(true);
  list.forEach(function(o){ o.id = uid('pg'); p.orders.unshift(o); });
  save();
  try{ Modal.close(); }catch(e){}
  toast('识别出 ' + list.length + ' 单，已入库');
  uiTab = 'orders';
  renderPage();
}

/* ---------- 写笔记（打通技能中心） ---------- */
function toNote(id){
  var p = data(true); if(!p) return;
  var o = p.orders.filter(function(x){ return x.id === id; })[0];
  if(!o) return;
  var brief = p.briefs.filter(function(b){ return b.brand === o.brand; })[0];
  var point = brief ? String(brief.parsed || '') : '';
  openNoteWriter((o.product || o.brand), point, o.brand, o.form);
}
function toNoteBrief(bid){
  var p = data(true); if(!p) return;
  var b = p.briefs.filter(function(x){ return x.id === bid; })[0];
  if(!b) return;
  openNoteWriter(b.product || b.brand, String(b.parsed || b.raw || ''), b.brand, '图文');
}
function openNoteWriter(topic, point, brand, form){
  try{
    if(typeof CFSkills === 'undefined'){ goPage('create'); return; }
    var pre = (brand ? '品牌合作：' + brand + '\n' : '') + (form ? '形式：' + form + '\n' : '');
    var body = (pre + (point||'')).slice(0, 600);
    CFSkills.open('note-writer', { topic: topic || '品牌合作笔记', point: body });
    toast('已带上商单信息，写完记得加「#广告」并走蒲公英报备');
  }catch(e){ goPage('create'); }
}

/* ---------- Brief 拆解 ---------- */
function parseBriefText(raw){
  var t = String(raw||'');
  var out = { brand:'', product:'', points:'', must:'', taboo:'', form:'图文', due:'', budget:'' };
  var grab = function(re){
    var m = t.match(re);
    return m ? String(m[1]||'').trim() : '';
  };
  out.brand = grab(/(?:品牌|甲方|客户)[：:\s]*([^\n，,；;]{1,30})/) || '';
  out.product = grab(/(?:产品|品名|商品)[：:\s]*([^\n，,；;]{1,40})/) || '';
  out.points = grab(/(?:卖点|产品卖点|核心卖点|亮点)[：:\s]*([^\n]{0,300})/) || '';
  out.must = grab(/(?:必须|必提|一定要提到|required)[：:\s]*([^\n]{0,300})/) || '';
  out.taboo = grab(/(?:禁忌|不要|不能提|禁用|avoid)[：:\s]*([^\n]{0,300})/) || '';
  out.due = grab(/(?:档期|发布时间|交稿|截止)[：:\s]*([^\n]{0,40})/) || '';
  var bm = t.match(/(?:预算|报价|费用|金额)[：:\s]*([¥￥]?\s*[\d,]{2,8})/);
  if(bm) out.budget = bm[1];
  var fm = t.match(/(图文|视频|合集|探店|直播)/);
  if(fm) out.form = fm[1];
  if(!out.brand){
    var first = t.split(/\r?\n/)[0] || '';
    out.brand = first.replace(/^[^\u4e00-\u9fa5A-Za-z0-9]+/,'').slice(0,20);
  }
  return out;
}
function briefSummary(b){
  var L = [];
  if(b.brand) L.push('品牌：' + b.brand);
  if(b.product) L.push('产品：' + b.product);
  if(b.points) L.push('卖点：' + b.points);
  if(b.must) L.push('必提：' + b.must);
  if(b.taboo) L.push('禁忌：' + b.taboo);
  if(b.form) L.push('形式：' + b.form);
  if(b.due) L.push('档期：' + b.due);
  if(b.budget) L.push('预算：' + b.budget);
  return L.join('\n');
}
function parseBrief(){
  var el = $('#pgBriefRaw'); var raw = el ? el.value : '';
  if(!String(raw).trim()){ toast('先把 Brief 粘进来'); return; }
  var b = parseBriefText(raw);
  var p = data(true);
  var rec = { id: uid('br'), brand: b.brand, product: b.product, raw: raw,
              parsed: briefSummary(b), at: new Date().toISOString() };
  p.briefs.unshift(rec);
  save();
  var box = $('#pgBriefOut');
  if(box){
    var rows = briefAudit(rec);
    var miss = rows.filter(function(r){ return !r.ok; });
    box.innerHTML = '<div class="pg-br-parsed"><div class="pg-br-parsed-hd">拆出来了 '
      + '<span>检查一下有没有错，错了直接改下面这段再存</span></div>'
      + '<pre class="pg-pre">' + esc(briefSummary(b)) + '</pre>'
      + '<div class="pg-auds pg-auds--inline">' + rows.map(function(r){
          return '<div class="pg-aud pg-aud--' + (r.ok ? 'ok' : 'no') + '">'
            + '<span class="pg-aud-mk">' + (r.ok ? '✓' : '✕') + '</span>'
            + '<div><b>' + esc(r.name) + '</b></div></div>';
        }).join('') + '</div>'
      + (miss.length ? '<div class="pg-warnline">还缺 ' + miss.length + ' 项，建议先问品牌方：'
          + esc(miss.map(function(m){ return m.name; }).join('、')) + '</div>'
          : '<div class="pg-okline">7 项齐全，可以开写</div>')
      + '<div class="pg-row2">'
      + '<button class="btn btn-red btn-sm" onclick="CFPgy.toNoteBrief(\'' + rec.id + '\')">拿去写稿 →</button>'
      + '<button class="btn btn-ghost btn-sm" onclick="CFPgy.checkBrief(\'' + rec.id + '\')">合规过一遍</button>'
      + '</div></div>';
  }
  toast('已拆解并保存');
}
function delBrief(id){
  var p = data(true); if(!p) return;
  p.briefs = p.briefs.filter(function(x){ return x.id !== id; });
  save(); renderPage(); toast('已删除');
}

/* ---------- AI 出创作方案 ---------- */
function aiBrief(){
  var el = $('#pgBriefRaw'); var raw = el ? String(el.value||'').trim() : '';
  if(raw.length < 10){ toast('先把 Brief 粘进来'); return; }
  var b = parseBriefText(raw);
  var box = $('#pgBriefOut');
  if(box) box.innerHTML = '<div class="loading">🤖 正在按 Brief 出创作方案…</div>';
  if(typeof aiAsk !== 'function'){ if(box) box.innerHTML = '<div class="pg-err">AI 未就绪</div>'; return; }

  var sys = '你是小红书商单内容策划。品牌方给的是商业需求，你要把它转成一条"能被读完、能被信任、且合规报备"的笔记方案。'
    + '不要写空话，每一条都要能直接拍。';
  var prompt = '品牌方 Brief：\n' + raw + '\n\n'
    + '请输出以下 6 块，用小标题分开，不要客套：\n'
    + '1. 内容切入角度（3 个，说清每个适合什么人群、为什么这个角度不像广告）\n'
    + '2. 必提卖点怎么自然带出来（每一条给一句具体台词）\n'
    + '3. 图文 9 图 / 视频分镜的逐格脚本（每格：画面 + 文字）\n'
    + '4. 标题 5 个（口语、有具体物件或数字，不要"绝绝子"这类）\n'
    + '5. 争议风险：这条笔记最可能被评论区骂什么，怎么提前化解\n'
    + '6. 合规检查：有没有踩极限词、功效承诺、导流，该怎么改';

  aiAsk(prompt, sys, '', function(full){
    if(box) box.innerHTML = '<pre class="pg-pre pg-pre--live">' + esc(full) + '▌</pre>';
  }).then(function(r){
    if(!r || !r.ok){
      if(box) box.innerHTML = '<div class="pg-err">' + esc((r && r.msg) || 'AI 没返回') + '</div>';
      return;
    }
    var p = data(true);
    var rec = { id: uid('br'), brand: b.brand, product: b.product, raw: raw,
                parsed: briefSummary(b), at: new Date().toISOString(), plan: r.text };
    p.briefs.unshift(rec);
    save();
    if(box){
      box.innerHTML = '<div class="pg-br-parsed"><div class="pg-br-parsed-hd">创作方案已生成并存档'
        + '<span>可以直接拿去写稿</span></div>'
        + '<pre class="pg-pre">' + esc(r.text) + '</pre>'
        + '<div class="pg-row2">'
        + '<button class="btn btn-red btn-sm" onclick="CFPgy.toNoteBrief(\'' + rec.id + '\')">拿去写稿 →</button>'
        + '<button class="btn btn-ghost btn-sm" onclick="CFPgy.checkBrief(\'' + rec.id + '\')">合规过一遍</button>'
        + '</div></div>';
    }
  });
}

/* ---------- 合规检查（商单专用：比普通笔记多了"报备"这一层） ---------- */
function complianceOf(text, reportNo){
  var hits = [];
  try{
    if(typeof scanSensitive === 'function') hits = scanSensitive(String(text||'')) || [];
  }catch(e){}
  var lv2 = hits.filter(function(h){ return num(h.level) >= 2; });
  var t = String(text||'');
  var flags = [];
  if(!reportNo) flags.push({ lv:2, w:'未填报备单号', tip:'商单必须走蒲公英报备，没报备就是水下，查到限流/封号' });
  if(!/#广告|#赞助|已参与品牌合作|品牌合作/.test(t))
    flags.push({ lv:1, w:'缺合作标识', tip:'正文里明确写一句「本笔记已参与品牌合作」或用 #广告 标签，平台和品牌方都认这个' });
  if(/微信|VX|vx|加我|私信领|扫码/.test(t))
    flags.push({ lv:2, w:'导流', tip:'商单笔记留联系方式比普通笔记查得更严，容易整条限流' });
  if(/治愈|根治|包好|无副作用|医用/.test(t))
    flags.push({ lv:2, w:'功效/医疗承诺', tip:'美妆护肤类商单这条几乎是必查项，改成"我的使用感受是"' });
  return { words: hits, flags: flags, bad: lv2.length + flags.filter(function(f){ return f.lv>=2; }).length };
}
function checkBrief(id){
  var p = data(true); if(!p) return;
  var b = p.briefs.filter(function(x){ return x.id === id; })[0];
  if(!b) return;
  var raw = String(b.raw || '');
  var c = complianceOf(raw, '');
  var body = '';
  if(!c.words.length && !c.flags.length){
    body = '<div class="pg-ok">这一版没扫出问题。发布前还是自己再读一遍 —— 机器扫的是词，人看的是意思。</div>';
  }else{
    body = (c.flags.length ? '<div class="pg-flags">' + c.flags.map(function(f){
        return '<div class="pg-flag pg-flag--' + f.lv + '"><b>' + esc(f.w) + '</b><span>' + esc(f.tip) + '</span></div>';
      }).join('') + '</div>' : '')
      + (c.words.length ? '<div class="pg-flags">' + c.words.slice(0,20).map(function(w){
        return '<div class="pg-flag pg-flag--' + num(w.level) + '"><b>' + esc(w.w) + '</b><span>' + esc(w.tip||'') + '</span></div>';
      }).join('') + '</div>' : '');
  }
  try{ Modal.open('⚖️ 商单合规检查 · ' + (b.brand||''), body, true); }catch(e){}
}
function checkText(){
  var t = '';
  var ta = document.querySelector('#content textarea');
  if(ta) t = ta.value;
  var c = complianceOf(t, '');
  return c;
}

/* ---------- 对外接口 ---------- */
window.CFPgy = {
  render: renderPage,
  refresh: refresh,
  setTab: function(k){ uiTab = k; renderPage(); },
  goPage: goPage,
  goPortal: goPortal,
  toggleGate: toggleGate,
  actFan: actFan,
  pushQuote: pushQuote,
  copyQuote: copyQuote,
  openOrder: openOrder,
  saveOrder: saveOrder,
  del: del,
  next: next,
  settle: settle,
  toNote: toNote,
  toNoteBrief: toNoteBrief,
  importUi: importUi,
  doImport: doImport,
  parseBrief: parseBrief,
  aiBrief: aiBrief,
  delBrief: delBrief,
  checkBrief: checkBrief,
  auditBrief: auditBrief,
  /* 纯函数，给测试和别的模块用 */
  _gate: gateInfo,
  _quote: quoteCalc,
  _eng: engRate,
  _parseOrders: parseOrders,
  _parseBrief: parseBriefText,
  _compliance: complianceOf,
  _rule: RULE
};

window.SkillPages = window.SkillPages || {};
window.SkillPages.pgy = renderPage;

})();
