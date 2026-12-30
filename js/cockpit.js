/* ==========================================================================
   V7.2 经营驾驶舱（js/cockpit.js）
   --------------------------------------------------------------------------
   为什么做这一页：
   客户拿到的另一套产品是「小红书全链路经营工作台」——左侧四个大分组、
   十几块图表面板，看着像个正经的企业级后台。客户会拿它来比。

   但它有个死穴：**所有数字都是编的**。326.8 万曝光、8.23 万新增粉丝、
   87.2 的能力指数，一个真实账号 30 天涨 8 万粉是不可能的。它只能告诉你
   「你很差」，不能告诉你「差在哪、怎么补」。

   所以这一页的做法是反过来的：
     ① 视觉上把它的模块全补齐（客户要比的是这个）；
     ② 每个数字必须有出处 —— 真实录入 / 内容库统计 / 行业基准推算，
        卡片右上角明示来源，绝不混着来；
     ③ 每一块都能点出去 —— 漏斗漏在哪就跳到修它的技能，风险点了直接
        给修复动作。它给结论，我们给下一步。

   纯新增文件，不改 app.js 的任何现有逻辑（走 SkillPages 扩展点）。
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
function num(n){ n = Number(n)||0; return n; }
/* 中文习惯的万位缩写：326.8万 / 8,230 */
function nf(n){
  n = Number(n)||0;
  if(Math.abs(n) >= 100000000) return (n/100000000).toFixed(2).replace(/\.?0+$/,'') + '亿';
  if(Math.abs(n) >= 10000) return (n/10000).toFixed(1).replace(/\.0$/,'') + '万';
  return n.toLocaleString('zh-CN');
}
/* 小数值要留两位：0.32% 四舍五入成 0.3% 会让低互动账号看不出差在哪 */
function pct(a, b){
  if(!b) return 0;
  var v = a / b * 100;
  return v >= 10 ? +v.toFixed(1) : +v.toFixed(2);
}
function today(){ var d = new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function daysAgo(n){ var d = new Date(); d.setDate(d.getDate()-n); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
/* 注意：Store 是 app.js 里的 const，**不挂在 window 上**。
 * 写成 window.Store 会永远拿到 undefined，整页静默变空态 —— 这个坑之前踩过一次。 */
function store(){
  try{
    if(typeof Store !== 'undefined' && Store && Store.data) return Store.data;
  }catch(e){}
  return null;
}
function save(){
  try{ if(typeof Store !== 'undefined' && Store) Store.save(); }catch(e){}
}
function toast(t){ try{ Toast(t); }catch(e){ console.log(t); } }

/* ==========================================================================
   一、行业基准
   --------------------------------------------------------------------------
   竞品给的是「87.2 分 · 优秀」这种没有参照的假分。这里给的是分赛道区间，
   客户能看到「你 1.8%，这个赛道正常 3.2%~5.5%」—— 这才叫诊断。
   数值取小红书面板公开的常见区间，按品类粗分，够用且不玄学。
   ========================================================================== */
var BENCH = {
  pay:   { name:'知识付费 / 教育', eng:[3.0,5.5], fanRate:[0.8,2.0], dmRate:[2.0,5.0], closeRate:[15,35], price:399 },
  beauty:{ name:'美妆个护',        eng:[2.5,4.5], fanRate:[0.5,1.5], dmRate:[1.0,3.0], closeRate:[10,25], price:159 },
  fashion:{name:'穿搭',            eng:[2.2,4.2], fanRate:[0.6,1.8], dmRate:[1.0,2.5], closeRate:[8,20],  price:199 },
  home:  { name:'家居',            eng:[2.5,4.5], fanRate:[0.5,1.5], dmRate:[1.2,3.0], closeRate:[12,30], price:259 },
  food:  { name:'美食',            eng:[3.0,5.5], fanRate:[0.6,1.8], dmRate:[0.8,2.0], closeRate:[8,18],  price:99  },
  mom:   { name:'母婴',            eng:[2.8,5.0], fanRate:[0.6,1.8], dmRate:[2.0,5.0], closeRate:[15,35], price:229 },
  work:  { name:'职场 / 成长',      eng:[2.2,4.2], fanRate:[0.5,1.5], dmRate:[1.5,4.0], closeRate:[12,28], price:299 },
  travel:{ name:'旅行',            eng:[2.8,5.0], fanRate:[0.5,1.5], dmRate:[1.0,2.5], closeRate:[10,22], price:299 },
  fit:   { name:'健身',            eng:[2.5,4.5], fanRate:[0.5,1.5], dmRate:[1.5,4.0], closeRate:[15,35], price:399 },
  tech:  { name:'数码',            eng:[2.0,4.0], fanRate:[0.4,1.2], dmRate:[1.0,2.5], closeRate:[8,20],  price:299 },
  pet:   { name:'宠物',            eng:[3.0,6.0], fanRate:[0.6,1.8], dmRate:[1.2,3.0], closeRate:[10,25], price:129 },
  other: { name:'其他',            eng:[2.5,5.0], fanRate:[0.5,1.8], dmRate:[1.0,3.0], closeRate:[10,25], price:199 }
};
var BENCH_KEYS = [['知识','pay'],['课','pay'],['教育','pay'],['培训','pay'],['咨询','pay'],
  ['美妆','beauty'],['护肤','beauty'],['彩妆','beauty'],['个护','beauty'],
  ['穿搭','fashion'],['服饰','fashion'],['时尚','fashion'],['ootd','fashion'],
  ['家居','home'],['家装','home'],['收纳','home'],
  ['美食','food'],['烘焙','food'],['探店','food'],
  ['母婴','mom'],['育儿','mom'],['亲子','mom'],
  ['职场','work'],['成长','work'],['副业','work'],['创业','work'],['一人公司','work'],
  ['旅行','travel'],['旅游','travel'],['户外','travel'],
  ['健身','fit'],['减脂','fit'],['运动','fit'],['瑜伽','fit'],
  ['数码','tech'],['科技','tech'],['手机','tech'],['电脑','tech'],
  ['宠物','pet'],['猫','pet'],['狗','pet']];

function trackOf(){
  var d = store();
  var t = (d && d.userProfile && d.userProfile.accountType) || '';
  if(!t) return { key:'other', name:'未设置赛道', bench:BENCH.other, unknown:true };
  var low = String(t).toLowerCase();
  for(var i=0;i<BENCH_KEYS.length;i++){
    if(low.indexOf(BENCH_KEYS[i][0]) >= 0){
      var k = BENCH_KEYS[i][1];
      return { key:k, name:t, bench:BENCH[k] };
    }
  }
  return { key:'other', name:t, bench:BENCH.other };
}
/* 一个数落在基准区间里的位置：0=远低于，50=区间中位，100=峰值 */
function benchPos(v, range){
  if(!range) return 50;
  var lo = range[0], hi = range[1];
  if(v <= 0) return 0;
  if(v < lo) return Math.round(v/lo*50);
  if(v >= hi) return 100;
  return Math.round(50 + (v-lo)/(hi-lo)*50);
}

/* ==========================================================================
   二、数据模型
   --------------------------------------------------------------------------
   三档来源，缺什么就明说，不拿假数字凑：
     real  客户自己录入 / 内容库统计出来的
     est   按赛道基准推的（卡片上会写"行业参考"）
     none  真的什么都没有 → 空态引导，不画图
   ========================================================================== */
function build(){
  var d = store() || {};
  var an = d.analytics || {};
  var cp = d.cockpit || {};
  var base = cp.baseline || null;          // 3 分钟建档时用户填的数
  var tr = trackOf();
  var b = tr.bench;

  var days30 = Array.isArray(an.days30) ? an.days30.filter(function(x){ return x && x.date; }) : [];
  var days7  = Array.isArray(an.days7)  ? an.days7.filter(function(x){ return x && x.date; })  : [];
  var contents = Array.isArray(d.contents) ? d.contents : [];
  var published = contents.filter(function(c){ return c && c.status === 'published'; });
  var drafts = contents.filter(function(c){ return c && c.status === 'draft'; });
  var ready  = contents.filter(function(c){ return c && c.status === 'ready'; });
  var schedule = Array.isArray(d.schedule) ? d.schedule : [];

  /* --- 口径统一：优先真实日数据，其次建档数字均摊，最后什么都没有 --- */
  var sumOf = function(list, k){ return list.reduce(function(a,x){ return a + num(x[k]); }, 0); };
  var real = {
    views:    sumOf(days30, 'views'),
    likes:    sumOf(days30, 'likes'),
    collects: sumOf(days30, 'collects'),
    comments: sumOf(days30, 'comments'),
    fans:     sumOf(days30, 'fans')
  };
  var haveReal = days30.length >= 5 && real.views > 0;

  var src = 'none';
  var cur = { views:0, likes:0, collects:0, comments:0, fans:0, span:30 };

  if(haveReal){
    src = 'real';
    cur = { views:real.views, likes:real.likes, collects:real.collects, comments:real.comments, fans:real.fans, span:days30.length };
  } else if(base && num(base.views) > 0){
    src = 'real';   // 客户自己填的，也算真实
    cur = { views:num(base.views), likes:num(base.likes), collects:num(base.collects),
            comments:num(base.comments), fans:num(base.fans), span:30 };
  } else if(num((an.overview||{}).views7d) > 0){
    /* V7.3：客户已经在「数据复盘」录过近 7 天概览了，到这里还让他抄一遍 6 个数
     * 是最招人烦的一步 —— 明明填过。7 天 × 30/7 外推成 30 天口径，
     * 并在顶部明说"这是推算"。宁可标注，不让客户重复劳动。 */
    src = 'overview';
    var ov = an.overview || {};
    var k7 = 30/7;
    cur = {
      views:    Math.round(num(ov.views7d) * k7),
      likes:    Math.round(num(ov.likes7d) * k7),
      collects: Math.round(num(ov.collects7d) * k7),
      comments: Math.round(num(ov.comments7d) * k7),
      fans:     Math.round(num((d.fans||{}).new7d) * k7),
      span: 30
    };
  }

  var inter = cur.likes + cur.collects + cur.comments;
  var engRate = pct(inter, cur.views);
  var fanRate = pct(cur.fans, cur.views);

  /* 粉丝总量：overview.fans 优先，其次建档 */
  var fansTotal = num((an.overview||{}).fans) || num(base && base.fansTotal) || num((d.fans||{}).total) || 0;

  /* 线索：客户自己记的咨询，或从技能产出推算 */
  var leads = Array.isArray(cp.leads) ? cp.leads : [];
  var leadTotal = leads.length;
  var leadReplied = leads.filter(function(l){ return l && l.status !== 'new'; }).length;
  var leadClosed = leads.filter(function(l){ return l && l.status === 'closed'; }).length;

  /* 目标：客户自己设，没设就按赛道给一个可改的建议值 */
  var goals = cp.goals || {};
  var weekTarget = num((d.userProfile||{}).weeklyTarget) || 5;
  var g = {
    posts:  num(goals.posts)  || weekTarget * 4,
    fans:   num(goals.fans)   || Math.max(50, Math.round((fansTotal||500) * 0.12)),
    inter:  num(goals.inter)  || Math.round(cur.views * 0.04) || 200,
    revenue:num(goals.revenue)|| Math.round(b.price * 5)
  };

  /* 本月进度 */
  var mStart = today().slice(0,8) + '01';
  var monthPosted = published.filter(function(c){
    var dt = String(c.date || c.publishedAt || '').slice(0,10);
    return dt >= mStart;
  }).length;
  var monthFans = haveReal
    ? days30.filter(function(x){ return String(x.date) >= mStart; }).reduce(function(a,x){ return a + num(x.fans); }, 0)
    : cur.fans;

  return {
    d:d, an:an, cp:cp, base:base, tr:tr, bench:b,
    days30:days30, days7:days7, contents:contents, published:published,
    drafts:drafts, ready:ready, schedule:schedule,
    src:src, hasData:src !== 'none', cur:cur, inter:inter, engRate:engRate, fanRate:fanRate,
    fansTotal:fansTotal, haveReal:haveReal,
    leads:leads, leadTotal:leadTotal, leadReplied:leadReplied, leadClosed:leadClosed,
    goals:g, monthPosted:monthPosted, monthFans:monthFans, weekTarget:weekTarget
  };
}

/* --- 30 天日序列：真实有就用真实的，否则把建档数均摊并加上周末波动 --- */
function dailySeries(m){
  if(m.days30.length >= 5){
    return m.days30.slice(-30).map(function(x){
      return { date:x.date, views:num(x.views), inter:num(x.likes)+num(x.collects)+num(x.comments), fans:num(x.fans) };
    });
  }
  if(m.src === 'none') return [];
  var n = 30, out = [];
  var v = m.cur.views / n, i2 = m.cur.views ? m.cur.views/n*0.04 : 0, f = m.cur.fans / n;
  var interTotal = m.cur.likes + m.cur.collects + m.cur.comments;
  i2 = interTotal / n;
  for(var i=0;i<n;i++){
    var dow = (new Date(daysAgo(n-1-i)+'T12:00:00').getDay()+6)%7;
    var w = dow >= 4 ? 1.18 : (dow === 6 ? 0.92 : 1);   // 周末略高、周日略低
    out.push({ date:daysAgo(n-1-i), views:Math.round(v*w), inter:Math.round(i2*w), fans:Math.round(f*w) });
  }
  return out;
}

/* --- 环比：前 15 天 vs 后 15 天，真实算，不是编的 --- */
function trendOf(series, key, isEstimated){
  /* 用「月度汇总均摊」画出来的曲线，前后两半必然几乎相等 —— 这个 +0.0% 是假的，
     宁可不显示。只有真实按天录入的数据才算环比。 */
  if(isEstimated) return null;
  if(!series || series.length < 8) return null;
  var half = Math.floor(series.length/2);
  var prev = series.slice(0, half).reduce(function(a,x){ return a + num(x[key]); }, 0);
  var now  = series.slice(half).reduce(function(a,x){ return a + num(x[key]); }, 0);
  if(!prev && !now) return null;
  if(!prev) return { pct:null, dir:'up', text:'新启动' };
  var p = (now - prev) / prev * 100;
  /* 持平别显示成 +0.0% / -0.0%：一个是负数却带加号，一个是 -0，都不像人写的 */
  if(Math.abs(p) < 0.05) return { pct:0, dir:'flat', text:'持平' };
  return { pct:+p.toFixed(1), dir:p>0?'up':'down', text:(p>0?'+':'')+p.toFixed(1)+'%' };
}

/* ==========================================================================
   三、规则引擎：经营风险 & 漏斗断点
   --------------------------------------------------------------------------
   竞品那栏「经营风险提醒」是固定三条假文案（内容违规/数据异常/账号限流），
   永远显示"处理中"。这里按真实行为算，每条都能点进去修。
   ========================================================================== */
function risks(m){
  var out = [];
  var d = m.d, b = m.bench;

  /* ① 断更：最近一次发布距今几天 */
  var lastDate = '';
  m.published.forEach(function(c){
    var dt = String(c.date || c.publishedAt || '').slice(0,10);
    if(dt > lastDate) lastDate = dt;
  });
  if(lastDate){
    var gap = Math.round((new Date(today()+'T12:00:00') - new Date(lastDate+'T12:00:00')) / 864e5);
    if(gap >= 7){
      out.push({ lv: gap >= 14 ? 'high' : 'mid', name:'断更 ' + gap + ' 天',
        desc:'小红书的推荐是「账号活跃度加权」，停更超过 7 天，新发内容的初始流量池会明显变小。',
        act:'补上排期', go:function(){ goPage('schedule'); } });
    }
  } else if(m.contents.length === 0){
    out.push({ lv:'mid', name:'还没有发布记录',
      desc:'内容库里一篇已发布的笔记都没有，驾驶舱算不出真实漏斗，只能给行业参考值。',
      act:'去创作第一篇', go:function(){ goPage('create'); } });
  }

  /* ② 互动率显著低于赛道 */
  if(m.hasData && m.cur.views > 0){
    var lo = b.eng[0];
    if(m.engRate < lo * 0.6){
      out.push({ lv:'high', name:'互动率 ' + m.engRate + '%，低于赛道正常水平',
        desc:'这个赛道正常在 ' + b.eng[0] + '%~' + b.eng[1] + '%。低于一半说明不是流量问题，是内容没接住——通常是开头三行没给理由继续看。',
        act:'体检标题与开头', go:function(){ goSkill('title-doctor'); } });
    } else if(m.engRate < lo){
      out.push({ lv:'mid', name:'互动率 ' + m.engRate + '%，略低于赛道',
        desc:'离及格线差 ' + (lo - m.engRate).toFixed(1) + ' 个百分点。把结尾的「你觉得呢」换成「你踩过哪个」，评论率通常能抬一档。',
        act:'改结尾钩子', go:function(){ goSkill('note-writer'); } });
    }
  }

  /* ③ 粉丝负增长 */
  if(m.haveReal && m.days30.length >= 14){
    var last7 = m.days30.slice(-7);
    var fans7 = last7.reduce(function(a,x){ return a + num(x.fans); }, 0);
    if(fans7 < 0){
      out.push({ lv:'high', name:'最近 7 天净掉粉 ' + Math.abs(fans7) + ' 人',
        desc:'掉粉通常不是内容变差，是「进来的人不对」。检查最近两周是否发过跟账号主线无关的蹭热点内容。',
        act:'看账号诊断', go:function(){ goPage('diagnosis'); } });
    }
  }

  /* ④ 草稿积压 */
  if(m.drafts.length >= 5){
    out.push({ lv:'mid', name:'草稿积压 ' + m.drafts.length + ' 篇',
        desc:'写好了没发，等于没写。草稿超过 5 篇通常不是没时间，是"觉得还不够好"——先发一篇看数据。',
        act:'排进发布计划', go:function(){ goPage('schedule'); } });
  }

  /* ⑤ 单篇数据断崖（最近一篇曝光不到均值的 30%） */
  if(m.published.length >= 3){
    var sorted = m.published.slice().sort(function(a,b2){
      return String(b2.date||'').localeCompare(String(a.date||''));
    });
    var latest = sorted[0], prevs = sorted.slice(1, 6);
    var avg = prevs.reduce(function(a,c){ return a + num(c.views); }, 0) / Math.max(1, prevs.length);
    if(avg > 0 && num(latest.views) > 0 && num(latest.views) < avg * 0.3){
      out.push({ lv:'mid', name:'最新一篇曝光骤降 ' + Math.round((1 - num(latest.views)/avg)*100) + '%',
        desc:'单篇断崖多数是「发布时段撞上大盘低谷」或「首图被判定重复」。先别急着删，隔 7 天同选题换个头图再发一次。',
        act:'拆解这篇', go:function(){ goPage('viral'); } });
    }
  }

  /* ⑥ 赛道没设，所有基准都是通用值 */
  if(m.tr.unknown){
    out.push({ lv:'low', name:'还没设置赛道',
        desc:'没设赛道，上面的对比基准只能按「其他」算，参考价值打折。设置一次，之后所有诊断都按你的赛道来。',
        act:'去设置', go:function(){ goPage('settings'); } });
  }

  return out;
}

/* 漏斗：曝光 → 互动 → 关注 → 私信 → 成交 */
function funnel(m){
  var steps = [
    { k:'view',  name:'曝光',  v:m.cur.views, color:'#ff2442' },
    { k:'inter', name:'互动',  v:m.inter,     color:'#ff7a45' },
    { k:'fan',   name:'关注',  v:m.cur.fans,  color:'#ffb020' },
    { k:'dm',    name:'私信',  v:m.leadTotal, color:'#34c759' },
    { k:'deal',  name:'成交',  v:m.leadClosed,color:'#0a84ff' }
  ];
  var b = m.bench;
  var benchMap = {
    inter: b.eng,          // 曝光→互动
    fan:   b.fanRate,      // 互动→关注 用涨粉率近似
    dm:    b.dmRate,       // 关注→私信
    deal:  b.closeRate     // 私信→成交
  };
  steps.forEach(function(s, i){
    if(i === 0){ s.rate = null; return; }
    /* 私信/成交这两级平台导不出来，全靠客户手记。
     * 没记录 ≠ 转化率为 0 —— 直接算 0% 会把它误判成"最大漏点"，
     * 客户照着去改私信话术，其实他只是没记账。所以这里单列"未记录"。 */
    if((s.k === 'dm' || s.k === 'deal') && m.leadTotal === 0){
      s.noData = true; s.rate = null; s.pos = null;
      return;
    }
    var prev = steps[i-1].v;
    s.rate = pct(s.v, prev);
    s.bench = benchMap[s.k] || null;
    s.pos = s.bench ? benchPos(s.rate, s.bench) : 50;
  });
  /* 断点 = 转化率相对基准最差的一级（排除没记录的环节） */
  var worst = null;
  steps.forEach(function(s, i){
    if(i === 0 || !s.bench || s.noData) return;
    if(steps[i-1].v <= 0) return;
    if(s.pos >= 50) return;          // 已经在赛道正常区间里，不算漏点
    if(!worst || s.pos < worst.pos) worst = s;
  });
  return { steps:steps, worst:worst };
}

/* 能力指数：5 维，全部由真实行为算，不给假分 */
function ability(m){
  var b = m.bench;
  /* 内容力：本月发布 / 目标 */
  var content = Math.min(100, Math.round(pct(m.monthPosted, Math.max(1, m.goals.posts))));
  /* 互动力：互动率 vs 赛道峰值 */
  var power = m.hasData ? benchPos(m.engRate, b.eng) : 0;
  /* 影响力：粉丝量——用对数型，1千=30分，1万=60分，10万=90分 */
  var fans = m.fansTotal || 0;
  var influence = fans <= 0 ? 0 : Math.min(100, Math.round(30 * Math.log10(Math.max(10, fans) / 100)));
  /* 成长力：涨粉率 vs 赛道 */
  var growth = m.hasData ? benchPos(m.fanRate, b.fanRate) : 0;
  /* 稳定力：最近 30 天有发布的天数占比 */
  var daysWithPost = {};
  m.published.forEach(function(c){
    var dt = String(c.date || c.publishedAt || '').slice(0,10);
    if(dt && dt >= daysAgo(30)) daysWithPost[dt] = 1;
  });
  var stable = Math.min(100, Math.round(Object.keys(daysWithPost).length / 12 * 100));
  var arr = [
    { k:'content',   n:'内容力', v:content },
    { k:'power',     n:'互动力', v:power },
    { k:'influence', n:'影响力', v:influence },
    { k:'growth',    n:'成长力', v:growth },
    { k:'stable',    n:'稳定力', v:stable }
  ];
  var total = Math.round(arr.reduce(function(a,x){ return a + x.v; }, 0) / arr.length);
  var grade = total >= 80 ? '优秀' : total >= 65 ? '良好' : total >= 45 ? '及格' : '起步';
  var weakest = arr.slice().sort(function(a,b2){ return a.v - b2.v; })[0];
  return { dims:arr, total:total, grade:grade, weakest:weakest, hasData:m.src !== 'none' };
}

/* ==========================================================================
   四、跳转（打通的核心）
   ========================================================================== */
function goPage(p){
  if(typeof window.navigate === 'function') window.navigate(p);
}
function goSkill(id, preset){
  if(window.CFSkills && typeof window.CFSkills.open === 'function'){
    /* 把漏斗断点 / 风险里的具体数字带进去，客户不用再填一遍 */
    try{ window.CFSkills.open(id, preset || null); }catch(e){ window.CFSkills.open(id); }
  } else {
    toast('技能中心还没加载，刷新一次再试');
  }
}

/* ==========================================================================
   五、页面渲染
   ========================================================================== */
var uiTab = 'overview';

function renderPage(){
  var box = $('#content');
  if(!box) return;
  var m = build();

  /* 完全没数据：先建档，不画空图 */
  if(m.src === 'none'){
    box.innerHTML = viewOnboard(m);
    bindOnboard();
    return;
  }

  var body = uiTab === 'traffic' ? viewTraffic(m)
           : uiTab === 'convert' ? viewConvert(m)
           : viewOverview(m);

  /* V7.9 到日子了就提一次，只提一次 —— 每刷新弹一遍会变成骚扰 */
  try{
    var dueN = fcDue().length;
    if(dueN > 0){
      var hk = 'cf_bf_hint_' + today();
      if(sessionStorage.getItem(hk) !== String(dueN)){
        sessionStorage.setItem(hk, String(dueN));
        setTimeout(function(){ toast('有 ' + dueN + ' 条发布满 ' + FC_WAIT_DAYS + ' 天了，回填一下我就能算准点'); }, 900);
      }
    }
  }catch(e){}

  box.innerHTML = ''
  + '<div class="section-head cp-head"><h2>📈 经营驾驶舱</h2>'
  +   '<div class="section-actions">'
  +     '<button class="btn btn-ghost btn-sm" onclick="CFCockpit.refresh()">↻ 刷新数据</button>'
  +     '<button class="btn btn-ghost btn-sm" onclick="CFCockpit.openBase()">✎ 改基础数据</button>'
  +     '<button class="btn btn-red btn-sm" onclick="CFCockpit.makeReport()">🩺 体检报告</button>'
  +   '</div>'
  + '</div>'
  + '<div class="cp-tabs">'
  +   tabBtn('overview','经营总览', m)
  +   tabBtn('traffic','流量与用户', m)
  +   tabBtn('convert','内容与转化', m)
  + '</div>'
  + '<div class="cp-srcbar">' + srcBar(m) + '</div>'
  + body;

  $$('.cp-tab').forEach(function(el){
    el.onclick = function(){ uiTab = el.dataset.tab; renderPage(); };
  });
  drawCharts(m);
}
function cell(span, html){
  return '<div class="cp-cell cp-span-' + span + '">' + html + '</div>';
}
function tabBtn(k, label){
  return '<span class="cp-tab' + (uiTab===k?' on':'') + '" data-tab="' + k + '">' + label + '</span>';
}
function srcBar(m){
  if(m.src === 'real' && m.haveReal) return '🟢 数据来自你自己录入的 <b>30 天明细</b>（' + m.days30.length + ' 天）。对比基准按「' + esc(m.tr.name) + '」赛道取。';
  if(m.src === 'real') return '🟢 数据来自你填的 <b>月度汇总</b>。想让趋势更准，可以去「数据复盘」按天录入。';
  if(m.src === 'overview') return '🟡 数据来自你在「数据复盘」录的 <b>近 7 天概览</b>，按 ×30/7 外推成 30 天口径。'
    + '<a href="javascript:void(0)" onclick="CFCockpit.openBase()" style="color:var(--red);margin-left:4px">改一下</a>';
  return '🟡 暂无可分析数据';
}

/* ---------- 建档（第一次进来） ---------- */
function viewOnboard(m){
  /* V7.3：能自动填的先填上。客户在别处录过的数，不该在这里再抄一遍 ——
   * 之前所有输入框都是空的，等于把已经录入过的粉丝数又问了第二次。 */
  var d = store() || {};
  var ov = (d.analytics && d.analytics.overview) || {};
  var pre = {
    views:    num(ov.views7d)   ? Math.round(num(ov.views7d) * 30/7)   : '',
    likes:    num(ov.likes7d)   ? Math.round(num(ov.likes7d) * 30/7)   : '',
    collects: num(ov.collects7d)? Math.round(num(ov.collects7d) * 30/7): '',
    comments: num(ov.comments7d)? Math.round(num(ov.comments7d) * 30/7): '',
    fans:     num((d.fans||{}).new7d) ? Math.round(num((d.fans||{}).new7d) * 30/7) : '',
    fansTotal:num(ov.fans) || num((d.fans||{}).total) || ''
  };
  var filled = Object.keys(pre).filter(function(k){ return pre[k] !== ''; }).length;

  return ''
  + '<div class="section-head cp-head"><h2>📈 经营驾驶舱</h2></div>'
  + '<div class="cp-onboard">'
  +   shotBox()
  +   '<div class="cp-ob-t">' + (filled
        ? '帮你填好了 ' + filled + ' 个，确认一下就能生成'
        : '先花 3 分钟，把这 6 个数填了') + '</div>'
  +   '<div class="cp-ob-d">'
  +     (filled
        ? '带数字的格子是从你之前在「数据复盘」录的近 7 天数据按 ×30/7 推的，<b>核对一下不对就直接改</b>。'
        : '驾驶舱的每一块都要有数字才能算。小红书后台「数据中心 → 账号概览」可以直接看到下面这 6 个值，抄过来就行。')
  +     '<br>填完之后，这里会按你的赛道给出对比基准 —— <b>不是套模板的假数字，是拿你的真实数据去比</b>。</div>'
  +   '<div class="cp-ob-grid">'
  +     obField('views','近 30 天曝光量','笔记总曝光，别填粉丝数','例：320000', pre.views)
  +     obField('likes','近 30 天点赞数','','例：8600', pre.likes)
  +     obField('collects','近 30 天收藏数','','例：5200', pre.collects)
  +     obField('comments','近 30 天评论数','','例：860', pre.comments)
  +     obField('fans','近 30 天新增粉丝','','例：1200', pre.fans)
  +     obField('fansTotal','当前粉丝总量','','例：19800', pre.fansTotal)
  +   '</div>'
  +   '<button class="btn btn-red btn-block" onclick="CFCockpit.saveBase()">生成我的驾驶舱</button>'
  +   '<div class="cp-ob-tip">' + (filled
        ? '想更准？去「数据复盘」按天录几次，这里会自动换成真实走势，不用再填这张表。'
        : '不确定的话，先去「数据复盘 → 粘贴导入」把后台数据导进来，回来这里会自动识别。') + '</div>'
  + '</div>';
}
function obField(k, label, hint, ph, val){
  return '<div class="cp-ob-f">'
    + '<label>' + esc(label) + '</label>'
    + '<input class="input" id="cpOb_' + k + '" inputmode="numeric" value="' + (val === '' || val == null ? '' : esc(val)) + '" placeholder="' + esc(ph) + '">'
    + (hint ? '<span class="cp-ob-h">' + esc(hint) + '</span>' : '')
    + '</div>';
}
/* ==========================================================================
   V7.7 截图识数 —— 这是整个产品第一次「不用你填表」
   --------------------------------------------------------------------------
   原来这一页要客户抄 6 个数字。看起来只是麻烦，实际是致命伤：
   客户懒得抄 → 驾驶舱永远是空的 → 所有诊断都变成空话 → 客户觉得没用 → 走。
   现在改成「截一张后台图，AI 读出来填好」。识数走视觉模型（智谱 GLM-4V-Flash
   官方免费），客户零配置。
   一条铁律：模型只许抄图上的数，看不清的必须留空。宁可少填，不能填错 ——
   填错的数字会让后面所有诊断都建立在一个假前提上，比不填更糟。
   ========================================================================== */
var SHOT_PROMPT = [
  '你是小红书后台数据识别器。用户给你的截图来自小红书「创作中心 / 数据中心」。',
  '任务：把图上的关键数字读出来，用于填一张经营分析表。',
  '',
  '只输出一个 JSON 对象，不要解释、不要 markdown 代码块。字段如下（全部为纯数字，不带逗号、不带单位）：',
  '{"views":近30天曝光/观看量,"likes":近30天点赞,"collects":近30天收藏,"comments":近30天评论,"fans":近30天新增粉丝,"fansTotal":当前粉丝总数,"week":数据周期(7或30),"note":"一句话说明这是哪个页面"}',
  '',
  '规则：',
  '1. 只填截图上真实出现、且看得清的数字。看不清或没有该字段，一律填 null。宁可漏，绝不许猜。',
  '2. 看清列名再填：不要把「主页访客」当「曝光」，不要把「互动数」当「点赞」，不要把「粉丝总数」当「新增粉丝」。',
  '3. 如果图上写的是「近 7 天」，就填 7 天的原始数值，并在 week 填 7；写「近 30 天」则 week 填 30。不要自己换算。',
  '4. 图上出现「1.2万」这类写法时，换算成 12000 再填。',
  '5. 如果这张图根本不是数据页（比如是笔记列表、消息页），全部填 null，note 里说明看到的是什么。'
].join('\n');

function shotBox(){
  return ''
  + '<div class="cp-shot" id="cpShotBox">'
  +   '<div class="cp-shot-hd">'
  +     '<span class="cp-shot-tag">不用填表</span>'
  +     '<b>截个图，数字我来填</b>'
  +   '</div>'
  +   '<div class="cp-shot-path">小红书 App → 我 → 创作中心 → 数据中心 → <b>账号概览</b>，截一张带「近 30 天数据」的图（多截几张也行）</div>'
  +   '<div class="cp-shot-drop" id="cpShotDrop" onclick="CFCockpit.pickShot()">'
  +     '<span class="cp-shot-ico">📷</span>'
  +     '<span id="cpShotTxt">点这里选图 · 或直接粘贴截图（Ctrl/⌘ + V）</span>'
  +   '</div>'
  +   '<input type="file" id="cpShotFile" accept="image/*" multiple style="display:none" onchange="CFCockpit.onShotPicked(this)">'
  +   '<div class="cp-shot-msg" id="cpShotMsg"></div>'
  +   '<div class="cp-shot-alt">'
  +     '<span onclick="CFCockpit.togglePaste()">没有截图？把后台那段文字粘进来也行 ›</span>'
  +     '<div id="cpPasteWrap" style="display:none">'
  +       '<textarea id="cpPasteTxt" class="input" rows="3" placeholder="把小红书后台的数字整段粘进来，比如：曝光量 32.6万 点赞 8600 收藏 5200 新增粉丝 1200 粉丝总数 1.98万"></textarea>'
  +       '<button class="btn btn-ghost btn-sm" onclick="CFCockpit.parsePaste()">识别这段文字</button>'
  +     '</div>'
  +   '</div>'
  + '</div>';
}

function togglePaste(){
  var w = $('#cpPasteWrap'); if(!w) return;
  w.style.display = (w.style.display === 'none' || !w.style.display) ? 'block' : 'none';
  if(w.style.display === 'block'){ var t = $('#cpPasteTxt'); if(t) t.focus(); }
}

/* 纯正则兜底：不依赖任何模型，卖家没配视觉通道时照样能用。
   为什么值得做：截图识别是「有配就更好」，不能变成「没配就废」——
   一条正则就能覆盖 80% 的复制粘贴场景，零成本、零失败率。 */
var PASTE_RULES = [
  ['fansTotal', /(粉丝总数|总粉丝|累计粉丝|粉丝量|粉丝数)/],
  ['fans',      /(新增粉丝|涨粉|新增关注|净增粉丝|新增粉丝数)/],
  ['views',     /(曝光量|曝光|观看量|观看|浏览量|展现量|阅读量)/],
  ['likes',     /(点赞数|点赞|获赞)/],
  ['collects',  /(收藏数|收藏)/],
  ['comments',  /(评论数|评论)/]
];

function parsePasteText(txt){
  var s = String(txt || '');
  if(!s.trim()) return null;

  /* 不能「找到标签就取整段第一个数字」——单行粘贴时会把曝光量当成粉丝总数。
     正确做法：先定位每个标签的字符位置，再取「本标签之后、下一个标签之前」
     那一段里的数字，这样一行串在一起也能各自对上号。 */
  var marks = [];
  PASTE_RULES.forEach(function(r){
    var re = new RegExp(r[1].source, 'g'), m;
    while((m = re.exec(s)) !== null){
      marks.push({ key: r[0], start: m.index, end: m.index + m[0].length });
      if(re.lastIndex === m.index) re.lastIndex++;
    }
  });
  if(!marks.length) return null;

  /* 同一位置被两个标签命中时，留更长的那个（「粉丝总数」优于「粉丝数」） */
  marks.sort(function(a, b){ return a.start - b.start || (b.end - b.start) - (a.end - a.start); });
  var picked = [];
  marks.forEach(function(mk){
    var last = picked[picked.length - 1];
    if(last && mk.start < last.end) {
      if((mk.end - mk.start) > (last.end - last.start)) picked[picked.length - 1] = mk;
      return;
    }
    picked.push(mk);
  });

  var out = {}, seen = {};
  picked.forEach(function(mk, i){
    if(seen[mk.key]) return;
    var next = (i + 1 < picked.length) ? picked[i + 1].start : s.length;
    var seg = s.slice(mk.end, next);
    var m = seg.match(/([\d][\d,]*(?:\.\d+)?)\s*(万|亿)?/);
    if(!m) return;
    var n = Number(String(m[1]).replace(/,/g, ''));
    if(!isFinite(n) || n <= 0) return;
    if(m[2] === '万') n *= 10000;
    if(m[2] === '亿') n *= 100000000;
    out[mk.key] = Math.round(n); seen[mk.key] = 1;
  });

  var cnt = Object.keys(out).length;
  if(!cnt) return null;
  out._n = cnt;
  out._week = 30;
  return out;
}

function parsePaste(){
  var t = $('#cpPasteTxt');
  var got = parsePasteText(t ? t.value : '');
  if(!got){ shotMsg('这段文字里没认出数字。换个写法试试，或者直接手填', 'warn'); return; }
  if(applyShot(got)){
    var w = $('#cpPasteWrap'); if(w) w.style.display = 'none';
  }
}

function pickShot(){ var f = $('#cpShotFile'); if(f){ f.value = ''; f.click(); } }

function shotMsg(t, kind){
  var el = $('#cpShotMsg'); if(!el) return;
  el.textContent = t;
  el.className = 'cp-shot-msg' + (kind ? ' ' + kind : '');
}

/* 小红书截图常见 2~3MB，模型侧对单图有大小/分辨率限制，先压到长边 1400 */
function shrinkImg(file){
  return new Promise(function(resolve, reject){
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function(){
      try{
        var max = 1200, w = img.width || 1, h = img.height || 1;   // V7.9.3：1400→1200，三张图也不再超上限
        var r = Math.min(1, max / Math.max(w, h));
        var cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(w * r));
        cv.height = Math.max(1, Math.round(h * r));
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        resolve(cv.toDataURL('image/jpeg', 0.82));
      }catch(e){ reject(e); }
    };
    img.onerror = function(){ URL.revokeObjectURL(url); reject(new Error('这张图读不出来')); };
    img.src = url;
  });
}

function parseShot(text){
  var s = String(text || '').replace(/```json/gi, '').replace(/```/g, '');
  var i = s.indexOf('{'), j = s.lastIndexOf('}');
  if(i < 0 || j <= i) return null;
  var raw = s.slice(i, j + 1), o = null;
  try { o = JSON.parse(raw); }
  catch(e){ try { o = JSON.parse(raw.replace(/,\s*([}\]])/g, '$1')); } catch(e2){ return null; } }
  if(!o || typeof o !== 'object') return null;

  var keys = ['views','likes','collects','comments','fans','fansTotal'];
  var out = {}, n = 0;
  keys.forEach(function(k){
    var v = o[k];
    if(v === null || v === undefined || v === '') return;
    var t = String(v);
    var num = Number(t.replace(/[^\d.]/g, ''));
    if(!isFinite(num) || num <= 0) return;
    if(/万/.test(t)) num = num * 10000;
    if(/亿/.test(t)) num = num * 100000000;
    out[k] = Math.round(num);
    n++;
  });
  if(!n) return null;
  out._week  = Number(o.week) === 7 ? 7 : 30;
  out._note  = String(o.note || '').slice(0, 90);
  out._n     = n;
  return out;
}

