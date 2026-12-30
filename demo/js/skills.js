/* ==========================================================================
   Crazy Friday · 小红书 AI 运营工作台
   V7.0 技能中心（Skill Center）
   --------------------------------------------------------------------------
   为什么要这一层：
   过去所有 AI 能力都硬编码在 27 个页面里 —— 每加一个玩法就要改一次 app.js，
   提示词写死在函数里，客户改不了、加不了、也串不起来。
   2026 年这批开源玩法的共同点是「技能化」：一个技能 = 角色 + 判断规则 +
   输出格式，可插拔、可组合、可自己写。

   这一层的三件事：
   ① 技能包（Skill）—— 把提示词抽成结构化数据，内置 14 个，支持自己导入
   ② 上下文注入 —— 每个技能执行前自动带上：账号赛道 / 人设 / 知识库 /
      范文库 / 爆款结构卡。这是裸的开源 skill 不具备的，也是本工作台的护城河
   ③ 链式编排 —— 上一步的产出可以直接喂给下一步，中间可审可改可停

   设计约束（红线）：
   - 不修改 Store 的数据结构，自定义技能单独存 localStorage（按 uid 隔离）
   - 不接管任何现有页面，仅注册 window.SkillPages.skills
   - 演示模式（?demo=1）下全部功能可用，遵循既有 AI 配额
   ========================================================================== */