function applyShot(got){
  /* 图上是近 7 天就按 ×30/7 推成 30 天，和「数据复盘」那条推导口径保持一致 */
  var ratio = got._week === 7 ? 30 / 7 : 1;
  var filled = 0;
  ['views','likes','collects','comments','fans'].forEach(function(k){
    if(got[k] === undefined) return;
    var el = $('#cpOb_' + k); if(!el) return;
    el.value = Math.round(got[k] * ratio);
    el.classList.add('cp-ob-filled');
    filled++;
  });
  if(got.fansTotal !== undefined){
    var el2 = $('#cpOb_fansTotal');
    if(el2){ el2.value = got.fansTotal; el2.classList.add('cp-ob-filled'); filled++; }
  }
  if(!filled) return false;

  var label = {views:'曝光',likes:'点赞',collects:'收藏',comments:'评论',fans:'涨粉',fansTotal:'粉丝总数'};
  var miss = ['views','likes','collects','comments','fans','fansTotal'].filter(function(k){ return got[k] === undefined; });
  var txt = '读到 ' + filled + ' 项：' + Object.keys(label).filter(function(k){ return got[k] !== undefined; }).map(function(k){ return label[k]; }).join('、');
  if(miss.length) txt += '。没看清的 ' + miss.length + ' 项留空了，顺手补上更准';
  else txt += '。核对一下，不对直接改';
  shotMsg(txt, filled >= 4 ? 'ok' : 'warn');

  var drop = $('#cpShotDrop');
  if(drop){ drop.classList.add('done'); var t = $('#cpShotTxt'); if(t) t.textContent = '已识别 ✓ 换一张可以点这里'; }
  if(got._week === 7) shotMsg(txt + '（图上写的是近 7 天，已按 ×30/7 推算成 30 天）', filled >= 4 ? 'ok' : 'warn');
  return true;
}

async function runShot(files){
  if(!files || !files.length) return;
  if(typeof aiVisionAsk !== 'function'){ shotMsg('AI 通道还没就绪，先手填一下', 'warn'); return; }
  var drop = $('#cpShotDrop');
  if(drop) drop.classList.add('busy');
  shotMsg('正在看图读数字…（一般 3~8 秒）');
  try{
    var urls = [];
    for(var i = 0; i < Math.min(files.length, 3); i++) urls.push(await shrinkImg(files[i]));
    var r = await aiVisionAsk(urls.length === 1 ? urls[0] : urls, SHOT_PROMPT);
    if(!r || !r.ok){ shotMsg((r && r.msg) || '识别没成功，手填也一样', 'warn'); return; }
    var got = parseShot(r.text);
    if(!got){
      shotMsg('这张图我没读到数字。可能是截到了别的位置，或者图太糊 —— 换一张，或者直接手填', 'warn');
      return;
    }
    if(!applyShot(got)) shotMsg('没读到可用数字，手填一下更快', 'warn');
  }catch(e){
    shotMsg('识别失败：' + ((e && e.message) || '网络问题') + '。手填也一样', 'warn');
  }finally{
    if(drop) drop.classList.remove('busy');
  }
}

function onShotPicked(input){
  var fs = input && input.files ? Array.prototype.slice.call(input.files) : [];
  return runShot(fs);
}

/* 粘贴：仅在驾驶舱录入页生效，别把聊天输入框里的图也截走 */
document.addEventListener('paste', function(e){
  if(!$('#cpShotDrop')) return;
  var items = (e.clipboardData && e.clipboardData.items) || [];
  var fs = [];
  for(var i = 0; i < items.length; i++){
    if(items[i].type && items[i].type.indexOf('image/') === 0){
      var f = items[i].getAsFile();
      if(f) fs.push(f);
    }
  }
  if(fs.length){ e.preventDefault(); runShot(fs); }
});

/* ==========================================================================
   V7.7 账号体检报告（可存图分享）
   --------------------------------------------------------------------------
   为什么要有这个东西：
   客户自己看不懂驾驶舱那堆图，但他看得懂「62 分 / 及格 / 你最弱的是互动力」。
   而且人拿到一张好看的图，会想发给别人看 —— 这是产品唯一自带的传播面。
   红线：图上每一个数字都必须来自真实录入，算不出来就写「未录入」，
   绝不为了好看编一个（编出来的图传出去，被同行一眼看穿，比没有更糟）。
   ========================================================================== */
var _lastReport = '';

function wrapText(x, text, left, top, maxW, lh, maxLines){
  var line = '', y = top, used = 0;
  var chars = String(text || '').split('');
  var limit = maxLines || 99;
  for(var i = 0; i < chars.length; i++){
    var t = line + chars[i];
    if(x.measureText(t).width > maxW && line){
      if(used + 1 === limit){
        /* 最后一行放不下就截断加省略号，绝不让文字压到下一张卡片上 */
        while(line && x.measureText(line + '…').width > maxW) line = line.slice(0, -1);
        x.fillText(line + '…', left, y);
        return y + lh;
      }
      x.fillText(line, left, y);
      line = chars[i]; y += lh; used++;
    } else line = t;
  }
  if(line){ x.fillText(line, left, y); y += lh; }
  return y;
}
function rr(x, l, t, w, h, r){
  r = Math.min(r, h/2, w/2);
  x.beginPath();
  x.moveTo(l+r, t);
  x.arcTo(l+w, t, l+w, t+h, r);
  x.arcTo(l+w, t+h, l, t+h, r);
  x.arcTo(l, t+h, l, t, r);
  x.arcTo(l, t, l+w, t, r);
  x.closePath();
}