(function(){
'use strict';
if(window.__CF_SKILLS__) return;
window.__CF_SKILLS__ = true;

/* ---------- 小工具 ---------- */
function _s(v){ return String(v == null ? '' : v); }
function _esc(t){
  return _s(t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
               .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
function _md(t){
  try{
    if(typeof marked !== 'undefined' && typeof DOMPurify !== 'undefined'){
      return DOMPurify.sanitize(marked.parse(_s(t)));
    }
  }catch(e){}
  return '<div style="white-space:pre-wrap">' + _esc(t) + '</div>';
}
function _uid(){
  try{ if(typeof getUid === 'function') return getUid(); }catch(e){}
  return 'local';
}
function _lsGet(k, dft){
  try{ var r = localStorage.getItem(k); return r ? JSON.parse(r) : dft; }catch(e){ return dft; }
}
function _lsSet(k, v){
  try{ localStorage.setItem(k, JSON.stringify(v)); return true; }catch(e){ return false; }
}
function _toast(m){
  try{ if(typeof Toast === 'function'){ Toast(m); return; } }catch(e){}
  console.log('[skill]', m);
}
function _store(){ try{ return (typeof Store !== 'undefined') ? Store : null; }catch(e){ return null; } }

/* ---------- 上下文注入 ----------
 * 这是 V7.0 的核心：每个技能执行前，把「只有这个账号才知道的东西」拼进去。
 * 返回 { text, badges }，badges 用于在界面上明示"这次带上了什么"，
 * 让客户看见工作台和裸 ChatGPT 的差别，而不是只听说。 */
function buildCtx(opts){
  opts = opts || {};
  var parts = [], badges = [];
  var st = _store();
  var data = (st && st.data) ? st.data : {};

  // ① 账号赛道 / 人设 / 目标 / 粉丝量
  try{
    if(typeof accountContextBrief === 'function'){
      var brief = accountContextBrief();
      if(brief){ parts.push('【这个账号】' + brief); badges.push('账号资料'); }
    }
  }catch(e){}

  // ② 个人知识库：作者自己的框架、概念、话术
  try{
    var kn = (data.knowledge || []).filter(function(x){ return x && x.title; }).slice(0, 8);
    if(kn.length && opts.useKnowledge !== false){
      parts.push('【作者存进知识库的专业框架 / 常用概念 —— 必须贴合这套说法，不要退回通用科普口吻】\n'
        + kn.map(function(x){
            return '- ' + _s(x.title).slice(0,40) + '：' + _s(x.body).replace(/\s+/g,' ').slice(0,180);
          }).join('\n'));
      badges.push('知识库 ' + kn.length + ' 条');
    }
  }catch(e){}

  // ③ 范文库：学句式节奏，不抄内容
  try{
    var ss = (typeof getStyleSamples === 'function') ? getStyleSamples() : (data.styleSamples || []);
    if(ss && ss.length && opts.useSamples !== false){
      parts.push('【作者自己的范文 —— 学她的句式、人称、分段、口头禅；不要抄里面的具体内容】\n'
        + ss.slice(0,3).map(function(s){
            return _s(s && s.body).slice(0,300);
          }).filter(Boolean).join('\n---\n'));
      badges.push('范文 ' + Math.min(ss.length,3) + ' 篇');
    }
  }catch(e){}

  // ④ 爆款结构卡（V7.1 写入，这里只读；没有就跳过，不占位置）
  try{
    var cards = (data.viralCards || []).filter(function(c){ return c && c.title; }).slice(0, 3);
    if(cards.length){
      parts.push('【这个赛道已验证的爆款结构（照着骨架写，换掉血肉）】\n'
        + cards.map(function(c){
            return '- 《' + _s(c.title).slice(0,30) + '》骨架：' + _s(c.skeleton).slice(0,160);
          }).join('\n'));
      badges.push('结构卡 ' + cards.length + ' 张');
    }
  }catch(e){}

  // ⑤ 风格指纹（V7.1 写入）—— 让 AI 写得像作者，而不是像 AI
  try{
    var fp = data.styleFp;
    if(fp && fp.brief){
      parts.push('【作者的写作指纹 —— 必须模仿这些特征，写出来要像她本人】\n' + fp.brief);
      badges.push('风格指纹');
    }
  }catch(e){}

  return { text: parts.join('\n\n'), badges: badges };
}

/* ==========================================================================
   内置技能
   每个技能：id / name / ico / cat / desc / when / inputs / sys / prompt
   prompt(v, ctx) 返回最终提示词；ctx 是 buildCtx 拼好的上下文
   ========================================================================== */
var CATS = ['全部','选题','写作','诊断','视觉','转化','系统'];

/* 分类栏要跟着技能库走：用户导入的技能分类是「我的」，
 * 如果分类栏不动态补这一项，他只能去「全部」里翻自己刚导的东西。 */
function catsList(){
  var base = ['全部','选题','写作','诊断','视觉','转化','系统'];
  var hasMine = false;
  try{ hasMine = getCustom().length > 0; }catch(e){}
  if(hasMine) base.splice(1, 0, '我的');
  return base;
}

var BUILTIN = [

/* ---------- 1 选题策略 ---------- */
{
  id:'topic-strategy', name:'选题策略', ico:'🧭', cat:'选题',
  desc:'给一个方向词，出一批「有搜索量、你能写、不撞车」的选题',
  when:'每周一规划本周内容时',
  inputs:[
    {k:'dir', label:'方向词 / 赛道细分', ph:'如：通勤穿搭、空气炸锅减脂餐、装修避坑', req:true},
    {k:'n',   label:'要几个选题', type:'select', options:['8 个','12 个','20 个'], dft:'12 个'}
  ],
  sys:'你是小红书选题策略师。你的判断依据是「搜索意图 + 竞争度 + 作者产能」，不是拍脑袋想标题。',
  prompt:function(v, ctx){
    return ctx + '\n\n'
    + '请为小红书「' + v.dir + '」方向做一批选题。数量：' + (v.n || '12 个') + '。\n\n'
    + '每个选题必须按这个格式，一行一个，用「|」分隔：\n'
    + '选题名 | 搜索意图（用户搜这个词时到底想要什么）| 竞争度（低/中/高）| 建议形式（图文/视频/清单/对比/教程）| 它解决的具体卡点\n\n'
    + '然后单独给两段：\n'
    + '【优先发这 3 个】按「搜索需求 ÷ 竞争度」从高到低挑 3 个，每个说一句为什么。\n'
    + '【别碰的】列 2 个看起来热但作者写不出差异化的方向，说明原因。\n\n'
    + '硬性要求：选题必须具体到能直接开写，禁止出现「干货」「分享」「指南」这类空词做主语。';
  }
},

/* ---------- 2 标题体检 ---------- */
{
  id:'title-doctor', name:'标题体检', ico:'🩺', cat:'诊断',
  desc:'把标题逐条拆开打分，指出「没人点」的真实原因，并给改法',
  when:'写完标题拿不准，或者点击率一直上不去',
  inputs:[
    {k:'titles', label:'把标题贴进来（一行一条，1-10 条）', type:'area', rows:6, ph:'每天带饭第 30 天，同事问我是不是请了厨师', req:true}
  ],
  sys:'你是小红书标题诊断师，眼光挑剔、说人话、不讨好作者。你的标准是「用户刷过去的 0.5 秒里，凭什么停下来」。',
  prompt:function(v, ctx){
    return ctx + '\n\n'
    + '请体检下面这些小红书标题：\n' + v.titles + '\n\n'
    + '输出一张 markdown 表格，列：原标题 | 得分(0-100) | 致命问题 | 改法 A | 改法 B\n\n'
    + '打分维度（心里按这个算，不用逐条写出来）：有没有具体数字或场景、有没有反常识钩子、'
    + '有没有把受众喊出来、有没有许以收益、有没有 AI 味套话、长度是否 14-20 字。\n\n'
    + '改法要求：A 版保留原意换钩子；B 版换一个更狠的角度。两版都必须能直接发，不要写"可以尝试…"这种半成品。\n\n'
    + '最后补两段：\n'
    + '【这批标题的通病】一句话点出共性问题，别客气。\n'
    + '【你自己最常用但不自知的套路】如果从标题里能看出来，直接说。';
  }
},

/* ---------- 3 笔记成稿 ---------- */
{
  id:'note-writer', name:'笔记成稿', ico:'✍️', cat:'写作',
  desc:'从卖点到标题、正文、标签，一次出可直接发的成稿',
  when:'选题定了，要落成一篇能发的笔记',
  inputs:[
    {k:'topic', label:'这篇写什么', ph:'如：带饭第 30 天，我怎么把备菜压到 40 分钟', req:true},
    {k:'point', label:'必须说到的点（可留空）', type:'area', rows:3, ph:'备菜顺序、工具、成本、避坑'},
    {k:'style', label:'语气', type:'select', options:['像跟朋友聊天','冷静专业','有点毒舌','温柔姐姐','干练效率型'], dft:'像跟朋友聊天'}
  ],
  sys:'你是小红书笔记操盘手。你写的稿子读起来必须像真人坐在对面说话，不像 AI 在交作业。',
  prompt:function(v, ctx){
    return ctx + '\n\n'
    + '写一篇小红书笔记。主题：' + v.topic + '\n'
    + (v.point ? '必须覆盖：' + v.point + '\n' : '')
    + '语气：' + (v.style || '像跟朋友聊天') + '\n\n'
    + '严格按这个结构输出：\n'
    + '【标题】3 个备选，一行一个，14-20 字，带具体数字或场景\n'
    + '【正文】500-700 字，4-5 段。第一段两句话内必须抓住人，最后一段引导互动（不要用"你们觉得呢"这种烂梗）\n'
    + '【标签】6-8 个，第一个是主关键词\n'
    + '【封面一句话】不超过 10 个字\n\n'
    + '禁令：不用"姐妹们"开头、不用"今天给大家分享"、不用"希望对你有帮助"、不排比堆砌、'
    + '不写"首先其次最后"、每段不超过 4 行。允许口语、允许断句、允许一点点不完美。';
  }
},

/* ---------- 4 热点借势 ---------- */
{
  id:'trend-hook', name:'热点借势', ico:'🔥', cat:'选题',
  desc:'把今天的热点拐到你自己的赛道上来，给 3 个切入角度',
  when:'看到热搜/热点，想蹭但不知道怎么蹭得不尴尬',
  inputs:[
    {k:'trend', label:'热点是什么', type:'area', rows:3, ph:'如：某某剧大结局 / 某地降温 / 某款产品被曝光', req:true},
    {k:'biz', label:'你卖什么 / 你的赛道（留空则用账号资料）', ph:'如：一人公司AI课程'}
  ],
  sys:'你是热点借势策划。你只做「拐得自然」的借势，硬蹭的宁可不要。',
  prompt:function(v, ctx){
    return ctx + '\n\n'
    + '热点：' + v.trend + '\n'
    + (v.biz ? '我的业务：' + v.biz + '\n' : '')
    + '\n给出 3 个切入角度，每个包含：\n'
    + '角度名 | 从热点的哪个侧面切 | 第一句话怎么写 | 风险（会不会被骂/会不会跑题）\n\n'
    + '再从 3 个里挑最稳的一个，直接写成一篇完整笔记（标题 2 个 + 正文 400-600 字 + 标签 6 个）。\n\n'
    + '硬性要求：正文里必须真的提到热点本身，不能只是开头蹭一句后面全是广告。';
  }
},

/* ---------- 5 封面文案 ---------- */
{
  id:'cover-copy', name:'封面文案', ico:'🎨', cat:'视觉',
  desc:'出 6 条能当封面的短文案 + 构图和配色建议',
  when:'图做好了，但封面上不知道该写哪几个字',
  inputs:[
    {k:'topic', label:'这篇讲什么', ph:'如：出租屋改造 30 平', req:true},
    {k:'tone', label:'想要的感觉', type:'select', options:['冲击力强（大字报）','干净高级','温暖治愈','专业可信','反差搞怪'], dft:'冲击力强（大字报）'}
  ],
  sys:'你是小红书封面文案设计师。你知道封面上最多只能被读到 6-8 个字，多一个字都是浪费。',
  prompt:function(v, ctx){
    return ctx + '\n\n'
    + '为「' + v.topic + '」出封面文案，风格：' + (v.tone || '冲击力强') + '\n\n'
    + '输出 6 条，每条一行，格式：\n'
    + '文案（严格 ≤10 字）| 它戳的是什么心理 | 主字放大哪 2-3 个字 | 配色建议\n\n'
    + '再补两段：\n'
    + '【构图】人物/主体放哪、字放哪、留白多少，用一句话描述清楚到能直接照着摆。\n'
    + '【别写这个】列 2 条常见但无效的封面文案套路，说明为什么无效。';
  }
},

/* ---------- 6 图文卡片脚本 ---------- */
{
  id:'card-script', name:'图文卡片脚本', ico:'🖼️', cat:'视觉',
  desc:'把一篇内容拆成 6 页轮播卡的逐页文案',
  when:'想做知识卡/清单卡/教程卡，但不知道每页放什么',
  inputs:[
    {k:'topic', label:'卡片主题', ph:'如：新手做小红书的 6 个致命误区', req:true},
    {k:'pages', label:'页数', type:'select', options:['6 页','9 页'], dft:'6 页'}
  ],
  sys:'你是小红书轮播图策划。每一页只承担一个信息点，页与页之间要有"再翻一页"的动力。',
  prompt:function(v, ctx){
    return ctx + '\n\n'
    + '把「' + v.topic + '」做成 ' + (v.pages || '6 页') + ' 轮播卡。\n\n'
    + '按页输出，每页一段：\n'
    + '第 N 页\n大字：≤12 字\n小字：≤35 字\n视觉：这页怎么排版（左文右图/居中大字/列表/对比）\n\n'
    + '要求：\n'
    + '第 1 页必须是封面，有且只有一个钩子，不要塞满信息；\n'
    + '中间每页解决一个小问题，标题要能独立成句；\n'
    + '最后一页是收口（总结 + 一句引导关注，不要硬广）。\n\n'
    + '全部写完后再补一行：【这套卡的核心主张】一句话。';
  }
},

/* ---------- 7 爆款逆向 ---------- */
{
  id:'viral-reverse', name:'爆款逆向', ico:'🔍', cat:'诊断',
  desc:'拆开一篇爆款，抽出骨架，变成你能反复用的结构卡',
  when:'刷到别人的爆款，想知道它凭什么爆',
  inputs:[
    {k:'text', label:'把爆款全文贴进来', type:'area', rows:8, ph:'标题 + 正文全文，越长越准', req:true},
    {k:'note', label:'它的数据（可留空）', ph:'如：点赞 1.2万 / 收藏 8000'}
  ],
  sys:'你是内容结构分析师。你不谈"感觉"，只谈可迁移的结构：钩子类型、信息节奏、情绪曲线、转化设计。',
  prompt:function(v, ctx){
    return ctx + '\n\n'
    + '拆解这篇爆款：\n' + v.text + '\n'
    + (v.note ? '数据：' + v.note + '\n' : '')
    + '\n按这几块输出：\n'
    + '【一句话说清它为什么爆】不超过 40 字，要具体到机制。\n'
    + '【钩子】开头用的是哪种钩子（悬念/反常识/身份认同/利益前置/冲突），原文是哪几句。\n'
    + '【骨架】用 4-6 步拆出结构，每步写这一步的任务。\n'
    + '【情绪曲线】从哪到哪，在哪里给了一个"爽点"。\n'
    + '【可复用结构卡】给我一段能存起来下次直接套的模板，用「___」留空，控制在 120 字内。\n'
    + '【我照着写要注意】结合我账号的情况，说 2 条迁移风险。';
  }
},

/* ---------- 8 评论痛点 ---------- */
{
  id:'comment-mining', name:'评论痛点', ico:'💬', cat:'诊断',
  desc:'把评论区的原话榨成痛点清单和选题',
  when:'想写真正戳人的内容，而不是自己脑补需求',
  inputs:[
    {k:'comments', label:'把评论粘进来（一行一条，越多越好）', type:'area', rows:8, ph:'一条评论一行，不用清理', req:true}
  ],
  sys:'你是用户研究员。你只相信原话，不相信概括。所有结论必须能追回到某条评论。',
  prompt:function(v, ctx){
    return ctx + '\n\n'
    + '下面是一批真实评论，请做痛点挖掘：\n' + v.comments + '\n\n'
    + '输出：\n'
    + '【TOP5 痛点】表格：痛点 | 人群画像 | 强度(高/中/低) | 一句原话作证\n'
    + '【他们在怕什么】3 条，每条一句话。\n'
    + '【他们已经在试什么】他们自己想到的办法，以及为什么没成。\n'
    + '【3 个能直接写的选题】标题 + 一句话切入角度。\n'
    + '【别写这个】评论区里没人关心、但同行爱写的 2 个方向。\n\n'
    + '要求：原话引用必须真实来自上面的评论，不要编。';
  }
},

/* ---------- 9 账号体检 ---------- */
{
  id:'account-checkup', name:'账号体检', ico:'🩻', cat:'诊断',
  desc:'给近期数据做一次诊断，出 30 天动作清单',
  when:'数据不涨、或者涨了但不变现',
  inputs:[
    {k:'data', label:'近期数据', type:'area', rows:6, ph:'如：近 30 天发 12 篇，曝光 8.2 万，涨粉 340，赞藏 2100，最高一篇 1.1 万曝光' , req:true},
    {k:'goal', label:'你现在最想要的', type:'select', options:['涨粉','涨曝光','涨收藏','变现/卖货','接广告'], dft:'涨粉'}
  ],
  sys:'你是账号增长顾问。你不安慰人，只找瓶颈。一个账号同时只有一个主要瓶颈。',
  prompt:function(v, ctx){
    return ctx + '\n\n'
    + '账号近期数据：\n' + v.data + '\n目标：' + (v.goal || '涨粉') + '\n\n'
    + '输出：\n'
    + '【五维评分】内容力 / 选题力 / 封面力 / 互动力 / 转化力，各 0-100，一句话理由。\n'
    + '【唯一瓶颈】只能指一个，说清为什么是它而不是别的。\n'
    + '【30 天动作】分三周，每周 2-3 条，每条都要具体到"做什么、做几篇、怎么判断有效"。\n'
    + '【不要做】列 2 件现在做会浪费时间的事。\n\n'
    + '要求：不要给"多互动""保持更新"这种正确但没用的话。';
  }
},

/* ---------- 10 七天排期 ---------- */
{
  id:'week-plan', name:'7 天排期', ico:'📅', cat:'系统',
  desc:'一次排好一周：哪天发什么、什么形式、几点发',
  when:'周日晚做下周计划',
  inputs:[
    {k:'dir', label:'这周主打什么方向', ph:'如：装修避坑 / 减脂餐', req:true},
    {k:'freq', label:'一周发几篇', type:'select', options:['3 篇','5 篇','7 篇'], dft:'5 篇'}
  ],
  sys:'你是内容排期规划师。你考虑的是节奏：什么内容打搜索、什么内容打推荐、什么时候该发软广。',
  prompt:function(v, ctx){
    return ctx + '\n\n'
    + '为「' + v.dir + '」排一周内容，' + (v.freq || '5 篇') + '。\n\n'
    + '输出一张 markdown 表格：星期 | 选题 | 形式 | 发布时间 | 这篇的目的（打搜索/打推荐/建信任/转化）\n\n'
    + '要求：\n'
    + '一周内必须至少 1 篇纯搜索型（吃长尾流量）、1 篇纯推荐型（吃爆发）、1 篇转化型；\n'
    + '发布时间结合这个赛道的活跃时段给具体钟点；\n'
    + '连续两篇不能是同一形式。\n\n'
    + '表格后补一行：【这周的赌注】哪一篇最可能爆，以及为什么。';
  }
},

/* ---------- 11 长文改小红书 ---------- */
{
  id:'rewrite-xhs', name:'长文改小红书', ico:'🔄', cat:'写作',
  desc:'公众号长文 / 笔记 / 语音稿，改成小红书能发的样子',
  when:'有一篇现成内容，但直接发小红书没人看',
  inputs:[
    {k:'text', label:'把原文粘进来', type:'area', rows:10, ph:'公众号、知乎、会议记录都行', req:true}
  ],
  sys:'你是内容改写编辑。你知道小红书读者没有耐心，也知道砍掉 60% 不是损失。',
  prompt:function(v, ctx){
    return ctx + '\n\n'
    + '把下面这篇原文改成小红书笔记：\n' + v.text + '\n\n'
    + '输出：\n'
    + '【标题】2 个\n'
    + '【正文】400-600 字，保留原文最有价值的 3 个点，其余全砍。开头两句重写。\n'
    + '【标签】6 个\n'
    + '【我砍了什么】列 3 条，说明为什么砍。\n\n'
    + '原则：宁可少讲一个点，也不要每段都塞满。原文的书面语要全部口语化。';
  }
},

/* ---------- 12 私信转化话术 ---------- */
{
  id:'dm-script', name:'私信转化话术', ico:'💰', cat:'转化',
  desc:'客户来问价、说贵、在犹豫，怎么回才不让人跑',
  when:'有人私信咨询，但你不知道怎么接',
  inputs:[
    {k:'scene', label:'客户现在什么状态', type:'select',
      options:['问价格','说太贵了','问有没有案例','在犹豫不决','问了就不回','想先免费试试'], dft:'问价格'},
    {k:'product', label:'你卖的是什么', ph:'如：一人公司AI营，2980，12 周', req:true}
  ],
  sys:'你是私域成交顾问。你的原则是：不逼单、不贬低同行、先给对方一个继续聊的理由。',
  prompt:function(v, ctx){
    return ctx + '\n\n'
    + '场景：客户' + v.scene + '。我卖的是：' + v.product + '\n\n'
    + '给我 3 版回复，按长度递进：\n'
    + '短版（≤50 字，用于快速回）：\n'
    + '中版（100-150 字，用于展开）：\n'
    + '长版（用于对方明显有兴趣时）：\n\n'
    + '每版都要：先接住对方的情绪或顾虑，再给一个具体信息，最后留一个低压力的下一步（不要直接说"要不要报名"）。\n\n'
    + '再补：\n'
    + '【这个场景最忌讳的一句话】说清为什么。\n'
    + '【对方真正在问的】把表面问题翻译成真实顾虑。';
  }
},

/* ---------- 13 课程大纲 ---------- */
{
  id:'course-outline', name:'课程大纲', ico:'🎓', cat:'转化',
  desc:'把一个能力/经验拆成能卖的课程结构',
  when:'要把自己的方法论做成课',
  inputs:[
    {k:'topic', label:'课程讲什么', ph:'如：用 AI 一个人开公司', req:true},
    {k:'who', label:'卖给谁', ph:'如：想做副业的职场人', req:true},
    {k:'weeks', label:'周期', type:'select', options:['4 周','8 周','12 周'], dft:'8 周'}
  ],
  sys:'你是课程设计顾问。你按"学完能做什么"来组织大纲，不按知识点罗列。',
  prompt:function(v, ctx){
    return ctx + '\n\n'
    + '设计一门课：' + v.topic + '，卖给' + v.who + '，周期 ' + (v.weeks || '8 周') + '。\n\n'
    + '输出：\n'
    + '【一句话卖点】\n'
    + '【学完能做到】3 条，必须是可验证的结果。\n'
    + '【逐周大纲】表格：周次 | 主题 | 学员这周产出什么 | 作业\n'
    + '【必须有的 1 个钩子课】哪一周适合放免费试听，为什么。\n'
    + '【最容易劝退的地方】指出大纲里哪一环学员会卡住，以及怎么补救。';
  }
},

/* ---------- 14 产品页文案 ---------- */
{
  id:'product-page', name:'产品页文案', ico:'📄', cat:'转化',
  desc:'把产品/服务写成让人看得懂、想下单的一页',
  when:'要做落地页、朋友圈长图、群公告',
  inputs:[
    {k:'product', label:'产品是什么', type:'area', rows:3, ph:'名称、价格、交付形式', req:true},
    {k:'pain', label:'客户来之前的痛', type:'area', rows:3, ph:'他们现在卡在哪'}
  ],
  sys:'你是转化文案。你不堆形容词，只写"客户能对照自己"的具体场景。',
  prompt:function(v, ctx){
    return ctx + '\n\n'
    + '产品：' + v.product + '\n'
    + (v.pain ? '客户痛点：' + v.pain + '\n' : '')
    + '\n写一版产品页文案，结构如下：\n'
    + '【主标题】一句，说结果不说功能\n'
    + '【副标题】一句，说清给谁、多久见效\n'
    + '【痛点段】3 条，每条都是客户心里想过但没说出的话\n'
    + '【这是什么】150 字内讲清交付内容\n'
    + '【为什么是我】3 条，用事实不用形容词\n'
    + '【适合 / 不适合】各 2 条（写不适合能提高转化）\n'
    + '【行动】一个明确的下一步\n\n'
    + '禁令：不用"赋能""闭环""底层逻辑""认知升级"。';
  }
},

/* ---------- 15 风格提取（V7.1） ---------- */
{
  id:'style-extract', name:'风格提取', ico:'🧬', cat:'写作',
  desc:'从你的文章里抽出一套写作指纹，之后每篇都照着它写',
  when:'第一批内容发出去之前，或者觉得 AI 写的不像自己',
  inputs:[
    {k:'extra', label:'再补一段你自己写的（可留空，会自动用范文库里的）', type:'area', rows:5, ph:'任意一段你写的原文，越长越准'}
  ],
  sys:'你是文体分析师。你不评价好坏，只测量特征：句长、人称、节奏、口癖、情绪浓度。测量结果要能被别人照着复现。',
  prompt:function(v, ctx){
    return ctx + '\n\n'
    + (v.extra ? '【作者补充的样本】\n' + v.extra + '\n\n' : '')
    + '请从上文作者自己的文本里，测量出一套写作指纹。\n\n'
    + '只输出一个 JSON 对象，不要任何解释、不要代码块标记，结构如下：\n'
    + '{\n'
    + '  "句长":"平均多少字一句，长短句怎么搭配",\n'
    + '  "人称":"用第几人称，有没有第二人称对话感",\n'
    + '  "段落":"平均几行一段，分段逻辑是什么",\n'
    + '  "开头":"她习惯怎么起头，给一个句式模板",\n'
    + '  "结尾":"她习惯怎么收尾，给一个句式模板",\n'
    + '  "emoji":"用不用、用在什么位置、密度多少",\n'
    + '  "语气":"克制/热烈/冷静/自来熟，一句话",\n'
    + '  "专业度":"0-100，她讲概念的密度",\n'
    + '  "口语度":"0-100，书面还是聊天",\n'
    + '  "情绪值":"0-100，情绪外露程度",\n'
    + '  "标点":"习惯用哪些标点、有没有特殊用法",\n'
    + '  "口头禅":["列出 3-5 个她反复出现的词或句式"]\n'
    + '}\n\n'
    + '如果样本不够判断某一项，就按最接近的推断填，不要留空、不要写"无法判断"。';
  }
},

/* ---------- 16 像不像你（V7.1） ---------- */
{
  id:'style-check', name:'像不像你', ico:'🎯', cat:'诊断',
  desc:'拿你自己的指纹给稿子打分，指出哪几句一看就是 AI 写的',
  when:'AI 写完初稿，发给客户或者发布之前',
  inputs:[
    {k:'text', label:'要检查的稿子', type:'area', rows:8, ph:'把 AI 生成的那篇贴进来', req:true}
  ],
  sys:'你是文风校对。你的任务是找出"不像本人写的"句子，并给出改法。不说客套话。',
  prompt:function(v, ctx){
    return ctx + '\n\n'
    + '对照作者的写作指纹，检查下面这篇：\n' + v.text + '\n\n'
    + '输出：\n'
    + '【像不像你】给一个 0-100 的总分，一句话结论。\n'
    + '【逐项对照】表格：维度 | 你的习惯 | 这篇的表现 | 差在哪\n'
    + '  （只列差距明显的 4-6 项，不用全列）\n'
    + '【一眼假的三处】挑 3 句原文引出来，说清"AI 味"在哪，并给出改写后的句子。\n'
    + '【改完能到多少分】估个数字。\n\n'
    + '注意：如果上文没有作者指纹，就直接按"通用真人写作"标准给诊断，并在开头说明这一点。';
  }
}

];

/* ==========================================================================
   自定义技能（导入）
   ========================================================================== */
function customKey(){ return 'xhs_skill_custom_v1_' + _uid(); }
function getCustom(){
  var list = _lsGet(customKey(), []);
  return Array.isArray(list) ? list : [];
}
function saveCustom(list){
  return _lsSet(customKey(), (list || []).slice(0, 60));
}
function allSkills(){
  // 自己导入的排在前面 —— 导入完第一眼就要能看到，不用滚到底
  return getCustom().concat(BUILTIN);
}
function findSkill(id){
  var all = allSkills();
  for(var i=0;i<all.length;i++){ if(all[i].id === id) return all[i]; }
  return null;
}

/* 极简 markdown 技能解析器
 * 认这种格式（从 GitHub 抄来的 skill 大多能对上）：
 *   # 技能名
 *   ## 什么时候用
 *   ## 角色        （或 系统提示 / System）
 *   ## 规则
 *   ## 输出格式
 * 解析不出来就整体当作「角色 + 规则」兜底，不让导入失败。 */
function parseSkillMd(text){
  var raw = _s(text).trim();
  if(!raw) return null;

  // JSON 优先
  if(raw.charAt(0) === '{'){
    try{
      var j = JSON.parse(raw);
      if(j && (j.name || j.id)){
        return {
          id: 'c_' + (j.id || Date.now()),
          name: _s(j.name || j.id).slice(0,20),
          ico: j.ico || '🧩',
          cat: j.cat || '我的',
          desc: _s(j.desc || '').slice(0,60) || '自定义技能',
          when: _s(j.when || '').slice(0,60),
          inputs: Array.isArray(j.inputs) && j.inputs.length ? j.inputs
                  : [{k:'input', label:'输入', type:'area', rows:6, ph:'把材料贴这里'}],
          sys: _s(j.sys || j.system || ''),
          promptText: _s(j.prompt || j.promptText || ''),
          custom: true
        };
      }
    }catch(e){}
  }

  var lines = raw.split(/\r?\n/);
  var name = '', sections = {}, cur = '_head';
  sections[cur] = [];
  lines.forEach(function(ln){
    var m2 = ln.match(/^##\s*(.+?)\s*$/);
    var m1 = ln.match(/^#\s+(.+?)\s*$/);
    if(m1 && !name){ name = m1[1]; return; }
    if(m2){ cur = m2[1]; sections[cur] = sections[cur] || []; return; }
    sections[cur].push(ln);
  });
  var body = function(k){
    var keys = Object.keys(sections);
    for(var i=0;i<keys.length;i++){
      if(keys[i].indexOf(k) >= 0) return sections[keys[i]].join('\n').trim();
    }
    return '';
  };
  var role = body('角色') || body('系统') || body('System') || body('Role');
  var rules = body('规则') || body('要求') || body('Rule');
  var outFmt = body('输出') || body('格式') || body('Output');
  var whenUse = body('什么时候用') || body('适用') || body('When');
  var head = (sections._head || []).join('\n').trim();

  if(!name){
    // 没有一级标题，取第一行非空当名字
    var first = lines.filter(function(l){ return l.trim(); })[0] || '导入的技能';
    name = first.replace(/^#+\s*/, '').slice(0, 20);
  }
  if(!role && !rules && !outFmt){ return null; }

  /* 简介别拿「什么时候用」凑数 —— 那样卡片上 description 和 when 会显示同一句话。
     没有开头的概述就用角色描述第一句，读起来才像介绍。 */
  var descTxt = head || (role ? role.replace(/\s+/g,' ').slice(0,60) : '') || '自定义技能';

  return {
    id: 'c_' + Date.now(),
    name: name.replace(/^#+\s*/, '').slice(0,20),
    ico: '🧩',
    cat: '我的',
    desc: descTxt.slice(0,60),
    when: whenUse.replace(/\n/g,' ').slice(0,60),
    inputs: [{k:'input', label:'输入材料', type:'area', rows:8, ph:'把这个技能需要处理的内容贴进来'}],
    sys: role || ('你是执行「' + name + '」的专家。'),
    promptText: (rules ? '规则：\n' + rules + '\n\n' : '') + (outFmt ? '输出格式：\n' + outFmt : ''),
    custom: true
  };
}

/* ==========================================================================
   V7.1 风格指纹 & 爆款结构卡
   --------------------------------------------------------------------------
   风格指纹：从作者自己的文本里测量 12 个维度，存下来注入每一次生成。
   为什么值钱：模型能模仿"小红书体"，但模仿不了"你"。有了指纹，
   同样是「笔记成稿」技能，新客户出的是通用稿，老客户出的是自己的稿。
   ========================================================================== */
var FP_LABEL = {
  '句长':'句子长度', '人称':'人称', '段落':'分段节奏', '开头':'开头习惯',
  '结尾':'结尾习惯', 'emoji':'emoji 用法', '语气':'语气', '专业度':'专业度',
  '口语度':'口语度', '情绪值':'情绪浓度', '标点':'标点习惯', '口头禅':'口头禅'
};
var FP_ORDER = ['语气','句长','人称','段落','开头','结尾','emoji','专业度','口语度','情绪值','标点','口头禅'];

function extractJson(t){
  var raw = _s(t);
  var m = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  if(m) raw = m[1];
  var i = raw.indexOf('{'), j = raw.lastIndexOf('}');
  if(i < 0 || j <= i) return null;
  try{ return JSON.parse(raw.slice(i, j + 1)); }catch(e){ return null; }
}

function fpBrief(j){
  if(!j) return '';
  var lines = [];
  FP_ORDER.forEach(function(k){
    var v = j[k];
    if(v === undefined || v === null || v === '') return;
    if(Array.isArray(v)) v = v.join('、');
    lines.push('· ' + FP_LABEL[k] + '：' + v);
  });
  return lines.join('\n');
}

function getFp(){
  var st = _store();
  return (st && st.data && st.data.styleFp) ? st.data.styleFp : null;
}

function saveFp(){
  var t = lastResult.text || '';
  var j = extractJson(t);
  if(!j || !Object.keys(j).length){ _toast('没解析出结构，点「改条件」重跑一次'); return; }
  var st = _store();
  if(!st || !st.data){ _toast('数据未就绪'); return; }
  var n = 0;
  try{ n = (getStyleSamples() || []).length; }catch(e){}
  st.data.styleFp = { dims:j, brief:fpBrief(j), at:Date.now(), sampleCount:n };
  try{ st.save(); }catch(e){}
  _toast('风格指纹已保存 🧬 之后每个技能都照着它写');
  try{ var mb = document.querySelector('.modal-body'); if(mb) mb.scrollTop = 0; }catch(e){}
  setTimeout(function(){ try{ if(currentPage === 'skills') renderPage(); }catch(e){} }, 200);
}

function fpDetail(){
  var fp = getFp();
  if(!fp){ _toast('还没提取风格指纹'); return; }
  var d = fp.dims || {};
  var rows = FP_ORDER.map(function(k){
    var v = d[k];
    if(v === undefined || v === null || v === '') return '';
    if(Array.isArray(v)) v = v.join('、');
    return '<tr><td style="white-space:nowrap;color:var(--text2);width:92px">' + _esc(FP_LABEL[k]) + '</td><td>' + _esc(String(v)) + '</td></tr>';
  }).filter(Boolean).join('');
  var when = fp.at ? new Date(fp.at).toLocaleDateString('zh-CN') : '';
  var html = '<p style="font-size:12.5px;color:var(--text2);line-height:1.8;margin-bottom:12px">'
    + '这份指纹会带进每个技能的生成过程。改了指纹，之后所有产出都会跟着变。'
    + (when ? '<br>测得时间：' + when + (fp.sampleCount ? '　样本：' + fp.sampleCount + ' 篇' : '') : '')
    + '</p><table class="sk-md" style="width:100%;border-collapse:collapse;font-size:12.5px">'
    + rows + '</table>'
    + '<button class="btn btn-ghost btn-block" style="margin-top:14px" onclick="CFSkills.open(\'style-extract\')">重新提取</button>';
  try{ Modal.open('🧬 我的风格指纹', html, true); }catch(e){}
}

/* ---------- 爆款结构卡 ---------- */
function grabSection(t, name){
  var re = new RegExp('【' + name + '】([\\s\\S]*?)(?=\\n【|$)');
  var m = _s(t).match(re);
  return m ? m[1].trim() : '';
}

function cardUi(){
  var t = lastResult.text || '';
  var why = grabSection(t, '一句话说清它为什么爆').slice(0, 60);
  var hook = grabSection(t, '钩子').slice(0, 140);
  var skel = grabSection(t, '可复用结构卡').slice(0, 400);
  var html = ''
  + '<p style="font-size:12.5px;color:var(--text2);line-height:1.8;margin-bottom:12px">'
  + '存下来之后，写新笔记时会被自动带进上下文——按它这个骨架写，换掉血肉。</p>'
  + '<div class="form-group"><label class="label">给它起个名（方便以后找）</label>'
  +   '<input id="vcTitle" class="input" value="' + _esc(why || '未命名结构') + '"></div>'
  + '<div class="form-group"><label class="label">钩子（开头怎么抓人）</label>'
  +   '<textarea id="vcHook" class="input" rows="2">' + _esc(hook) + '</textarea></div>'
  + '<div class="form-group"><label class="label">骨架（用 ___ 留空）</label>'
  +   '<textarea id="vcSkel" class="input" rows="4">' + _esc(skel) + '</textarea></div>'
  + '<button class="btn btn-red btn-block" onclick="CFSkills.saveCard()">存成结构卡</button>';
  try{ Modal.open('🃏 存成结构卡', html, true); }catch(e){}
}

function saveCard(){
  var title = _s((document.getElementById('vcTitle')||{}).value).trim();
  var hook  = _s((document.getElementById('vcHook')||{}).value).trim();
  var skel  = _s((document.getElementById('vcSkel')||{}).value).trim();
  if(!skel){ _toast('骨架不能为空'); return; }
  var st = _store();
  if(!st || !st.data){ _toast('数据未就绪'); return; }
  st.data.viralCards = st.data.viralCards || [];
  st.data.viralCards.unshift({
    id:'vc_' + Date.now(), title: title || '未命名结构',
    hook: hook, skeleton: skel, at: Date.now(),
    cat: (st.data.userProfile || {}).accountType || ''
  });
  if(st.data.viralCards.length > 30) st.data.viralCards.length = 30;
  try{ st.save(); }catch(e){}
  try{ Modal.close(); }catch(e){}
  _toast('已存成结构卡 🃏 下次写作会自动带上');
  try{ renderPage(); }catch(e){}
}

function delCard(id){
  if(!confirm('删掉这张结构卡？')) return;
  var st = _store();
  if(!st || !st.data) return;
  st.data.viralCards = (st.data.viralCards || []).filter(function(c){ return c.id !== id; });
  try{ st.save(); }catch(e){}
  renderPage();
  _toast('已删除');
}

function fpBar(){
  var fp = getFp();
  if(!fp){
    return '<div class="sk-fp sk-fp--empty">'
      + '<div class="sk-fp-l"><b>🧬 还没有你的风格指纹</b>'
      +   '<span>提取一次，之后每篇都更像你写的，而不是像 AI 写的</span></div>'
      + '<button class="btn btn-red btn-sm" onclick="CFSkills.open(\'style-extract\')">立即提取</button>'
      + '</div>';
  }
  var d = fp.dims || {};
  var bits = ['语气','句长','口头禅'].map(function(k){
    var v = d[k];
    if(!v) return '';
    if(Array.isArray(v)) v = v.slice(0,2).join('、');
    return '<span class="sk-fp-i">' + FP_LABEL[k] + '：' + _esc(String(v)).slice(0,20) + '</span>';
  }).filter(Boolean).join('');
  return '<div class="sk-fp">'
    + '<div class="sk-fp-l"><b>🧬 你的风格指纹已就绪</b><span>' + bits + '</span></div>'
    + '<div class="sk-fp-r">'
    +   '<button class="btn btn-ghost btn-sm" onclick="CFSkills.fpDetail()">看完整</button>'
    +   '<button class="btn btn-ghost btn-sm" onclick="CFSkills.open(\'style-extract\')">重新提取</button>'
    + '</div></div>';
}

function cardList(){
  var st = _store();
  var list = (st && st.data && st.data.viralCards) ? st.data.viralCards : [];
  if(!list.length) return '';
  return '<div class="sk-tip sk-cards">'
    + '<b>🃏 你存了 ' + list.length + ' 张爆款结构卡</b>'
    + '（写笔记时会自动带进上下文）<div class="sk-card-list">'
    + list.slice(0,6).map(function(c){
        return '<span class="sk-card-pill">' + _esc(c.title).slice(0,20)
          + '<i onclick="CFSkills.delCard(\'' + c.id + '\')">×</i></span>';
      }).join('')
    + '</div></div>';
}

/* ==========================================================================
   执行器
   ========================================================================== */
var RUN = { skill:null, chain:[], busy:false };

function buildPrompt(skill, values, ctxText, prevText){
  var body;
  if(typeof skill.prompt === 'function'){
    body = skill.prompt(values, ctxText);
  }else{
    var vv = values.input || Object.keys(values).map(function(k){ return values[k]; }).join('\n');
    body = ctxText + '\n\n' + _s(skill.promptText) + '\n\n【要处理的材料】\n' + vv;
  }
  if(prevText){
    body += '\n\n【上一步的产出（要接着它做，不要推翻重来）】\n' + prevText;
  }
  return body;
}

async function runSkill(skill, values, prevText){
  var ctx = buildCtx({});
  var prompt = buildPrompt(skill, values, ctx.text, prevText);
  var sys = skill.sys || '你是资深小红书内容操盘手，输出必须具体、可执行、不空话。';
  var r;
  try{
    r = await aiAsk(prompt, sys);
  }catch(e){
    return { ok:false, msg:'AI 调用异常：' + (e && e.message || e) };
  }
  if(!r || !r.ok){
    return { ok:false, msg:(r && r.msg) || 'AI 没响应，再试一次' };
  }
  return { ok:true, text:r.text || '', badges:ctx.badges, fallback:!!r.fallback, notice:r.notice || '' };
}

/* ==========================================================================
   页面：技能中心
   ========================================================================== */
var uiCat = '全部';
var uiQuery = '';
var lastResult = { skillId:'', text:'' };

function cardHtml(s){
  var runCount = '';
  return '<div class="sk-card" onclick="CFSkills.open(\'' + s.id + '\')">'
    + '<div class="sk-card-top">'
    +   '<div class="sk-ico">' + (s.ico || '🧩') + '</div>'
    +   '<div class="sk-card-hd">'
    +     '<div class="sk-name">' + _esc(s.name) + (s.custom ? '<span class="sk-tag-mine">我的</span>' : '') + '</div>'
    +     '<div class="sk-cat">' + _esc(s.cat || '我的') + '</div>'
    +   '</div>'
    + '</div>'
    + '<div class="sk-desc">' + _esc(s.desc) + '</div>'
    + '<div class="sk-when">⏱ ' + _esc(s.when || '随时可用') + '</div>'
    + '<div class="sk-foot"><span class="sk-run">▶ 运行</span></div>'
    + '</div>';
}

function renderPage(){
  var box = document.getElementById('content');
  if(!box) return;
  var all = allSkills();
  var list = all.filter(function(s){
    if(uiCat !== '全部' && s.cat !== uiCat) return false;
    if(uiQuery){
      var q = uiQuery.toLowerCase();
      return (s.name + s.desc + (s.when||'') + (s.cat||'')).toLowerCase().indexOf(q) >= 0;
    }
    return true;
  });

  var customN = getCustom().length;
  var ctx = buildCtx({});
  var ctxLine = ctx.badges.length
    ? '运行时会自动带上 ' + ctx.badges.map(function(b, i){
        // 分隔符与后面的资产名绑在一起换行，避免"·"孤零零留在行尾
        return '<span class="sk-ctx-item">' + (i ? '<span class="sk-ctx-sep">·</span> ' : '')
             + '<b class="sk-ctx-b">' + _esc(b) + '</b></span>';
      }).join(' ')
    : '提示：去「设置中心」补上账号赛道、在「前沿 AI 能力 → 个人知识库」存几条经验，技能产出会明显更贴你';

  box.innerHTML = ''
  + '<div class="section-head sk-head"><h2>🧩 技能中心</h2>'
  +   '<div class="section-actions">'
  +     '<button class="btn btn-red btn-sm" onclick="CFSkills.importUi()">＋ 导入技能</button>'
  +     '<button class="btn btn-ghost btn-sm" onclick="CFSkills.chainUi()">⛓ 链式编排</button>'
  +   '</div>'
  + '</div>'

  + '<div class="sk-hero">'
  +   '<div class="sk-hero-t">把 AI 从"会聊天"变成"会干活"</div>'
  +   '<div class="sk-hero-d">每个技能是一套<code>角色 + 判断规则 + 输出格式</code>。点开就能跑，跑完能接着跑下一个，中间你随时能改。</div>'
  +   '<div class="sk-hero-ctx">🔗 ' + ctxLine + '</div>'
  + '</div>'

  + fpBar()

  + '<div class="sk-bar">'
  +   '<div class="sk-cats">' + catsList().map(function(c){
        return '<span class="sk-cat-pill' + (c===uiCat?' on':'') + '" onclick="CFSkills.setCat(\'' + c + '\')">' + c + '</span>';
      }).join('') + '</div>'
  +   '<input class="input sk-search" id="skSearch" placeholder="搜技能…" value="' + _esc(uiQuery) + '" oninput="CFSkills.search(this.value)">'
  + '</div>'

  + (list.length
      ? '<div class="sk-grid">' + list.map(cardHtml).join('') + '</div>'
      : '<div class="empty"><span class="empty-ico">🧩</span>没找到这个技能，换个词试试，或者自己导入一个</div>')

  + cardList()

  + '<div class="sk-tip">'
  +   '<b>怎么自己加技能</b>：任何一份写清了「角色 + 规则 + 输出格式」的 markdown，'
  +   '（包括 GitHub 上那些开源 skill）粘进「导入技能」就能变成这里的一张卡。'
  +   (customN ? ' 你已经导入了 ' + customN + ' 个。' : '')
  + '</div>';
}

/* ---------- 运行弹窗 ---------- */
function inputsHtml(s, preset){
  var pre = prefillMap(s, preset);
  return (s.inputs || []).map(function(f, i){
    var id = 'skf_' + f.k;
    var label = '<label class="label">' + _esc(f.label || f.k) + (f.req ? ' <span style="color:var(--red)">*</span>' : '') + '</label>';
    var val = pre[f.k] != null ? String(pre[f.k]) : '';
    if(f.type === 'select'){
      var opts = (f.options || []).map(function(o){
        var sel = val ? (o === val) : (o === f.dft);
        return '<option' + (sel ? ' selected' : '') + '>' + _esc(o) + '</option>';
      }).join('');
      return '<div class="form-group">' + label + '<select id="' + id + '" class="input">' + opts + '</select></div>';
    }
    if(f.type === 'area'){
      return '<div class="form-group">' + label
        + '<textarea id="' + id + '" class="input" rows="' + (f.rows || 5) + '" placeholder="' + _esc(f.ph || '') + '">' + _esc(val) + '</textarea></div>';
    }
    return '<div class="form-group">' + label
      + '<input id="' + id + '" class="input" value="' + _esc(val) + '" placeholder="' + _esc(f.ph || '') + '"></div>';
  }).join('');
}

/* 驾驶舱跳过来时带参数（例：{kw:'秋季穿搭'}）。
 * 规则：同名字段直接填；只给了 kw 就填第一个输入框 —— 客户从图表点进来，
 * 不该再手打一遍他刚看到的那个词。 */
function prefillMap(s, preset){
  var out = {};
  if(!preset) return out;
  var keys = (s.inputs || []).map(function(f){ return f.k; });
  Object.keys(preset).forEach(function(k){
    if(keys.indexOf(k) >= 0 && preset[k] != null && preset[k] !== '') out[k] = preset[k];
  });
  if(!Object.keys(out).length && preset.kw && keys.length){
    out[keys[0]] = preset.kw;
  }
  return out;
}

function open(skillId, preset){
  var s = findSkill(skillId);
  if(!s){ _toast('技能不存在'); return; }
  RUN.skill = s;
  RUN.chain = [s.id];
  var ctx = buildCtx({});
  var badges = ctx.badges.length
    ? '<div class="sk-ctxbar">🔗 本次已带上：' + ctx.badges.map(function(b){ return '<span class="sk-chip">' + _esc(b) + '</span>'; }).join('') + '</div>'
    : '<div class="sk-ctxbar sk-ctxbar--empty">🔗 暂未检测到账号资料 / 知识库 / 范文，产出会偏通用。补上之后质量差别很大。</div>';

  var html = ''
  + '<div class="sk-modal-head"><span class="sk-modal-ico">' + (s.ico||'🧩') + '</span>'
  +   '<div class="sk-modal-when">⏱ ' + _esc(s.when || '随时可用') + '</div></div>'
  + badges
  + '<div class="sk-inputs">' + inputsHtml(s, preset) + '</div>'
  + '<button class="btn btn-red btn-block" id="skRunBtn" onclick="CFSkills.run()">▶ 运行这个技能</button>'
  + '<div id="skOut" class="sk-out"></div>';

  try{ Modal.open(s.name, html, true); }catch(e){}
}

function collectValues(s){
  var v = {}, miss = [];
  (s.inputs || []).forEach(function(f){
    var el = document.getElementById('skf_' + f.k);
    var val = el ? _s(el.value).trim() : '';
    if(f.req && !val) miss.push(f.label || f.k);
    v[f.k] = val;
  });
  return { v: v, miss: miss };
}

async function run(prevText){
  var s = RUN.skill;
  if(!s || RUN.busy) return;
  var got = collectValues(s);
  if(got.miss.length){ _toast('还差：' + got.miss.join('、')); return; }

  var btn = document.getElementById('skRunBtn');
  var out = document.getElementById('skOut');
  RUN.busy = true;
  if(btn){ btn.disabled = true; btn.textContent = '正在跑…'; }
  if(out) out.innerHTML = '<div class="loading">🤖 ' + _esc(s.name) + ' 正在执行' + (prevText ? '（接着上一步）' : '') + '…</div>';

  var r = await runSkill(s, got.v, prevText);
  RUN.busy = false;
  if(btn){ btn.disabled = false; btn.textContent = '▶ 再跑一次'; }

  if(!r.ok){
    /* V7.3：额度/Key 这类"能自己修"的失败，光给一行红字客户不会动。
     * 直接在原地给出两个出口，客户自己能解决，不用回来问卖家。 */
    var fixable = /余额|额度|Key|配额|充值/i.test(String(r.msg || ''));
    if(out){
      out.innerHTML = '<div class="sk-err">' + _esc(r.msg) + '</div>'
        + (fixable
          ? '<div class="sk-fixrow">'
            + '<button class="btn btn-red btn-sm" onclick="openAiKeyGuide()">填我自己的 Key（免费领）</button>'
            + '<button class="btn btn-ghost btn-sm" onclick="openServiceChannel()">联系卖家充值</button>'
            + '</div>'
            + '<div class="sk-fixtip">不想花钱也可以：DeepSeek 官网注册就送额度，填进「设置 → AI 接入」就能一直用，花的是你自己的账户。</div>'
          : '');
    }
    _toast(r.msg);
    return;
  }

  lastResult = { skillId: s.id, text: r.text };

  /* 运行成功后把输入区收起来 —— 否则结果被挤到弹窗下半屏，客户还得自己滚。
     要改条件点「改条件」再展开，输入值不清空。 */
  var ins = document.querySelector('.sk-inputs');
  if(ins) ins.style.display = 'none';
  if(btn) btn.style.display = 'none';

  if(out){
    out.innerHTML = ''
    + '<div class="sk-out-hd"><span>产出</span>'
    +   '<span class="sk-out-acts">'
    +     '<button class="btn btn-ghost btn-sm" onclick="CFSkills.editAgain()">改条件</button>'
    +     (s.id === 'style-extract' ? '<button class="btn btn-red btn-sm" onclick="CFSkills.saveFp()">存为我的风格</button>' : '')
    +     (s.id === 'viral-reverse' ? '<button class="btn btn-red btn-sm" onclick="CFSkills.cardUi()">存成结构卡</button>' : '')
    +     '<button class="btn btn-ghost btn-sm" onclick="CFSkills.copy()">复制</button>'
    +     '<button class="btn btn-ghost btn-sm" onclick="CFSkills.saveKn()">存入知识库</button>'
    +   '</span></div>'
    + (r.fallback
        ? '<div class="sk-warn">⚠️ 这次是<b>本地示例参考</b>，不是 AI 写的。原因：'
          + _esc(r.notice || 'AI 未响应') + '</div>'
          + (r.notice && /余额|额度|Key|配额|充值/i.test(r.notice)
            ? '<div class="sk-fixrow">'
              + '<button class="btn btn-red btn-sm" onclick="openAiKeyGuide()">填我自己的 Key（免费领）</button>'
              + '<button class="btn btn-ghost btn-sm" onclick="openServiceChannel()">联系卖家充值</button>'
              + '</div>'
            : '')
        : '')
    + '<div class="sk-md">' + _md(r.text) + '</div>'
    + '<div class="sk-next">'
    +   '<span>接着跑 →</span>'
    +   allSkills().filter(function(x){ return x.id !== s.id; }).slice(0,8).map(function(x){
          return '<span class="sk-next-pill" onclick="CFSkills.runNext(\'' + x.id + '\')">' + (x.ico||'') + ' ' + _esc(x.name) + '</span>';
        }).join('')
    + '</div>';
    // 折叠后结果就在弹窗顶部，直接回到顶部，省得客户往下找
    var mb = document.querySelector('.modal-body');
    if(mb) mb.scrollTop = 0;
  }
}

/* 展开输入区，回到「改条件再跑」 */
function editAgain(){
  var ins = document.querySelector('.sk-inputs');
  if(ins) ins.style.display = '';
  var btn = document.getElementById('skRunBtn');
  if(btn){ btn.style.display = ''; btn.textContent = '▶ 再跑一次'; }
  var out = document.getElementById('skOut');
  if(out) out.innerHTML = '';
  var mb = document.querySelector('.modal-body');
  if(mb) mb.scrollTop = 0;
}

async function runNext(nextId){
  // 链式：当前结果作为下一步的「上一步产出」
  var prev = lastResult.text;
  if(!prev){ _toast('还没有产出可以接着跑'); return; }
  var s = findSkill(nextId);
  if(!s) return;
  RUN.skill = s;
  // 换到下一步的输入界面，但保留 chain 上的产出
  var ctx = buildCtx({});
  var badges = ctx.badges.length
    ? '<div class="sk-ctxbar">🔗 本次已带上：' + ctx.badges.map(function(b){ return '<span class="sk-chip">' + _esc(b) + '</span>'; }).join('') + '</div>'
    : '';
  var html = ''
  + '<div class="sk-modal-head"><span class="sk-modal-ico">' + (s.ico||'🧩') + '</span>'
  +   '<div class="sk-modal-when">⏱ 会接着上一步的产出继续做</div></div>'
  + badges
  + '<div class="sk-prevbox"><div class="sk-prevbox-hd">上一步产出已带入</div>'
  +   '<div class="sk-prevbox-bd">' + _esc(prev).slice(0, 220) + (prev.length > 220 ? '…' : '') + '</div></div>'
  + '<div class="sk-inputs">' + inputsHtml(s) + '</div>'
  + '<button class="btn btn-red btn-block" id="skRunBtn" onclick="CFSkills.run(true)">▶ 接着跑</button>'
  + '<div id="skOut" class="sk-out"></div>';
  try{ Modal.open(s.name + ' · 链式', html, true); }catch(e){}
}

function copy(){
  var t = lastResult.text || '';
  if(!t){ _toast('没有可复制的内容'); return; }
  try{
    navigator.clipboard.writeText(t).then(function(){ _toast('已复制'); }, function(){ _toast('复制失败，请手动选中'); });
  }catch(e){ _toast('复制失败，请手动选中'); }
}

function saveKn(){
  var t = lastResult.text || '';
  if(!t){ _toast('没有可保存的内容'); return; }
  var st = _store();
  if(!st || !st.data){ _toast('数据未就绪'); return; }
  var sk = findSkill(lastResult.skillId) || { name:'AI 产出' };
  st.data.knowledge = st.data.knowledge || [];
  st.data.knowledge.unshift({
    id: 'kn_' + Date.now(),
    title: sk.name + ' · ' + new Date().toLocaleDateString('zh-CN'),
    body: t.slice(0, 2000),
    tags: ['技能产出'],
    at: Date.now()
  });
  try{ st.save(); }catch(e){}
  _toast('已存入知识库 📚 下次生成会带上');
}

/* ---------- 导入 ---------- */
function importUi(){
  var html = ''
  + '<p style="font-size:12.5px;color:var(--text2);line-height:1.8;margin-bottom:12px">'
  + '把一份技能说明粘进来，立刻变成一张可运行的卡。<br>'
  + '支持 <b>Markdown</b>（<code># 名称</code> / <code>## 角色</code> / <code>## 规则</code> / <code>## 输出格式</code>）'
  + '或 <b>JSON</b>。GitHub 上那些开源 skill 基本都能直接贴。</p>'
  + '<textarea id="skImpTa" class="input" rows="12" placeholder="# 选题策划\n## 什么时候用\n每周规划内容时\n## 角色\n你是小红书选题专家…\n## 规则\n1. 关键词前置\n2. 标题控制在 14-20 字\n## 输出格式\n表格：选题 | 意图 | 竞争度"></textarea>'
  + '<div style="display:flex;gap:8px;margin-top:12px">'
  +   '<button class="btn btn-red" onclick="CFSkills.doImport()">导入</button>'
  +   '<button class="btn btn-ghost" onclick="CFSkills.fillSample()">看个例子</button>'
  + '</div>'
  + '<div id="skImpMsg" style="margin-top:10px;font-size:12.5px"></div>';
  try{ Modal.open('导入技能', html, true); }catch(e){}
}

function fillSample(){
  var ta = document.getElementById('skImpTa');
  if(!ta) return;
  ta.value = '# 数据诊断\n'
  + '## 什么时候用\n标题点击率连续下滑时\n\n'
  + '## 角色\n你是小红书数据诊断师，只看指标之间的背离，不做主观评价。\n\n'
  + '## 规则\n'
  + '1. 先看曝光→点击的转化率，低于 8% 判定为封面标题问题\n'
  + '2. 再看点击→收藏的转化率，高于 5% 说明内容质量过关但流量不够\n'
  + '3. 每次只给一个主要结论，不要列一堆可能性\n\n'
  + '## 输出格式\n'
  + '【结论】一句话\n【依据】两条数据对应关系\n【下一步】一个动作，明天就能做';
  _toast('例子已填入，点导入了试试');
}

function doImport(){
  var ta = document.getElementById('skImpTa');
  var msg = document.getElementById('skImpMsg');
  if(!ta) return;
  var sk = parseSkillMd(ta.value);
  if(!sk){
    if(msg) msg.innerHTML = '<span style="color:var(--red)">没解析出来 —— 至少要有「## 角色」或「## 规则」其中一段。</span>';
    return;
  }
  var list = getCustom();
  list.unshift(sk);
  if(!saveCustom(list)){ if(msg) msg.innerHTML = '<span style="color:var(--red)">保存失败（本地存储已满）</span>'; return; }
  try{ Modal.close(); }catch(e){}
  uiCat = '全部';
  renderPage();
  _toast('已导入：' + sk.name);
}

function delCustom(id){
  if(!confirm('删掉这个技能？')) return;
  saveCustom(getCustom().filter(function(x){ return x.id !== id; }));
  renderPage();
  _toast('已删除');
}

/* ---------- 链式编排入口（选一条链） ---------- */
function chainUi(){
  var presets = [
    { n:'从 0 到一篇能发的稿', ids:['topic-strategy','note-writer','title-doctor'], d:'先出选题，挑一个写，再体检标题' },
    { n:'拆别人的爆款，写自己的', ids:['viral-reverse','note-writer'], d:'先抽骨架，照着骨架写' },
    { n:'评论区→选题→成稿', ids:['comment-mining','note-writer'], d:'从真实痛点出发' },
    { n:'一周排期 + 逐篇成稿', ids:['week-plan','note-writer'], d:'排完直接写第一篇' }
  ];
  var html = '<p style="font-size:12.5px;color:var(--text2);margin-bottom:12px">选一条链，按顺序跑，上一步的产出会自动带进下一步。</p>'
  + presets.map(function(p){
      return '<div class="sk-card" style="margin-bottom:10px" onclick="CFSkills.startChain(\'' + p.ids.join(',') + '\')">'
      + '<div class="sk-name">' + _esc(p.n) + '</div>'
      + '<div class="sk-desc">' + _esc(p.d) + '</div>'
      + '<div class="sk-when">' + p.ids.map(function(id){
          var s = findSkill(id); return s ? (s.ico + s.name) : id;
        }).join(' → ') + '</div></div>';
    }).join('');
  try{ Modal.open('链式编排', html, true); }catch(e){}
}

function startChain(csv){
  var ids = _s(csv).split(',').filter(Boolean);
  if(!ids.length) return;
  try{ Modal.close(); }catch(e){}
  setTimeout(function(){ open(ids[0]); }, 120);
}

/* ---------- 对外接口 ---------- */
window.CFSkills = {
  open: open,
  run: run,
  runNext: runNext,
  editAgain: editAgain,
  copy: copy,
  saveKn: saveKn,
  saveFp: saveFp,
  fpDetail: fpDetail,
  cardUi: cardUi,
  saveCard: saveCard,
  delCard: delCard,
  importUi: importUi,
  doImport: doImport,
  fillSample: fillSample,
  delCustom: delCustom,
  chainUi: chainUi,
  startChain: startChain,
  setCat: function(c){ uiCat = c; renderPage(); },
  search: function(q){ uiQuery = _s(q); renderPage(); var el = document.getElementById('skSearch'); if(el){ el.focus(); el.setSelectionRange(el.value.length, el.value.length); } },
  render: renderPage,
  // 供 V7.1 复用
  ctx: buildCtx,
  all: allSkills
};

/* 注册到页面扩展点（app.js 的 default 分支） */
window.SkillPages = window.SkillPages || {};
window.SkillPages.skills = renderPage;

// 供 app.js 的 PageMeta 取标题
window.SKILL_PAGE_META = { skills: { t:'技能中心' } };

})();