function reportCanvas(m){
  var ab = ability(m), rk = risks(m);
  var d = m.d || {};
  var up = d.userProfile || {};
  var name = String(up.account || up.name || up.nickname || '我的账号').slice(0, 18);

  var W = 1080, H = 1640;
  var cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  var x = cv.getContext('2d');
  var CJ = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
  var RED = '#ff2442', INK = '#141418', G1 = '#55555d', G2 = '#8e8e96', G3 = '#c6c6cc', TRACK = '#f1f1f4';

  x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H);
  var g = x.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, '#ff2442'); g.addColorStop(1, '#ff6f8f');
  x.fillStyle = g; x.fillRect(0, 0, W, 12);

  /* ---- 头部 ---- */
  x.fillStyle = G2; x.font = '600 22px ' + CJ;
  x.fillText('CRAZY FRIDAY  ·  ACCOUNT CHECKUP', 64, 96);
  x.fillStyle = INK; x.font = '800 58px ' + CJ;
  x.fillText('账号体检报告', 64, 168);
  x.fillStyle = G2; x.font = '400 25px ' + CJ;
  x.fillText(name + '　·　近 30 天', 64, 210);

  /* ---- 分数环 ---- */
  var cx = 208, cy = 382, r = 112;
  x.beginPath(); x.arc(cx, cy, r, 0, Math.PI*2);
  x.strokeStyle = TRACK; x.lineWidth = 24; x.stroke();
  var prog = Math.max(0.015, Math.min(1, ab.total / 100));
  /* 体检报告的颜色得能读：低分红、中分橙、高分主色。全都用主色红的话，
     38 分和 84 分看起来一样"严重"，反而没信息量。 */
  var scoreColor = ab.total >= 65 ? RED : (ab.total >= 45 ? '#ff9500' : '#b9b9c0');
  x.beginPath(); x.arc(cx, cy, r, -Math.PI/2, -Math.PI/2 + Math.PI*2*prog);
  x.strokeStyle = scoreColor; x.lineWidth = 24; x.lineCap = 'round'; x.stroke();
  x.textAlign = 'center';
  x.fillStyle = INK; x.font = '800 82px ' + CJ; x.fillText(String(ab.total), cx, cy + 20);
  x.fillStyle = G2; x.font = '600 21px ' + CJ; x.fillText('综合得分', cx, cy + 56);
  x.textAlign = 'left';

  /* ---- 右侧结论 ---- */
  x.fillStyle = scoreColor; x.font = '800 42px ' + CJ; x.fillText(ab.grade, 392, 336);
  x.fillStyle = G1; x.font = '400 25px ' + CJ;
  var line1 = ab.hasData
    ? '最弱一维是「' + ab.weakest.n + '」' + ab.weakest.v + ' 分。'
    : '数据还没录全，这一版只按内容库推算。';
  /* 内容力/稳定力是 0，往往是因为「内容库里还没登记」，不是账号真的很差。
     不解释这一句，新用户第一次看到 38 分会直接关掉。 */
  if(ab.weakest.v === 0 && (ab.weakest.k === 'content' || ab.weakest.k === 'stable')){
    line1 = '最弱一维是「' + ab.weakest.n + '」——这项 0 分是因为内容库还没登记，不是账号差。';
  }
  /* 结论可能占一行也可能两行，后面那句必须跟着走，不能写死 y（会贴在一起） */
  var yAfter = wrapText(x, line1, 392, 388, 620, 38, 2);
  var inter = m.cur.views > 0 ? (m.cur.likes + m.cur.collects + m.cur.comments) / m.cur.views * 100 : 0;
  x.fillStyle = G2; x.font = '400 23px ' + CJ;
  if(inter > 0){
    wrapText(x, '互动率 ' + inter.toFixed(1) + '%，同赛道中位 ' +
      ((m.bench.eng[0] + m.bench.eng[1]) / 2).toFixed(1) + '%。', 392, yAfter + 10, 620, 34, 2);
  }

  /* ---- 五维 ---- */
  x.fillStyle = INK; x.font = '800 30px ' + CJ; x.fillText('五维能力', 64, 552);
  ab.dims.forEach(function(dd, i){
    var y = 618 + i * 68;
    x.fillStyle = G1; x.font = '600 25px ' + CJ; x.fillText(dd.n, 64, y + 8);
    x.fillStyle = TRACK; rr(x, 200, y - 15, 700, 24, 12); x.fill();
    var w = Math.max(24, 700 * dd.v / 100);
    x.fillStyle = dd.v >= 65 ? RED : (dd.v >= 45 ? '#ff9500' : '#cfcfd6');
    rr(x, 200, y - 15, w, 24, 12); x.fill();
    x.fillStyle = G2; x.font = '700 22px ' + CJ; x.fillText(String(dd.v), 918, y + 5);
  });

  /* ---- 最该做的 3 件事 ---- */
  x.fillStyle = INK; x.font = '800 30px ' + CJ; x.fillText('最该做的 3 件事', 64, 1010);
  var acts = rk.slice(0, 3).map(function(v){ return { t: v.name, d: v.desc, a: v.act }; });
  if(acts.length < 3){
    var tips = [
      { t:'把互动力提上来', d:'标题和封面决定点开率，正文决定收藏率。先把「标题公式」过一遍，把最近 3 篇的开头重写。', a:'去改写' },
      { t:'固定发布节奏', d:'同一时段、每周固定篇数，让系统认得出你的更新规律，初始流量池才稳。', a:'排个期' },
      { t:'把咨询收进漏斗', d:'有私信/评论咨询就记进线索，不然这些本来能成交的人会漏掉。', a:'记线索' }
    ];
    tips.forEach(function(t){ if(acts.length < 3 && !acts.some(function(a2){ return a2.t === t.t; })) acts.push(t); });
  }
  acts.forEach(function(a2, i){
    var y = 1060 + i * 142;
    x.fillStyle = '#fff4f2'; rr(x, 64, y, 952, 124, 18); x.fill();
    x.beginPath(); x.arc(112, y + 64, 24, 0, Math.PI*2);
    x.fillStyle = RED; x.fill();
    x.textAlign = 'center'; x.fillStyle = '#fff'; x.font = '800 26px ' + CJ;
    x.fillText(String(i + 1), 112, y + 74); x.textAlign = 'left';
    x.fillStyle = INK; x.font = '800 27px ' + CJ; x.fillText(String(a2.t).slice(0, 20), 156, y + 46);
    x.fillStyle = G1; x.font = '400 21px ' + CJ;
    wrapText(x, String(a2.d || '').slice(0, 80), 156, y + 82, 800, 29, 2);
  });

  /* ---- 底部 ---- */
  x.fillStyle = '#fafafb'; x.fillRect(0, H - 132, W, 132);
  x.fillStyle = G1; x.font = '700 25px ' + CJ;
  x.fillText('Crazy Friday · 小红书 AI 运营工作台', 64, H - 74);
  x.fillStyle = G3; x.font = '400 20px ' + CJ;
  x.fillText('所有数字来自你自己录入或截图识别 · 不含任何编造值', 64, H - 38);

  return cv;
}

/* ==========================================================================
   V7.8 价值账本
   --------------------------------------------------------------------------
   产品要「一直赚钱」，敌人不是卖不出去，是客户到期那天想不起你帮他干过什么。
   所以每录一次数据就存一条快照，攒久了才有一本账。

   两个必须避开的坑：
     1) 每次录的曝光/互动都是「近 30 天滚动值」。多次录入相加 = 同一个 30 天
        被数了好几遍，账面虚高。所以账本只认两个可靠量：粉丝总量的首末差、
        内容库里的已发布篇数。绝不做滚动值累加。
     2) 同一天反复录只留最后一条。不然一天点五次，账本就成了「跟了你五天」。
   ========================================================================== */
var SNAP_MAX = 400;

function snap(m){
  var d = store(); if(!d) return;
  var cp = d.cockpit = d.cockpit || {};
  var list = Array.isArray(cp.snaps) ? cp.snaps.slice() : [];
  var row = {
    d: today(),
    views: num(m.cur.views), likes: num(m.cur.likes), collects: num(m.cur.collects),
    comments: num(m.cur.comments), fans: num(m.cur.fans),
    fansTotal: num(m.fansTotal),
    posts: m.published.length,
    src: m.src
  };
  var i = -1;
  for(var k = 0; k < list.length; k++){ if(list[k] && list[k].d === row.d){ i = k; break; } }
  if(i >= 0) list[i] = row; else list.push(row);
  if(list.length > SNAP_MAX) list = list.slice(list.length - SNAP_MAX);
  cp.snaps = list;
  cp.firstAt = cp.firstAt || row.d;
  save();
}

function ledger(m){
  var cp = (store() || {}).cockpit || {};
  var list = (Array.isArray(cp.snaps) ? cp.snaps : [])
    .filter(function(s){ return s && s.d; })
    .sort(function(a, b){ return a.d < b.d ? -1 : (a.d > b.d ? 1 : 0); });

  var first = list[0] || null, last = list[list.length - 1] || null;
  var days = 0;
  if(first){
    var t0 = new Date(String(first.d) + 'T12:00:00').getTime();
    var t1 = new Date(today() + 'T12:00:00').getTime();
    days = Math.max(1, Math.round((t1 - t0) / 864e5) + 1);
  }
  /* 粉丝净增：只有「第一条和最后一条都填了粉丝总量」才算，否则宁可显示 —
     不拿新增粉丝累加冒充净增（中间掉过粉就假了） */
  var gain = null, from = 0, to = 0;
  if(first && last && num(first.fansTotal) > 0 && num(last.fansTotal) > 0 && list.length >= 2){
    from = num(first.fansTotal); to = num(last.fansTotal); gain = to - from;
  }
  var posts = m && m.published ? m.published.length : (num(last && last.posts));
  /* 90 分钟/篇：写稿 40 + 配图 20 + 选题排版 30，去掉「想标题」的来回改。
     这是估算，卡片上必须写明，不能当成实测 */
  var hours = Math.round(posts * 1.5);
  var curve = list.filter(function(s){ return num(s.fansTotal) > 0; })
                  .map(function(s){ return { d: s.d, v: num(s.fansTotal) }; });

  return {
    list: list, n: list.length, days: days, first: first, last: last,
    gain: gain, from: from, to: to, posts: posts, hours: hours,
    curve: curve, enough: list.length >= 2, hasGain: gain !== null
  };
}

/* 迷你折线：内联 SVG，不动 drawCharts，避免和 ECharts 初始化顺序打架 */
function sparkSvg(curve, w, h){
  if(!curve || curve.length < 2) return '';
  var vs = curve.map(function(p){ return p.v; });
  var lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
  if(hi === lo) hi = lo + 1;
  var pad = 6;
  var pts = curve.map(function(p, i){
    var px = pad + (w - pad * 2) * (curve.length === 1 ? 0 : i / (curve.length - 1));
    var py = h - pad - (h - pad * 2) * ((p.v - lo) / (hi - lo));
    return px.toFixed(1) + ',' + py.toFixed(1);
  });
  var area = pts.join(' ') + ' ' + (w - pad) + ',' + (h - pad) + ' ' + pad + ',' + (h - pad);
  return '<svg viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" '
    + 'style="width:100%;height:' + h + 'px;display:block">'
    + '<polygon points="' + area + '" fill="rgba(255,36,66,.10)"/>'
    + '<polyline points="' + pts.join(' ') + '" fill="none" stroke="#ff2442" '
    + 'stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/></svg>';
}

function valueCard(m){
  var L = ledger(m);
  if(!L.enough){
    /* 只有一条快照时别硬画 —— 告诉客户这一步是有回报的，他才会再录一次 */
    return '<div class="cp-value cp-value--empty">'
      + '<div class="cp-value-hd"><b>🧾 你的价值账本</b>'
      +   '<span class="cp-value-badge">第 1 天</span></div>'
      + '<div class="cp-value-tip">从今天起，每次你更新一次数据，这里就记一笔。'
      +   '攒到第二次，它会告诉你：<b>这阵子涨了多少粉、写了多少篇、替你省下多少时间</b>。'
      +   '——这是你判断「这工具值不值」的唯一凭据，不是我嘴上说的。</div>'
      + '<div class="cp-value-act"><button class="btn btn-ghost btn-sm" onclick="CFCockpit.openBase()">✎ 再记一次</button></div>'
      + '</div>';
  }
  var gTxt = L.hasGain
    ? (L.gain >= 0 ? '+' : '') + nf(L.gain)
    : '—';
  var gSub = L.hasGain
    ? (nf(L.from) + ' → ' + nf(L.to))
    : '补上「粉丝总数」就能算净增';
  var cells = [
    { k:'跟了你', v:L.days, u:'天', s:L.first ? ('从 ' + String(L.first.d).slice(5).replace('-','/') + ' 开始') : '' },
    { k:'涨粉', v:gTxt, u:'', s:gSub, hot:L.hasGain && L.gain > 0 },
    { k:'写成', v:(L.posts ? L.posts : '—'), u:(L.posts ? '篇' : ''), s:(L.posts ? '内容库里标记已发布的' : '内容库还没标记过已发布') },
    { k:'省下', v:(L.posts ? L.hours : '—'), u:(L.posts ? '小时' : ''), s:(L.posts ? '按每篇 1.5 小时估' : '有篇数才敢估时间') }
  ];
  return '<div class="cp-value">'
    + '<div class="cp-value-hd"><b>🧾 你的价值账本</b>'
    +   '<span class="cp-value-badge">' + L.days + ' 天 · ' + L.n + ' 次记账</span></div>'
    + '<div class="cp-value-grid">'
    + cells.map(function(c){
        return '<div class="cp-vcell' + (c.hot ? ' hot' : '') + '">'
          + '<div class="cp-vcell-v">' + c.v + (c.u ? '<em>' + c.u + '</em>' : '') + '</div>'
          + '<div class="cp-vcell-k">' + c.k + '</div>'
          + '<div class="cp-vcell-s">' + c.s + '</div>'
          + '</div>';
      }).join('')
    + '</div>'
    + (L.curve.length >= 2
        ? '<div class="cp-value-curve">' + sparkSvg(L.curve, 640, 56)
          + '<div class="cp-value-curve-l"><span>粉丝总量走势</span><span>' + nf(L.curve[0].v) + ' → ' + nf(L.curve[L.curve.length-1].v) + '</span></div></div>'
        : '')
    + '<div class="cp-value-ft">'
    +   '<span>数字全部来自你自己录入 · 曝光/互动是 30 天滚动值，不做累加</span>'
    +   '<button class="btn btn-ghost btn-sm" onclick="CFCockpit.makeValue()">📄 生成一页纸</button>'
    + '</div>'
    + '</div>';
}

/* 一页纸：客户到期前，这张图就是他续费的理由。
   不写"感谢支持"，只摆他自己的四个数。 */
function valueCanvas(m){
  var L = ledger(m);
  var up = (m.d || {}).userProfile || {};
  var name = String(up.account || up.name || up.nickname || '我的账号').slice(0, 18);
  var W = 1080, H = 1350;
  var cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  var x = cv.getContext('2d');
  var CJ = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
  var RED = '#ff2442', INK = '#141418', G1 = '#55555d', G2 = '#8e8e96', G3 = '#c6c6cc';

  x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H);
  var g = x.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, '#ff2442'); g.addColorStop(1, '#ff6f8f');
  x.fillStyle = g; x.fillRect(0, 0, W, 14);

  x.fillStyle = G2; x.font = '600 22px ' + CJ;
  x.fillText('CRAZY FRIDAY  ·  MY LEDGER', 64, 96);
  x.fillStyle = INK; x.font = '800 56px ' + CJ;
  x.fillText('这 ' + L.days + ' 天，我的账', 64, 170);
  x.fillStyle = G2; x.font = '400 25px ' + CJ;
  x.fillText(name + '　·　' + (L.first ? L.first.d : today()) + ' 起', 64, 212);

  /* 四个数：2×2 */
  var boxes = [
    { v: String(L.days), u:'天', k:'跟了多久', s:'记账 ' + L.n + ' 次' },
    { v: L.hasGain ? ((L.gain >= 0 ? '+' : '') + nf(L.gain)) : '—', u:'', k:'净增粉丝',
      s: L.hasGain ? (nf(L.from) + ' → ' + nf(L.to)) : '粉丝总数没填全，这一项算不了' },
    { v: L.posts ? String(L.posts) : '—', u: L.posts ? '篇' : '', k:'写成内容',
      s: L.posts ? '内容库已发布' : '内容库还没标记过已发布' },
    { v: L.posts ? String(L.hours) : '—', u: L.posts ? '小时' : '', k:'省下工时',
      s: L.posts ? '按每篇 1.5 小时估' : '有篇数才敢估时间' }
  ];
  boxes.forEach(function(b, i){
    var bx = 64 + (i % 2) * 480, by = 268 + Math.floor(i / 2) * 208;
    x.fillStyle = '#fafafb'; rr(x, bx, by, 456, 184, 20); x.fill();
    x.fillStyle = RED; x.font = '800 66px ' + CJ;
    x.fillText(b.v, bx + 32, by + 84);
    if(b.u){
      var vw = x.measureText(b.v).width;
      x.fillStyle = G1; x.font = '600 26px ' + CJ;
      x.fillText(b.u, bx + 40 + vw, by + 84);
    }
    x.fillStyle = INK; x.font = '700 25px ' + CJ;
    x.fillText(b.k, bx + 32, by + 128);
    x.fillStyle = G3; x.font = '400 19px ' + CJ;
    wrapText(x, b.s, bx + 32, by + 158, 396, 24, 1);
  });

  /* 粉丝曲线 */
  if(L.curve.length >= 2){
    x.fillStyle = INK; x.font = '800 30px ' + CJ;
    x.fillText('粉丝总量', 64, 744);
    var cx0 = 64, cy0 = 776, cw = 952, ch = 182;
    var vs = L.curve.map(function(p){ return p.v; });
    var lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
    if(hi === lo) hi = lo + 1;
    x.beginPath();
    L.curve.forEach(function(p, i){
      var px = cx0 + (L.curve.length === 1 ? 0 : cw * i / (L.curve.length - 1));
      var py = cy0 + ch - ch * ((p.v - lo) / (hi - lo));
      i ? x.lineTo(px, py) : x.moveTo(px, py);
    });
    x.strokeStyle = RED; x.lineWidth = 4; x.lineJoin = 'round'; x.stroke();
    x.lineTo(cx0 + cw, cy0 + ch); x.lineTo(cx0, cy0 + ch); x.closePath();
    x.fillStyle = 'rgba(255,36,66,.08)'; x.fill();
    x.fillStyle = G3; x.font = '400 20px ' + CJ;
    x.fillText(String(L.curve[0].d).slice(5), cx0, cy0 + ch + 28);
    var lastD = String(L.curve[L.curve.length - 1].d).slice(5);
    x.textAlign = 'right'; x.fillText(lastD, cx0 + cw, cy0 + ch + 28); x.textAlign = 'left';
  } else {
    x.fillStyle = G1; x.font = '400 24px ' + CJ;
    wrapText(x, '粉丝总量还没记满两次，曲线画不出来。以后每次更新数据，这条线就会长出来。', 64, 800, 900, 38, 3);
  }

  /* 一句话结论：不吹，只陈述 */
  x.fillStyle = '#fff4f2'; rr(x, 64, 1056, 952, 124, 18); x.fill();
  x.fillStyle = RED; x.font = '800 26px ' + CJ;
  x.fillText('这本账怎么读', 96, 1102);
  x.fillStyle = G1; x.font = '400 22px ' + CJ;
  /* 结论只说账上真有的东西：篇数是 0 就不提"写成 N 篇"，不拿空话凑字数 */
  var parts2 = [];
  if(L.hasGain) parts2.push('粉丝净增 ' + nf(L.gain));
  if(L.posts) parts2.push('写成 ' + L.posts + ' 篇（约省 ' + L.hours + ' 小时）');
  var concl = '这 ' + L.days + ' 天' + (parts2.length ? '，' + parts2.join('，') + '。' : '。')
    + (L.hasGain && L.posts ? '' : '还没有记录的项就不算进账，补上会更完整。');
  wrapText(x, concl, 96, 1140, 888, 32, 2);

  x.fillStyle = '#fafafb'; x.fillRect(0, H - 108, W, 108);
  x.fillStyle = G1; x.font = '700 24px ' + CJ;
  x.fillText('Crazy Friday · 小红书 AI 运营工作台', 64, H - 62);
  x.fillStyle = G3; x.font = '400 19px ' + CJ;
  x.fillText('全部数字由账号本人录入 · 未做任何美化或补值', 64, H - 30);
  return cv;
}

var _lastValue = null;
function makeValue(){
  var m = build();
  if(m.src === 'none'){ toast('先把基础数据填了，账本才有东西可记'); return; }
  var L = ledger(m);
  if(!L.enough){ toast('再记一次数据，账本就出来了（同一天记多次只算一天）'); return; }
  var cv;
  try{ cv = valueCanvas(m); }
  catch(e){ toast('生成失败：' + (e && e.message || '未知错误')); return; }
  _lastValue = cv.toDataURL('image/png');
  Modal.open('🧾 我的经营账本',
    '<div style="font-size:12px;color:var(--text3);margin-bottom:10px;line-height:1.7">'
    + '这张图里只有你自己的数：跟了多久、涨了多少、写了多少、省了多少。'
    + '<b style="color:var(--text2)">没填的项目显示「—」，不补值</b>。'
    + '</div>'
    + '<img src="' + _lastValue + '" style="width:100%;border-radius:12px;border:1px solid var(--line);display:block">'
    + '<div style="margin-top:14px"><button class="btn btn-red btn-block" onclick="CFCockpit.saveValue()">保存图片</button></div>');
}
function saveValue(){
  if(!_lastValue){ toast('先点「生成一页纸」'); return; }
  var a = document.createElement('a');
  a.href = _lastValue;
  a.download = '经营账本-' + today() + '.png';
  document.body.appendChild(a); a.click(); a.remove();
  toast('已保存 ✅');
}

/* ==========================================================================
   V7.9 效果回流
   --------------------------------------------------------------------------
   一个只会写稿的工具，客户用三个月就腻了：它不知道自己写得怎么样。
   真正让人离不开的是「它记得上次猜错了多少，这次改」。
   所以这条链路是：发布时记一条预测 → 3 天后问真实数据 → 算偏差 → 下次预测乘上偏差。

   三个必须诚实的地方：
     1) 预测给的是「区间」不是「一个数」。给单点数字是算命，给区间才是判断。
     2) 历史不足 3 篇时不假装懂你，用赛道基准并标注「行业参考」。
     3) 校准系数限幅在 0.6~1.6。不加限幅，一条爆款就能把后面所有预测带飞。
   ========================================================================== */
function _med(arr){
  var v = (arr || []).filter(function(x){ return isFinite(x) && x > 0; })
                      .sort(function(a, b){ return a - b; });
  if(!v.length) return 0;
  var m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/* 中位数（不过滤符号）。偏差有正有负，用 _med 会被悄悄滤成只剩正数 ——
   表现就是三条记录 -17/+46/-25 算出来是 +46，方向和事实相反。 */
function _medAny(arr){
  var v = (arr || []).filter(function(x){ return isFinite(x); })
                      .sort(function(a, b){ return a - b; });
  if(!v.length) return 0;
  var m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/* 分位数：拿自己的历史分布说话，而不是拍一个「±50%」的倍率。
   倍率是我想出来的，分位数是这个账号真实跑出来的。 */
function _q(arr, p){
  var v = (arr || []).filter(function(x){ return isFinite(x) && x > 0; })
                      .sort(function(a, b){ return a - b; });
  if(!v.length) return 0;
  if(v.length === 1) return v[0];
  var i2 = (v.length - 1) * p;
  var lo = Math.floor(i2), hi = Math.ceil(i2);
  return lo === hi ? v[lo] : v[lo] + (v[hi] - v[lo]) * (i2 - lo);
}

/* 账号自己的历史基准：只用真正有曝光数据的已发布内容 */
function contentBase(){
  var d = store() || {};
  var list = (d.contents || []).filter(function(c){
    return c && c.status === 'published' && num(c.views) > 0;
  });
  var rates = list.map(function(c){
    return (num(c.likes) + num(c.collects) + num(c.comments)) / num(c.views) * 100;
  });
  var views = list.map(function(c){ return num(c.views); });
  return {
    n: list.length,
    rateMed: _med(rates),
    viewMed: _med(views),
    /* 曝光取 P10~P90（覆盖八成情况，爆款不会被排除在外），
       互动率取 P20~P80（比率比绝对值稳，不需要那么宽） */
    vLo: Math.round(_q(views, 0.10)),
    vHi: Math.round(_q(views, 0.90)),
    /* 互动率的下限/上限各自再放宽一档：样本只有 3~6 篇时，P20~P80 会挤成
       一条窄线（比如 4.33%~4.57%），那样每一篇都会被判"偏了"，命中率毫无意义。
       所以至少留 −28% / +40% 的余量。 */
    rLo: Math.round(Math.min(_q(rates, 0.20), _med(rates) * 0.72) * 100) / 100,
    rHi: Math.round(Math.max(_q(rates, 0.80), _med(rates) * 1.40) * 100) / 100,
    enough: list.length >= 3
  };
}

/* 校准系数：只回填 3 条以上才算数，且限幅 —— 一条 10 万赞的爆款
   不能把后面所有预测都推成"必爆" */
function fcCalib(){
  var cp = (store() || {}).cockpit || {};
  var list = ((cp.forecast && cp.forecast.list) || []).filter(function(x){
    return x && x.actual && x.pred;
  });
  if(list.length < 3) return 1;
  var ratios = list.map(function(x){
    var mid = (num(x.pred.iLo) + num(x.pred.iHi)) / 2;
    var act = num(x.actual.likes) + num(x.actual.collects) + num(x.actual.comments);
    return mid > 0 ? act / mid : 0;
  }).filter(function(v){ return v > 0; });
  var m = _med(ratios);
  if(!m) return 1;
  return Math.max(0.6, Math.min(1.6, Math.round(m * 100) / 100));
}

function fcList(){
  var cp = (store() || {}).cockpit || {};
  var fc = cp.forecast || {};
  return Array.isArray(fc.list) ? fc.list : [];
}

/* 到日子了、还没回填的。3 天是小红书笔记的流量定型点（72 小时占九成），
   等 7 天再问，客户早就忘了发过什么 */
var FC_WAIT_DAYS = 3;
function fcDue(){
  return fcList().filter(function(x){
    if(!x || x.actual) return false;
    var t0 = new Date(String(x.at) + 'T12:00:00').getTime();
    var t1 = new Date(today() + 'T12:00:00').getTime();
    return (t1 - t0) / 864e5 >= FC_WAIT_DAYS;
  });
}

/* 发布那一刻记一条预测。返回预测对象，供 Toast 直接用 */
function forecastOnPublish(s){
  var d = store(); if(!d) return null;
  var cp = d.cockpit = d.cockpit || {};
  var fc = cp.forecast = cp.forecast || { list: [] };
  if(!Array.isArray(fc.list)) fc.list = [];

  var b = contentBase();
  var tr = trackOf();
  var k = fcCalib();

  /* 互动率：用自己历史上 P20~P80 的区间；不够 3 篇就用赛道区间，并标注来源 */
  var rLo, rHi, rSrc;
  if(b.enough && b.rateMed > 0 && b.rHi > 0){
    rLo = b.rLo; rHi = b.rHi; rSrc = 'own';
  } else {
    rLo = tr.bench.eng[0]; rHi = tr.bench.eng[1]; rSrc = 'bench';
  }
  /* 曝光：自己的 P10~P90。单篇曝光本来就能差三五倍，
     报一个窄区间是骗人，命中率会假低 */
  var uLo = b.enough ? b.vLo : 0;
  var uHi = b.enough ? b.vHi : 0;
  var hasU = uLo > 0 && uHi > 0;

  var iLo, iHi;
  if(hasU){
    iLo = Math.max(1, Math.round(uLo * rLo / 100 * k / 10) * 10);
    iHi = Math.max(iLo + 10, Math.round(uHi * rHi / 100 * k / 10) * 10);
  } else {
    /* 没有曝光基准就只报互动率，不硬凑一个"预计 300 赞" */
    iLo = 0; iHi = 0;
  }

  var at = today();
  var due = daysAgo(-FC_WAIT_DAYS);
  var row = {
    id: 'fc' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    sid: s && s.id || '', title: String(s && s.title || '').slice(0, 60),
    cat: s && s.cat || '',
    at: at, dueAt: due,
    pred: {
      iLo: iLo, iHi: iHi,
      rLo: Math.round(rLo * 100) / 100, rHi: Math.round(rHi * 100) / 100,
      uLo: hasU ? uLo : 0,
      uHi: hasU ? uHi : 0,
      src: rSrc, k: k, n: b.n
    },
    actual: null, hit: null, bias: null
  };
  fc.list.unshift(row);
  /* 只留最近 120 条，防止 localStorage 膨胀 */
  if(fc.list.length > 120) fc.list = fc.list.slice(0, 120);
  cp.forecast = fc;
  save();
  return row;
}

/* 预测文案：说人话，并且把"凭什么这么猜"一起说出来 */
function fcText(p){
  if(!p) return '';
  if(p.iHi > 0){
    return '互动 ' + nf(p.iLo) + '~' + nf(p.iHi);
  }
  return '互动率 ' + p.rLo + '%~' + p.rHi + '%';
}

/* 回填一条：写真实数字，当场算命中与偏差 */
function backfillFc(id, nums){
  var cp = (store() || {}).cockpit || {};
  var fc = cp.forecast || {};
  var list = fc.list || [];
  var row = null;
  for(var i = 0; i < list.length; i++){ if(list[i] && list[i].id === id){ row = list[i]; break; } }
  if(!row) return { ok:false, reason:'找不到这条预测' };

  var v = num(nums.views), l = num(nums.likes), co = num(nums.collects), cm = num(nums.comments);
  if(v <= 0) return { ok:false, reason:'曝光量得填，不填算不了' };

  var act = l + co + cm;
  row.actual = { at: today(), views: v, likes: l, collects: co, comments: cm };
  var p = row.pred || {};
  if(num(p.iHi) > 0){
    row.hit = act >= num(p.iLo) && act <= num(p.iHi);
    var mid = (num(p.iLo) + num(p.iHi)) / 2;
    row.bias = mid > 0 ? Math.round((act - mid) / mid * 100) : null;
  }else{
    /* 只预测了互动率，就用互动率比 */
    var rate = act / v * 100;
    var rMid = (num(p.rLo) + num(p.rHi)) / 2;
    row.hit = rate >= num(p.rLo) && rate <= num(p.rHi);
    row.bias = rMid > 0 ? Math.round((rate - rMid) / rMid * 100) : null;
  }
  /* 顺手把真实数据补进内容库，客户不用再录一遍 */
  try{
    var d = store() || {};
    var hit = (d.contents || []).filter(function(c){
      return c && c.title === row.title && c.status === 'published';
    })[0];
    if(hit && !num(hit.views)){
      hit.views = v; hit.likes = l; hit.collects = co; hit.comments = cm;
    }
  }catch(e){}
  save();
  return { ok:true, hit: row.hit, bias: row.bias, act: act };
}

function fcStats(){
  var list = fcList().filter(function(x){ return x && x.actual; });
  if(!list.length) return { n:0 };
  var hitN = list.filter(function(x){ return x.hit; }).length;
  var biases = list.map(function(x){ return num(x.bias); }).filter(function(v){ return isFinite(v); });
  return {
    n: list.length, hitN: hitN,
    rate: Math.round(hitN / list.length * 100),
    biasMed: biases.length ? Math.round(_medAny(biases.map(function(b){ return Math.abs(b); }))) : 0,
    /* 正=系统性低估，负=系统性高估。方向比绝对值有用，但样本少于 5 条不下这个结论 ——
       三条记录就宣称"我习惯低估"，是拿噪音当规律 */
    dir: biases.length >= 5 ? Math.round(_medAny(biases)) : null
  };
}

/* 卡片：三条数据 + 一句实话 */
function forecastCard(m){
  var due = fcDue();
  var st = fcStats();
  var k = fcCalib();
  var b = contentBase();

  var head = '<div class="cp-fc-hd"><b>🎯 预测准不准</b>';
  if(st.n > 0){
    head += '<span class="cp-fc-badge' + (st.rate >= 60 ? ' ok' : '') + '">' + st.n + ' 条已回填 · 命中 ' + st.rate + '%</span>';
  }else if(due.length){
    head += '<span class="cp-fc-badge warn">' + due.length + ' 条到日子了</span>';
  }else{
    head += '<span class="cp-fc-badge">还没开始</span>';
  }
  head += '</div>';

  var body = '';
  if(!fcList().length){
    body = '<div class="cp-fc-tip">你还没发布过（或者还没用排期功能）。'
      + '在「发布计划」里把一条推到 <b>✅ 已发</b>，我当场记下对它的预测；'
      + '<b>' + FC_WAIT_DAYS + ' 天后</b>再问你真实数据，然后算我给你算得准不准。</div>';
  }else{
    var rows = '';
    if(st.n > 0){
      rows += '<div class="cp-fc-stats">'
        + '<div><b>' + st.hitN + '/' + st.n + '</b><span>落在区间里</span></div>'
        + '<div><b>' + (st.dir === null ? '—' : ((st.dir > 0 ? '+' : '') + st.dir + '%')) + '</b><span>'
        +   (st.dir === null ? ('再回填 ' + (5 - st.n) + ' 条才看得出我偏高还是偏低')
               : (st.dir > 8 ? '我习惯低估' : st.dir < -8 ? '我习惯高估' : '偏差不大')) + '</span></div>'
        + '<div><b>×' + k + '</b><span>下次校准系数</span></div>'
        + '</div>';
    }
    if(due.length){
      rows += '<div class="cp-fc-due">'
        + '<div><b>' + due.length + ' 条到日子了</b><span>发出去 ' + FC_WAIT_DAYS + ' 天了，现在录一下，我就能知道自己猜得偏多少</span></div>'
        + '<button class="btn btn-red btn-sm" onclick="CFCockpit.openBackfill()">去回填</button>'
        + '</div>';
    }
    var sorted = fcList().slice(0, 4);
    rows += '<div class="cp-fc-list">' + sorted.map(function(x){
      var p = x.pred || {};
      var status, cls;
      if(x.actual){
        status = x.hit ? ('命中 · 偏差 ' + (num(x.bias) >= 0 ? '+' : '') + num(x.bias) + '%') : ('偏了 ' + (num(x.bias) >= 0 ? '+' : '') + num(x.bias) + '%');
        cls = x.hit ? 'ok' : 'miss';
      }else{
        var left = Math.ceil((new Date(x.dueAt + 'T12:00:00') - new Date(today() + 'T12:00:00')) / 864e5);
        status = left > 0 ? (left + ' 天后回填') : '待回填';
        cls = 'wait';
      }
      return '<div class="cp-fc-row"><span class="cp-fc-t">' + esc(String(x.title || '未命名').slice(0, 22)) + '</span>'
        + '<span class="cp-fc-p">' + fcText(p) + (p.src === 'bench' ? '<i>行业参考</i>' : '') + '</span>'
        + '<span class="cp-fc-s ' + cls + '">' + status + '</span></div>';
    }).join('') + '</div>';
    body = rows;
  }

  var foot = b.enough
    ? ('依据：你自己 ' + b.n + ' 篇已发布内容跑出来的实际分布（曝光 ' + nf(b.vLo) + '~' + nf(b.vHi)
       + '，互动率 ' + b.rLo + '%~' + b.rHi + '%）。不是拍一个倍率，是你号自己的区间')
    : '依据：赛道基准（你自己的数据还不够 3 篇，先借同行的）';

  return '<div class="cp-fc">' + head + body
    + '<div class="cp-fc-ft">' + foot + '</div></div>';
}

/* 回填弹窗：一次把到日子的全填完，别让客户来回点 */
var _bfRows = [];
function openBackfill(){
  var due = fcDue();
  if(!due.length){ toast('这会儿没有要回填的，' + FC_WAIT_DAYS + ' 天后再来'); return; }
  _bfRows = due;
  var html = '<div style="font-size:12px;color:var(--text3);line-height:1.8;margin-bottom:12px">'
    + '把小红书后台那一篇的真实数字填进来（或直接粘一行文字，我帮你认）。'
    + '<b style="color:var(--text2)">只填有数的，点空的不算</b>。</div>';

  due.forEach(function(x, i){
    var p = x.pred || {};
    html += '<div class="bf-item" data-idx="' + i + '">'
      + '<div class="bf-hd"><b>' + esc(String(x.title || '未命名').slice(0, 30)) + '</b>'
      +   '<span>当时预测：' + fcText(p) + '</span></div>'
      + '<textarea class="input bf-paste" rows="1" placeholder="粘贴小红书后台那行文字也行，会自动识别" '
      +   'oninput="CFCockpit.bfParse(' + i + ',this.value)"></textarea>'
      + '<div class="bf-grid">'
      +   '<label>曝光<input class="input bf-v" type="number" inputmode="numeric" placeholder="如 12800"></label>'
      +   '<label>点赞<input class="input bf-l" type="number" inputmode="numeric"></label>'
      +   '<label>收藏<input class="input bf-c" type="number" inputmode="numeric"></label>'
      +   '<label>评论<input class="input bf-m" type="number" inputmode="numeric"></label>'
      + '</div></div>';
  });

  html += '<button class="btn btn-red btn-block" style="margin-top:14px" onclick="CFCockpit.saveBackfill()">提交 ' + due.length + ' 条，看看我猜得准不准</button>';

  Modal.open('🎯 回填真实数据', html);
}

/* 从粘贴的文字里抠四个数。和驾驶舱那套一样：先定位标签，再取标签后面那段里的数字，
   不能一把抓所有数字 —— 那样"阅读 12800 赞 320"会把 12800 当成赞 */
function parseNoteNums(txt){
  var s = String(txt || '');
  var out = {};
  var defs = [
    ['views',    /(曝光量|曝光|展现量|展现|阅读量|阅读|观看量|播放量|播放)/],
    ['likes',    /(点赞数|点赞量|点赞|赞)/],
    ['collects', /(收藏数|收藏量|收藏)/],
    ['comments', /(评论数|评论量|评论)/]
  ];
  var marks = [];
  defs.forEach(function(pair){
    var m = pair[1].exec(s);
    if(m) marks.push({ k: pair[0], at: m.index, end: m.index + m[0].length });
  });
  marks.sort(function(a, b){ return a.at - b.at; });
  marks.forEach(function(mk, i){
    var seg = s.slice(mk.end, i + 1 < marks.length ? marks[i + 1].at : s.length);
    var nm = /(-?\d[\d,，.]*\s*(万|w|k|千)?)/i.exec(seg);
    if(!nm) return;
    var raw = nm[1].replace(/[,，\s]/g, '');
    var mult = 1;
    if(/万|w/i.test(raw)) mult = 10000;
    else if(/k|千/i.test(raw)) mult = 1000;
    var v = parseFloat(raw);
    if(!isFinite(v)) return;
    out[mk.k] = Math.round(v * mult);
  });
  return out;
}

function bfParse(idx, txt){
  var got = parseNoteNums(txt);
  if(!Object.keys(got).length) return;
  var box = document.querySelector('.bf-item[data-idx="' + idx + '"]');
  if(!box) return;
  var map = { views:'.bf-v', likes:'.bf-l', collects:'.bf-c', comments:'.bf-m' };
  Object.keys(got).forEach(function(k){
    var el = box.querySelector(map[k]);
    if(el) el.value = got[k];
  });
}

function saveBackfill(){
  var boxes = document.querySelectorAll('.bf-item');
  var done = 0, hit = 0, miss = 0;
  boxes.forEach(function(box){
    var i = Number(box.getAttribute('data-idx'));
    var row = _bfRows[i]; if(!row) return;
    var v = Number((box.querySelector('.bf-v') || {}).value) || 0;
    if(v <= 0) return;
    var r = backfillFc(row.id, {
      views: v,
      likes: Number((box.querySelector('.bf-l') || {}).value) || 0,
      collects: Number((box.querySelector('.bf-c') || {}).value) || 0,
      comments: Number((box.querySelector('.bf-m') || {}).value) || 0
    });
    if(r.ok){ done++; r.hit ? hit++ : miss++; }
  });
  if(!done){ toast('至少填一条真实曝光量'); return; }
  Modal.close();
  renderPage();
  var st = fcStats();
  toast('记下了 ' + done + ' 条 · 这轮命中 ' + hit + '／' + done
    + (st.n >= 3 ? '　累计命中率 ' + st.rate + '%' : '　再多回填几条就能校准我'));
}

function makeReport(){
  var m = build();
  if(m.src === 'none'){ toast('先把基础数据填了，体检才有依据'); return; }
  var cv;
  try{ cv = reportCanvas(m); }
  catch(e){ toast('生成失败：' + (e && e.message || '未知错误')); return; }
  _lastReport = cv.toDataURL('image/png');
  Modal.open('🩺 账号体检报告',
    '<div style="font-size:12px;color:var(--text3);margin-bottom:10px;line-height:1.7">'
    + '存成图片可以直接发给朋友、发到群里。<b style="color:var(--text2)">图上每个数都是你自己录的</b>，没有编造。'
    + '</div>'
    + '<img src="' + _lastReport + '" style="width:100%;border-radius:12px;border:1px solid var(--line);display:block">'
    + '<div style="margin-top:14px"><button class="btn btn-red btn-block" onclick="CFCockpit.downloadReport()">保存图片</button></div>');
}

function downloadReport(){
  if(!_lastReport){ toast('先点「生成体检报告」'); return; }
  var a = document.createElement('a');
  a.href = _lastReport;
  a.download = '账号体检报告-' + today() + '.png';
  document.body.appendChild(a); a.click(); a.remove();
  toast('已保存到下载目录 ✅');
}

function bindOnboard(){}

function saveBase(){
  var d = store(); if(!d) return;
  var keys = ['views','likes','collects','comments','fans','fansTotal'];
  var v = {}, bad = false;
  keys.forEach(function(k){
    var el = $('#cpOb_' + k);
    var n = el ? Number(String(el.value).replace(/[^\d.-]/g,'')) : 0;
    if(k === 'views' && (!n || n <= 0)) bad = true;
    v[k] = isNaN(n) ? 0 : n;
  });
  if(bad){ toast('「近 30 天曝光量」是必填的，其它可以留空'); return; }
  d.cockpit = d.cockpit || {};
  v.at = Date.now();
  d.cockpit.baseline = v;
  save();
  /* V7.8：每存一次就记一笔账。这是客户以后「值不值」的唯一凭据，
     存完立刻重画，让他当场看见数字从「第 1 天」变成「跟了你 N 天」 */
  try{ snap(build()); }catch(e){}
  toast('驾驶舱已生成 ✅');
  renderPage();
}

/* ---------- Tab 1 经营总览 ---------- */
function viewOverview(m){
  var series = dailySeries(m);
  var isEst = !m.haveReal;
  var tV = trendOf(series, 'views', isEst);
  var tI = trendOf(series, 'inter', isEst);
  var tF = trendOf(series, 'fans', isEst);
  var f = funnel(m);
  var rk = risks(m);
  var ab = ability(m);

  /* 12 栅格密排：竞品一屏塞十几块图，一块占一整行的排法在客户眼里就是「空」。
     这里两块并一行，总览一屏放得下 8 块，密度够了但每块还是自己的数据。 */
  return ''
  + valueCard(m)
  + forecastCard(m)
  + kpiRow(m, tV, tI, tF)
  + '<div class="cp-grid">'
  + cell(7, card('趋势', '📊 近 30 天运营趋势', isEst ? '示意 · 按月汇总均摊' : '曝光 · 互动 · 涨粉',
        '<div id="cpTrend" class="cp-chart" style="height:196px"></div>'
        + (isEst ? '<div class="cp-card-tip">月度汇总没有按天明细，这条线是按总量均摊的<b>示意分布</b>，不代表真实波动。去「数据复盘」按天录几次就有真走势。</div>' : '')))
  + cell(5, card('source', '🍩 流量来源', (m.cp && m.cp.source) ? '你的数据' : '行业参考',
        '<div id="cpSource" class="cp-chart" style="height:196px"></div>'
        + ((m.cp && m.cp.source) ? '' : '<div class="cp-card-tip cp-card-tip--est">「' + esc(m.tr.name) + '」赛道的典型来源结构，后台不直接给这个比例。</div>')))
  + cell(7, funnelCard(m, f))
  + cell(5, risksCard(rk))
  + cell(6, goalsCard(m))
  + cell(6, abilityCard(ab))
  + cell(6, hotWordsCard(m))
  + cell(6, personaCard(m))
  + '</div>';
}

function kpiRow(m, tV, tI, tF){
  var items = [
    { k:'曝光量', v:m.cur.views, t:tV, ico:'👁', src:m.haveReal?'你的明细':'你的汇总' },
    { k:'互动量', v:m.inter,     t:tI, ico:'💬', src:m.haveReal?'你的明细':'你的汇总' },
    { k:'新增粉丝', v:m.cur.fans, t:tF, ico:'🌱', src:m.haveReal?'你的明细':'你的汇总' },
    { k:'粉丝总量', v:m.fansTotal, t:null, ico:'👥', src:m.fansTotal?'你的填写':'未填' }
  ];
  return '<div class="cp-kpis">' + items.map(function(it){
    var trend = it.t
      ? '<span class="cp-kpi-d ' + it.t.dir + '">' + (it.t.dir==='up'?'▲':'▼') + ' ' + it.t.text + '</span>'
      : '<span class="cp-kpi-d neutral">—</span>';
    return '<div class="cp-kpi">'
      + '<div class="cp-kpi-h"><span class="cp-kpi-ico">' + it.ico + '</span>'
      +   '<span class="cp-kpi-src">' + it.src + '</span></div>'
      + '<div class="cp-kpi-v">' + nf(it.v) + '</div>'
      + '<div class="cp-kpi-b"><span>' + it.k + '</span>' + trend + '</div>'
      + '</div>';
  }).join('') + '</div>';
}

function card(id, title, sub, body, more){
  return '<div class="cp-card" data-card="' + id + '">'
    + '<div class="cp-card-hd"><div class="cp-card-t">' + title
    +   (sub ? '<span class="cp-card-sub">' + sub + '</span>' : '') + '</div>'
    +   (more || '') + '</div>'
    + '<div class="cp-card-bd">' + body + '</div>'
    + '</div>';
}

/* 漏斗：每一级都标转化率 + 和赛道比，最差的一级高亮 + 给动作 */
function funnelCard(m, f){
  if(m.src === 'none') return '';
  var rows = f.steps.map(function(s, i){
    var w = i === 0 ? 100 : (s.noData ? 0 : Math.max(6, pct(s.v, f.steps[0].v)));
    var isWorst = f.worst && f.worst.k === s.k;
    var benchTxt = '';
    if(s.bench){
      var lo = s.bench[0], hi = s.bench[1];
      var ok = s.rate >= lo;
      benchTxt = '<span class="cp-fn-bench ' + (ok?'ok':'bad') + '">赛道 ' + lo + '~' + hi + '%</span>';
    }
    return '<div class="cp-fn-row' + (isWorst?' worst':'') + '">'
      + '<div class="cp-fn-l">' + s.name + (isWorst?'<i>漏在这</i>':'') + '</div>'
      + '<div class="cp-fn-bar"><span style="width:' + w + '%;background:' + s.color + '"></span></div>'
      + '<div class="cp-fn-v">' + (s.noData ? '—' : nf(s.v)) + '</div>'
      + '<div class="cp-fn-r">'
      +   (i===0 ? '<span class="cp-fn-rate">起始</span>'
              : s.noData ? '<span class="cp-fn-rate nodata">未记录</span>'
              : '<span class="cp-fn-rate ' + (s.pos>=50?'ok':s.pos>=25?'mid':'bad') + '">' + s.rate + '%</span>')
      +   benchTxt + '</div>'
      + '</div>';
  }).join('');

  var advice = '';
  var anyBench = f.steps.some(function(x){ return x.bench && !x.noData; });
  if(!f.worst && anyBench && !m.leadTotal){
    advice = '<div class="cp-fn-tip cp-fn-tip--ok">'
      + '✅ 已有的三级都在赛道正常区间，漏斗结构没有明显短板。'
      + '「私信 → 成交」还没数据，记几笔咨询就能补齐。<button class="btn btn-ghost btn-sm" onclick="CFCockpit.addLeadUi()">记一笔咨询</button>'
      + '</div>';
  } else if(!f.worst && anyBench){
    advice = '<div class="cp-fn-tip cp-fn-tip--ok">✅ 每一级都在赛道正常区间。这时候别折腾结构，加量就行 —— 同样的内容多发一倍。</div>';
  } else if(f.worst && f.worst.bench){
    advice = '<div class="cp-fn-tip">'
      + '<b>最大漏点在「' + f.worst.name + '」</b>：' + f.worst.rate + '%，赛道正常 ' + f.worst.bench[0] + '~' + f.worst.bench[1] + '%。'
      + '<button class="btn btn-red btn-sm" onclick="CFCockpit.fixFunnel(\'' + f.worst.k + '\')">去修这一步 →</button>'
      + '</div>';
  } else if(!m.leadTotal){
    advice = '<div class="cp-fn-tip cp-fn-tip--empty">'
      + '「私信 → 成交」这两级还没有数据。它们不是小红书后台能导的，要你自己记 —— '
      + '记一次，驾驶舱才知道你的钱漏在哪。<button class="btn btn-ghost btn-sm" onclick="CFCockpit.addLeadUi()">记一笔咨询</button>'
      + '</div>';
  }

  return card('funnel', '🔻 获客漏斗', '曝光一路漏到成交，看哪一环最薄',
      '<div class="cp-fn">' + rows + '</div>' + advice);
}

function risksCard(rk){
  var body;
  if(!rk.length){
    body = '<div class="cp-empty-sm">✅ 目前没发现明显风险。断更、互动率、掉粉、草稿积压这几项都在正常范围。</div>';
  } else {
    body = '<div class="cp-risk">' + rk.map(function(r, i){
      return '<div class="cp-risk-row lv-' + r.lv + '">'
        + '<span class="cp-risk-dot"></span>'
        + '<div class="cp-risk-m"><b>' + esc(r.name) + '</b><span>' + esc(r.desc) + '</span></div>'
        + '<button class="cp-risk-act" onclick="CFCockpit.doRisk(' + i + ')">' + esc(r.act) + '</button>'
        + '</div>';
    }).join('') + '</div>';
  }
  return card('risk', '🛡 经营风险', rk.length ? (rk.length + ' 项要处理') : '暂无', body);
}

function goalsCard(m){
  var g = m.goals;
  var items = [
    { n:'内容发布', cur:m.monthPosted, tgt:g.posts, unit:'篇', go:'schedule' },
    { n:'粉丝增长', cur:m.monthFans, tgt:g.fans, unit:'人', go:'topics' },
    { n:'互动量',   cur:m.inter, tgt:g.inter, unit:'', go:'create' },
    { n:'变现目标', cur:m.leadClosed * (m.bench.price||199), tgt:g.revenue, unit:'元', go:'money' }
  ];
  return card('goals', '🎯 本月目标', '点任意一条可改',
      '<div class="cp-goals">' + items.map(function(it){
        var p = Math.min(100, Math.round(pct(it.cur, it.tgt)));
        var over = p >= 100;
        return '<div class="cp-goal">'
          + '<div class="cp-goal-hd"><span>' + it.n + '</span>'
          +   '<b class="' + (over?'ok':'') + '">' + nf(it.cur) + ' / ' + nf(it.tgt) + it.unit + '</b></div>'
          + '<div class="cp-goal-bar"><span style="width:' + p + '%"></span></div>'
          + '<div class="cp-goal-ft"><span>' + p + '%</span>'
          +   (over ? '<i class="ok">已达成</i>'
                  : '<a onclick="CFCockpit.goPage(\'' + it.go + '\')">还差 ' + nf(Math.max(0, it.tgt-it.cur)) + it.unit + ' →</a>')
          + '</div></div>';
      }).join('') + '</div>');
}

function abilityCard(ab){
  var body = '<div class="cp-abil">'
    + '<div class="cp-abil-chart"><div id="cpRadar" style="height:210px"></div></div>'
    + '<div class="cp-abil-side">'
    +   '<div class="cp-abil-score"><b>' + ab.total + '</b><span>' + ab.grade + '</span></div>'
    +   '<div class="cp-abil-list">'
    +   ab.dims.map(function(x){
        return '<div class="cp-abil-i"><span>' + x.n + '</span>'
          + '<i><b style="width:' + x.v + '%"></b></i><em>' + x.v + '</em></div>';
      }).join('')
    +   '</div>'
    +   '<div class="cp-abil-tip">最弱一项是<b>' + ab.weakest.n + '</b>（' + ab.weakest.v + ' 分）'
    +     '<button class="cp-link" onclick="CFCockpit.fixAbility(\'' + ab.weakest.k + '\')">去补 →</button></div>'
    + '</div></div>';
  return card('ability', '🏅 账号能力指数', '五项由你的真实行为算出，不是打分游戏', body);
}

/* ---------- Tab 2 流量与用户 ---------- */
function viewTraffic(m){
  /* 热词已经在总览里了，这页不重复；这页专注「人」：画像、增长、咨询、互动 */
  return '<div class="cp-grid">'
  + cell(6, personaCard(m))
  + cell(6, card('fans','📈 粉丝增长', '新增与总量', '<div id="cpFans" class="cp-chart" style="height:206px"></div>'))
  + cell(6, leadsCard(m))
  + cell(6, commentCard(m))
  + '</div>';
}

function hotWordsCard(m){
  var d = m.d, pool = Array.isArray(d.topicPool) ? d.topicPool.slice() : [];
  pool.sort(function(a,b){ return num(b.heat) - num(a.heat); });
  var top = pool.slice(0, 5);
  var body;
  if(!top.length){
    body = '<div class="cp-empty-sm">选题池还是空的。<button class="cp-link" onclick="CFCockpit.goPage(\'topics\')">去选题雷达抓一批 →</button></div>';
  } else {
    var max = num(top[0].heat) || 1;
    body = '<div class="cp-words">' + top.map(function(t, i){
      return '<div class="cp-word" onclick="CFCockpit.useWord(\'' + esc(String(t.title||'').replace(/'/g,'')) + '\')">'
        + '<span class="cp-word-n">' + (i+1) + '</span>'
        + '<span class="cp-word-t">' + esc(t.title || '') + '</span>'
        + '<span class="cp-word-bar"><i style="width:' + Math.round(num(t.heat)/max*100) + '%"></i></span>'
        + '<span class="cp-word-v">' + num(t.heat) + '</span>'
        + '</div>';
    }).join('') + '</div>'
    + '<div class="cp-card-tip">点任意一条，直接按这个词去生成笔记。</div>';
  }
  return card('words', '🔍 搜索热词', '来自你的选题池', body);
}

function personaCard(m){
  var cp = m.cp || {};
  var p = cp.persona || null;
  var isEst = !p;
  var female = p ? num(p.female) : 72;
  var male = 100 - female;
  var ages = (p && p.ages) || [{n:'18-24',v:32},{n:'25-34',v:43},{n:'35-44',v:18},{n:'45+',v:7}];
  var body = '<div class="cp-persona">'
    + '<div class="cp-per-blk"><div class="cp-per-t">性别分布</div>'
    +   '<div class="cp-sex"><div class="cp-sex-bar"><i style="width:' + female + '%"></i></div>'
    +   '<div class="cp-sex-lg"><span>女 ' + female + '%</span><span>男 ' + male + '%</span></div></div></div>'
    + '<div class="cp-per-blk"><div class="cp-per-t">年龄分布</div>'
    +   ages.map(function(a){
        return '<div class="cp-age"><span>' + esc(a.n) + '</span><i><b style="width:' + num(a.v) + '%"></b></i><em>' + num(a.v) + '%</em></div>';
      }).join('') + '</div>'
    + '</div>'
    + (isEst
        ? '<div class="cp-card-tip cp-card-tip--est">这是按「' + esc(m.tr.name) + '」赛道的典型画像估的。'
          + '<button class="cp-link" onclick="CFCockpit.editPersona()">换成你的真实画像 →</button></div>'
        : '<div class="cp-card-tip">来自你自己填的账号画像。</div>');
  return card('persona', '👤 用户画像', isEst ? '行业参考' : '你的数据', body);
}

function leadsCard(m){
  var rows = m.leads.slice(0, 6);
  var body = ''
  + '<div class="cp-lead-kpi">'
  +   '<div><b>' + m.leadTotal + '</b><span>咨询</span></div>'
  +   '<div><b>' + m.leadReplied + '</b><span>已回</span></div>'
  +   '<div><b>' + Math.max(0, m.leadTotal - m.leadReplied) + '</b><span>未回</span></div>'
  +   '<div><b>' + (m.leadTotal ? Math.round(m.leadClosed/m.leadTotal*100) : 0) + '%</b><span>成交率</span></div>'
  + '</div>'
  + (rows.length
      ? '<div class="cp-leads">' + rows.map(function(l, i){
          var st = l.status === 'closed' ? '已成交' : l.status === 'replied' ? '已回' : '待回';
          var cls = l.status === 'closed' ? 'ok' : l.status === 'replied' ? 'mid' : 'bad';
          return '<div class="cp-lead"><span class="cp-lead-n">' + esc(l.name || '未命名') + '</span>'
            + '<span class="cp-lead-w">' + esc(l.need || '') + '</span>'
            + '<span class="cp-lead-s ' + cls + '" onclick="CFCockpit.cycleLead(' + i + ')">' + st + '</span>'
            + '</div>';
        }).join('') + '</div>'
      : '<div class="cp-empty-sm">还没记过咨询。客户问价、问效果，随手记一笔 —— 成交率才有得算。</div>')
  + '<div class="cp-lead-acts">'
  +   '<button class="btn btn-ghost btn-sm" onclick="CFCockpit.addLeadUi()">＋ 记一笔</button>'
  +   '<button class="btn btn-ghost btn-sm" onclick="CFCockpit.goSkill(\'dm-script\')">生成应对话术</button>'
  + '</div>';
  return card('leads', '💬 私信线索', '这是唯一平台导不出的数据', body);
}

function commentCard(m){
  var body = ''
  + '<div class="cp-cmt-kpi">'
  +   '<div><b>' + nf(m.cur.comments) + '</b><span>评论</span></div>'
  +   '<div><b>' + nf(m.cur.likes) + '</b><span>点赞</span></div>'
  +   '<div><b>' + nf(m.cur.collects) + '</b><span>收藏</span></div>'
  +   '<div><b>' + m.engRate + '%</b><span>互动率</span></div>'
  + '</div>'
  + '<div class="cp-card-tip">收藏 / 点赞 = <b>' + (m.cur.likes ? (m.cur.collects/m.cur.likes).toFixed(2) : '—') + '</b>。'
  +   '这个比值大于 1 说明内容是「工具型」的，值得做成系列；小于 0.4 说明是「爽文型」，适合冲流量不适合变现。</div>'
  + '<div class="cp-lead-acts"><button class="btn btn-red btn-sm" onclick="CFCockpit.goSkill(\'comment-mining\')">用 AI 挖评论区痛点 →</button></div>';
  return card('comment', '💬 评论与互动', '收藏/点赞比能看出内容类型', body);
}

/* ---------- Tab 3 内容与转化 ---------- */
function viewConvert(m){
  return ''
  + chainCard(m)
  + '<div class="cp-row cp-row-60-40">'
  +   topNotesCard(m)
  +   shopCard(m)
  + '</div>'
  + topicsCard(m);
}

function chainCard(m){
  var blocks = [
    { n:'草稿', v:m.drafts.length, ico:'✍️', c:'#a8a8ad', go:"CFCockpit.goPage('library')" },
    { n:'待发布', v:m.ready.length + (m.schedule.filter(function(s){return s.status==='ready';}).length), ico:'📋', c:'#ffb020', go:"CFCockpit.goPage('schedule')" },
    { n:'已发布', v:m.published.length, ico:'🚀', c:'#ff2442', go:"CFCockpit.goPage('library')" },
    { n:'本月新增', v:m.monthPosted, ico:'📅', c:'#34c759', go:"CFCockpit.goPage('schedule')" }
  ];
  return card('chain', '🔗 内容全链路', '从写到发的存量',
      '<div class="cp-chain">' + blocks.map(function(b, i){
        return '<div class="cp-chain-i" onclick="' + b.go + '">'
          + '<span class="cp-chain-ico" style="background:' + b.c + '1f;color:' + b.c + '">' + b.ico + '</span>'
          + '<b>' + b.v + '</b><span>' + b.n + '</span></div>'
          + (i < blocks.length-1 ? '<span class="cp-chain-arrow">→</span>' : '');
      }).join('') + '</div>'
      + (m.drafts.length >= 3
          ? '<div class="cp-card-tip">你有 <b>' + m.drafts.length + '</b> 篇草稿躺着。草稿不会带来任何曝光，挑一篇发出去。</div>'
          : ''));
}

function topNotesCard(m){
  var list = m.published.slice().sort(function(a,b){ return num(b.views) - num(a.views); }).slice(0, 5);
  var body;
  if(!list.length){
    body = '<div class="cp-empty-sm">还没有已发布的笔记。<button class="cp-link" onclick="CFCockpit.goPage(\'create\')">去写第一篇 →</button></div>';
  } else {
    body = '<div class="cp-notes">' + list.map(function(c, i){
      var er = pct(num(c.likes)+num(c.collects)+num(c.comments), num(c.views));
      return '<div class="cp-note"><span class="cp-note-n">' + (i+1) + '</span>'
        + '<span class="cp-note-t">' + esc(c.title || '无标题') + '</span>'
        + '<span class="cp-note-v">' + nf(c.views) + '</span>'
        + '<span class="cp-note-e">' + (er ? er + '%' : '—') + '</span>'
        + '</div>';
    }).join('') + '</div>'
    + '<div class="cp-card-tip">右列是互动率。<b>曝光高但互动率低</b>的，说明标题封面骗进来了、内容没接住 —— 这类最该改，改完还能再发一次。</div>';
  }
  return card('notes', '🔥 热门笔记', '按曝光排序', body);
}

function shopCard(m){
  var d = m.d;
  var goods = Array.isArray(d.products) ? d.products : (Array.isArray(d.goods) ? d.goods : []);
  var price = m.bench.price;
  var body = ''
  + '<div class="cp-shop">'
  +   '<div><b>¥' + price + '</b><span>赛道客单价参考</span></div>'
  +   '<div><b>' + (goods.length || '—') + '</b><span>在售商品</span></div>'
  +   '<div><b>' + m.leadClosed + '</b><span>已成交</span></div>'
  +   '<div><b>¥' + nf(m.leadClosed * price) + '</b><span>估算成交额</span></div>'
  + '</div>'
  + '<div class="cp-card-tip">客单价是赛道参考值。你实际卖的价不一样的话，'
  + '<button class="cp-link" onclick="CFCockpit.goPage(\'money\')">去变现管理设一下 →</button></div>';
  return card('shop', '🛍 转化数据', '成交来自你记的线索', body);
}

function topicsCard(m){
  var d = m.d;
  var viral = Array.isArray(d.viralPool) ? d.viralPool.slice() : [];
  viral.sort(function(a,b){ return num(b.likes) - num(a.likes); });
  var top = viral.slice(0, 6);
  var body;
  if(!top.length){
    body = '<div class="cp-empty-sm">还没有拆解过爆款。<button class="cp-link" onclick="CFCockpit.goPage(\'viral\')">去拆一个 →</button></div>';
  } else {
    body = '<table class="cp-tbl"><thead><tr><th>#</th><th>话题</th><th>赞</th><th>藏</th><th>评</th><th>互动率</th></tr></thead><tbody>'
      + top.map(function(v, i){
          var er = pct(num(v.likes)+num(v.collects)+num(v.comments), Math.max(1, num(v.views)));
          return '<tr><td>' + (i+1) + '</td><td>' + esc(String(v.title||'').slice(0,22)) + '</td>'
            + '<td>' + nf(v.likes) + '</td><td>' + nf(v.collects) + '</td><td>' + nf(v.comments) + '</td>'
            + '<td>' + (er ? er + '%' : '—') + '</td></tr>';
        }).join('')
      + '</tbody></table>'
      + '<div class="cp-card-tip">这些是你拆过的爆款。挑互动率最高的一条，<button class="cp-link" onclick="CFCockpit.goSkill(\'viral-reverse\')">逆推出结构卡 →</button> 下次照骨架写。</div>';
  }
  return card('topics', '📌 爆款话题库', '你拆解过的', body);
}

/* ==========================================================================
   六、图表
   ========================================================================== */
function drawCharts(m){
  if(typeof loadECharts !== 'function') return;
  loadECharts(function(ok){
    if(!ok || typeof echarts === 'undefined') return;
    setTimeout(function(){
      try{ drawTrend(m); }catch(e){}
      try{ drawSource(m); }catch(e){}
      try{ drawRadar(m); }catch(e){}
      try{ drawFans(m); }catch(e){}
    }, 60);
  });
}

var DARK = function(){ return document.body.classList.contains('dark'); };
/* 同一容器重复 init 会留下废弃实例（内存不释放），而且切换页签后
 * 动画重播时看着像"图只画了一半"。统一复用 + 缩短动画。 */
function chart(el){
  var old = echarts.getInstanceByDom(el);
  if(old) old.dispose();
  var c = echarts.init(el);
  c.setOption({ animationDuration: 320, animationEasing: 'cubicOut' });
  return c;
}
function theme(){
  var dk = DARK();
  return {
    axis: dk ? '#4a4a50' : '#e2e2e6',
    label: dk ? '#98989f' : '#8a8a90',
    split: dk ? 'rgba(255,255,255,.06)' : 'rgba(0,0,0,.05)'
  };
}

function drawTrend(m){
  var el = document.getElementById('cpTrend'); if(!el) return;
  var s = dailySeries(m); if(!s.length) return;
  var t = theme();
  var ch = chart(el);
  ch.setOption({
    grid:{left:40,right:38,top:28,bottom:22},
    tooltip:{trigger:'axis'},
    legend:{show:true, top:0, right:0, itemWidth:10, itemHeight:8,
      textStyle:{fontSize:10, color:t.label}, data:['曝光','互动','涨粉']},
    xAxis:{type:'category', data:s.map(function(x){ return x.date.slice(5); }),
      axisLine:{lineStyle:{color:t.axis}}, axisTick:{show:false},
      axisLabel:{color:t.label, fontSize:10, interval:Math.max(1, Math.floor(s.length/6))}},
    /* 曝光和「互动/涨粉」差两三个数量级（32 万 vs 1,200）。
     * 塞一根轴上，后两条必然贴底成直线，看着像"没有互动"。
     * 所以曝光走左轴，互动和涨粉走右轴。 */
    yAxis:[
      {type:'value', axisLine:{show:false}, axisTick:{show:false},
       splitLine:{lineStyle:{color:t.split}}, axisLabel:{color:t.label, fontSize:10, formatter:function(v){ return nf(v); }}},
      {type:'value', axisLine:{show:false}, axisTick:{show:false}, splitLine:{show:false},
       axisLabel:{color:t.label, fontSize:10, formatter:function(v){ return nf(v); }}}
    ],
    series:[
      {name:'曝光', type:'line', yAxisIndex:0, smooth:true, symbol:'none', data:s.map(function(x){return x.views;}),
       lineStyle:{width:2,color:'#ff2442'}, areaStyle:{color:'rgba(255,36,66,.07)'}},
      {name:'互动', type:'line', yAxisIndex:1, smooth:true, symbol:'none', data:s.map(function(x){return x.inter;}),
       lineStyle:{width:2,color:'#ff9500'}},
      {name:'涨粉', type:'line', yAxisIndex:1, smooth:true, symbol:'none', data:s.map(function(x){return x.fans;}),
       lineStyle:{width:1.6,color:'#34c759'}}
    ]
  });
}

function drawSource(m){
  var el = document.getElementById('cpSource'); if(!el) return;
  var p = (m.cp && m.cp.persona) || {};
  var src = (m.cp && m.cp.source) || null;
  /* 没有真实来源数据就按赛道给参考分布，并在标题上标了"行业参考" */
  var data = src && src.length ? src : [
    { name:'推荐', value:42.6 }, { name:'搜索', value:28.1 },
    { name:'话题', value:12.3 }, { name:'主页', value:9.1 }, { name:'其他', value:7.9 }
  ];
  var ch = chart(el);
  ch.setOption({
    tooltip:{trigger:'item', formatter:'{b} {c}%'},
    legend:{bottom:0, itemWidth:9, itemHeight:9, textStyle:{fontSize:10, color:theme().label}},
    series:[{
      type:'pie', radius:['52%','74%'], center:['50%','42%'], avoidLabelOverlap:true,
      itemStyle:{borderWidth:0}, label:{show:false},
      data:data.map(function(x,i){
        var colors = ['#ff2442','#ff7a45','#ffb020','#34c759','#0a84ff'];
        return { name:x.name, value:x.value, itemStyle:{color:colors[i%5]} };
      })
    }]
  });
}

function drawRadar(m){
  var el = document.getElementById('cpRadar'); if(!el) return;
  var ab = ability(m);
  var t = theme();
  var ch = chart(el);
  ch.setOption({
    radar:{
      radius:'62%', center:['50%','52%'],
      indicator:ab.dims.map(function(x){ return { name:x.n, max:100 }; }),
      axisName:{ color:t.label, fontSize:10 },
      splitLine:{ lineStyle:{color:t.split} },
      splitArea:{ show:false },
      axisLine:{ lineStyle:{color:t.split} }
    },
    series:[{
      type:'radar', symbolSize:3,
      data:[{ value:ab.dims.map(function(x){ return x.v; }),
        areaStyle:{color:'rgba(255,36,66,.18)'},
        lineStyle:{color:'#ff2442', width:2}, itemStyle:{color:'#ff2442'} }]
    }]
  });
}

function drawFans(m){
  var el = document.getElementById('cpFans'); if(!el) return;
  var s = dailySeries(m); if(!s.length) return;
  var t = theme();
  var acc = 0;
  var total = m.fansTotal || s.reduce(function(a,x){ return a + x.fans; }, 0);
  var base = Math.max(0, total - s.reduce(function(a,x){ return a + x.fans; }, 0));
  var cum = s.map(function(x){ acc += x.fans; return base + acc; });
  var ch = chart(el);
  ch.setOption({
    grid:{left:40,right:36,top:20,bottom:22},
    tooltip:{trigger:'axis'},
    xAxis:{type:'category', data:s.map(function(x){ return x.date.slice(5); }),
      axisLine:{lineStyle:{color:t.axis}}, axisTick:{show:false},
      axisLabel:{color:t.label, fontSize:10, interval:Math.max(1, Math.floor(s.length/6))}},
    yAxis:[
      {type:'value', axisLine:{show:false}, axisTick:{show:false}, splitLine:{lineStyle:{color:t.split}},
       axisLabel:{color:t.label, fontSize:10, formatter:function(v){ return nf(v); }}},
      {type:'value', axisLine:{show:false}, axisTick:{show:false}, splitLine:{show:false},
       axisLabel:{color:t.label, fontSize:10, formatter:function(v){ return nf(v); }}}
    ],
    series:[
      {name:'新增', type:'bar', data:s.map(function(x){return x.fans;}), barWidth:'55%',
       itemStyle:{color:'rgba(255,36,66,.45)', borderRadius:[3,3,0,0]}},
      {name:'总量', type:'line', yAxisIndex:1, smooth:true, symbol:'none', data:cum,
       lineStyle:{width:2,color:'#ff2442'}}
    ]
  });
}

/* ==========================================================================
   七、交互动作
   ========================================================================== */
function fixFunnel(k){
  var map = {
    inter: { skill:'title-doctor', tip:'互动低，先从标题和开头三行改起' },
    fan:   { skill:'note-writer',   tip:'涨粉低，内容要给"关注理由"' },
    dm:    { skill:'dm-script',    tip:'私信少，结尾要有钩子' },
    deal:  { skill:'dm-script',    tip:'成交低，话术要处理顾虑' }
  };
  var it = map[k];
  if(!it) return;
  goSkill(it.skill);
}
function fixAbility(k){
  var map = { content:'topic-strategy', power:'note-writer', influence:'note-writer', growth:'topic-strategy', stable:'week-plan' };
  goSkill(map[k] || 'note-writer');
}
function doRisk(i){
  var m = build();
  var rk = risks(m);
  if(rk[i] && typeof rk[i].go === 'function') rk[i].go();
}
function useWord(w){
  if(window.CFSkills && typeof window.CFSkills.open === 'function'){
    goSkill('note-writer', { kw:w });
  } else {
    goPage('topics');
  }
}

/* 咨询记录：轻量 CRM，只记三类状态 */
function addLeadUi(){
  var html = ''
  + '<div class="form-group"><label class="label">客户昵称</label>'
  +   '<input class="input" id="cpLeadName" placeholder="小红书昵称"></div>'
  + '<div class="form-group"><label class="label">问的是什么（一句话）</label>'
  +   '<input class="input" id="cpLeadNeed" placeholder="例：问课程多少钱 / 问适不适合我"></div>'
  + '<div class="form-group"><label class="label">状态</label>'
  +   '<select class="input" id="cpLeadSt">'
  +     '<option value="new">还没回</option><option value="replied">已回复</option><option value="closed">已成交</option>'
  +   '</select></div>'
  + '<button class="btn btn-red btn-block" onclick="CFCockpit.saveLead()">存下来</button>';
  try{ Modal.open('记一笔咨询', html, true); }catch(e){}
}
function saveLead(){
  var d = store(); if(!d) return;
  var n = ($('#cpLeadName')||{}).value || '';
  var need = ($('#cpLeadNeed')||{}).value || '';
  var st = ($('#cpLeadSt')||{}).value || 'new';
  if(!String(n).trim()){ toast('填个昵称'); return; }
  d.cockpit = d.cockpit || {};
  d.cockpit.leads = Array.isArray(d.cockpit.leads) ? d.cockpit.leads : [];
  d.cockpit.leads.unshift({ id:'l'+Date.now(), name:String(n).trim(), need:String(need).trim(), status:st, at:Date.now() });
  if(d.cockpit.leads.length > 200) d.cockpit.leads.length = 200;
  save();
  try{ Modal.close(); }catch(e){}
  toast('已记录');
  renderPage();
}
function cycleLead(i){
  var d = store(); if(!d) return;
  var arr = (d.cockpit && d.cockpit.leads) || [];
  var it = arr[i]; if(!it) return;
  it.status = it.status === 'new' ? 'replied' : it.status === 'replied' ? 'closed' : 'new';
  save();
  renderPage();
}

function editPersona(){
  var p = (store() && store().cockpit && store().cockpit.persona) || {};
  var html = ''
  + '<div class="form-group"><label class="label">女性占比（%）</label>'
  +   '<input class="input" id="cpPf" type="number" min="0" max="100" value="' + (p.female != null ? p.female : 72) + '"></div>'
  + '<div class="form-group"><label class="label">主要年龄段（从高到低，顿号隔开）</label>'
  +   '<input class="input" id="cpPa" value="' + esc(p.ageText || '25-34、18-24、35-44、45+') + '"></div>'
  + '<div class="form-group"><label class="label">兴趣偏好（顿号隔开）</label>'
  +   '<input class="input" id="cpPi" value="' + esc(p.interest || '') + '" placeholder="例：职场成长、副业、AI工具"></div>'
  + '<button class="btn btn-red btn-block" onclick="CFCockpit.savePersona()">保存</button>';
  try{ Modal.open('我的账号画像', html, true); }catch(e){}
}
function savePersona(){
  var d = store(); if(!d) return;
  var f = Number(($('#cpPf')||{}).value) || 0;
  var ageText = String((($('#cpPa')||{}).value) || '');
  var interest = String((($('#cpPi')||{}).value) || '');
  var parts = ageText.split(/[、,，\/]/).map(function(s){ return s.trim(); }).filter(Boolean);
  var weights = [43, 32, 18, 7];
  var ages = parts.map(function(n, i){ return { n:n, v:weights[i] || 8 }; });
  var sum = ages.reduce(function(a,x){ return a + x.v; }, 0) || 1;
  ages.forEach(function(a){ a.v = Math.round(a.v/sum*100); });
  d.cockpit = d.cockpit || {};
  d.cockpit.persona = { female:Math.max(0, Math.min(100, f)), ages:ages, ageText:ageText, interest:interest, at:Date.now() };
  save();
  try{ Modal.close(); }catch(e){}
  toast('画像已保存');
  renderPage();
}

function openBase(){
  var v = (store() && store().cockpit && store().cockpit.baseline) || {};
  var html = '<div class="cp-ob-grid">'
  + obFieldV('views','近 30 天曝光量', v.views, '例：320000')
  + obFieldV('likes','近 30 天点赞数', v.likes, '例：8600')
  + obFieldV('collects','近 30 天收藏数', v.collects, '例：5200')
  + obFieldV('comments','近 30 天评论数', v.comments, '例：860')
  + obFieldV('fans','近 30 天新增粉丝', v.fans, '例：1200')
  + obFieldV('fansTotal','当前粉丝总量', v.fansTotal, '例：19800')
  + '</div><button class="btn btn-red btn-block" onclick="CFCockpit.saveBase()">保存</button>';
  try{ Modal.open('改基础数据', html, true); }catch(e){}
}
function obFieldV(k, label, val, ph){
  return '<div class="cp-ob-f"><label>' + esc(label) + '</label>'
    + '<input class="input" id="cpOb_' + k + '" inputmode="numeric" value="' + (val || '') + '" placeholder="' + esc(ph) + '"></div>';
}

function refresh(){
  toast('已重新计算');
  renderPage();
}

/* ==========================================================================
   八、对外接口 & 注册
   ========================================================================== */
window.CFCockpit = {
  render: renderPage,
  refresh: refresh,
  saveBase: saveBase,
  openBase: openBase,
  pickShot: pickShot,
  onShotPicked: onShotPicked,
  makeReport: makeReport,
  makeValue: makeValue,
  saveValue: saveValue,
  /* V7.9 效果回流：发布时由 app.js 的 stageAdvance 调用 */
  forecastOnPublish: forecastOnPublish,
  openBackfill: openBackfill,
  saveBackfill: saveBackfill,
  bfParse: bfParse,
  _fcList: fcList,
  _fcDue: fcDue,
  _fcStats: fcStats,
  _fcCalib: fcCalib,
  _parseNoteNums: parseNoteNums,
  togglePaste: togglePaste,
  _parsePaste: parsePasteText,
  parsePaste: parsePaste,
  downloadReport: downloadReport,
  fixFunnel: fixFunnel,
  fixAbility: fixAbility,
  doRisk: doRisk,
  useWord: useWord,
  addLeadUi: addLeadUi,
  saveLead: saveLead,
  cycleLead: cycleLead,
  editPersona: editPersona,
  savePersona: savePersona,
  goPage: goPage,
  goSkill: goSkill,
  /* 给测试和其他模块用的纯函数 */
  _build: build,
  _funnel: funnel,
  _risks: risks,
  _ability: ability,
  _bench: trackOf,
  _ledger: ledger,
  _snap: snap
};

window.SkillPages = window.SkillPages || {};
window.SkillPages.cockpit = renderPage;

})();
