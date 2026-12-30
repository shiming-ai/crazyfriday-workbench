/* ============================================================================
 * 小彩老师定制版 · 个案工作模块（V6.85）
 * ----------------------------------------------------------------------------
 * 只在 ?p=xc 时加载并注册。通用版连文件都加载不到菜单（隔离由 dual-check 校验）。
 *
 * 为什么单独一个文件：
 *   通用版的 12 个模块是「内容运营」，解决的是"发出去、有人看"。
 *   心理咨询师还有另一半工作：「接得住」—— 个案、会谈、伦理、合规。
 *   这两半混在一个文件里，改内容模块时容易碰坏个案数据，所以物理隔离。
 *
 * 数据存在 Store.data.psy，跟着业务数据一起备份/云端同步 —— 换设备不会丢。
 * 隐私默认值：代号制。不写真名、不写可识别信息、个案信息不进 AI。
 * ==========================================================================*/
(function(){
  /* V6.88 两种入口都算小彩版：
   *   ① /xc          —— 她的独立地址（推荐，看起来就是一个单独的产品）
   *   ② ?p=xc        —— 老链接，继续兼容
   * 都没有 → 通用版，这个文件加载了也立刻 return，不注册任何菜单。 */
  var P = '';
  try{
    P = (new URLSearchParams(location.search).get('p') || '').toLowerCase();
    if(!P && window.__XC_ENTRY__) P = 'xc';
    if(!P && /^\/xc(\/|$)/.test(location.pathname)) P = 'xc';
  }catch(e){}
  if(P !== 'xc') return;

  /* ---------- 数据层 ---------- */
  function psy(){
    try{
      if(!Store.data.psy) Store.data.psy = { clients:[], sessions:[], ethics:{} };
      var p = Store.data.psy;
      if(!Array.isArray(p.clients)) p.clients = [];
      if(!Array.isArray(p.sessions)) p.sessions = [];
      if(!p.ethics || typeof p.ethics !== 'object') p.ethics = {};
      return p;
    }catch(e){ return { clients:[], sessions:[], ethics:{} }; }
  }
  function save(){ try{ Store.save(); }catch(e){} }
  function uid(p){ return p + Date.now().toString(36) + Math.random().toString(36).slice(2,5); }
  function today(){ var d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
  function findClient(id){ return psy().clients.filter(function(c){ return c.id===id; })[0] || null; }
  function sessionsOf(cid){ return psy().sessions.filter(function(s){ return s.cid===cid; }); }
  function clientName(c){ return c ? (c.code || '未命名') : '未知个案'; }

  var AGE = ['18-24','25-30','31-40','41-50','50 以上','未填'];
  var FREQ = ['每周一次','每两周一次','每月一次','不固定','已结束'];
  var STATUS = ['进行中','暂停','已结束'];
  var MODE = ['面对面','线上视频','语音','文字'];

  /* ---------- 侧边栏注册 ---------- */
  function mountNav(){
    try{
      var nav = document.getElementById('sideNav');
      if(!nav || document.getElementById('psyNavGroup')) return;
      var wrap = document.createElement('div');
      wrap.id = 'psyNavGroup';
      wrap.innerHTML =
        '<div class="nav-group">个案管理</div>' +
        '<a class="nav-item" data-page="psyClients"><span class="nav-ico" style="width:18px;display:inline-block;text-align:center">🧠</span><span>个案档案</span><span class="nav-badge" id="psyBadgeClients">0</span></a>' +
        '<a class="nav-item" data-page="psySessions"><span class="nav-ico" style="width:18px;display:inline-block;text-align:center">📝</span><span>会谈记录</span></a>' +
        '<a class="nav-item" data-page="psyEthics"><span class="nav-ico" style="width:18px;display:inline-block;text-align:center">⚖️</span><span>伦理自查</span></a>' +
        '<a class="nav-item" data-page="psyCheck"><span class="nav-ico" style="width:18px;display:inline-block;text-align:center">🩺</span><span>文案合规</span></a>' +
        '<a class="nav-item" data-page="psyCompound"><span class="nav-ico" style="width:18px;display:inline-block;text-align:center">🧪</span><span>内容复利</span></a>' +
        '<a class="nav-item" data-page="psyPrivacy"><span class="nav-ico" style="width:18px;display:inline-block;text-align:center">🔐</span><span>数据与隐私</span></a>';
      // 手机底部中间那个大按钮：通用版是「创作」，她这边最常用的是个案
      try{
        var center = document.querySelector('.tab-item.tab-center');
        if(center && !center.dataset.xc){
          center.dataset.xc = '1';
          center.dataset.page = 'psyClients';
          center.setAttribute('onclick', "navigate('psyClients')");
          center.setAttribute('title', '个案');
          center.innerHTML = '<span class="tab-plus" style="font-size:17px;line-height:1">🧠</span><span>个案</span>';
        }
        var disc = document.querySelector('.tab-item[data-page="trending"]');
        if(disc && !disc.dataset.xc){
          disc.dataset.xc = '1';
          disc.dataset.page = 'psyCompound';
          disc.setAttribute('onclick', "navigate('psyCompound')");
          disc.innerHTML = '<span class="tab-ico" style="font-size:16px;line-height:1">🧪</span><span>复利</span>';
        }
      }catch(e){}
      var groups = nav.querySelectorAll('.nav-group');
      // 插在「运营核心」之前 —— 对她来说个案是主业，不该排在变现后面
      var anchor = groups.length > 1 ? groups[1] : null;
      if(anchor) nav.insertBefore(wrap, anchor); else nav.appendChild(wrap);
    }catch(e){}
  }
  function mountMeta(){
    try{
      if(typeof PageMeta === 'object'){
        PageMeta.psyClients  = { t:'个案档案' };
        PageMeta.psyClient   = { t:'个案详情' };
        PageMeta.psySessions = { t:'会谈记录' };
        PageMeta.psyEthics   = { t:'伦理自查' };
        PageMeta.psyCheck    = { t:'文案合规' };
        PageMeta.psyCompound = { t:'内容复利' };
        PageMeta.psyPrivacy  = { t:'数据与隐私' };
      }
    }catch(e){}
  }
  function badge(){
    try{
      var el = document.getElementById('psyBadgeClients');
      if(!el) return;
      var n = psy().clients.filter(function(c){ return c.status !== '已结束'; }).length;
      el.textContent = n; el.style.display = n ? '' : 'none';
    }catch(e){}
  }

  /* ---------- 通用小组件 ---------- */
  function head(title, sub, right){
    return '<div class="section-head"><h2>' + title + '</h2>' +
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
      (sub ? '<span class="pill">' + sub + '</span>' : '') + (right || '') + '</div></div>';
  }
  function emptyBox(ico, txt, btn){
    return '<div class="empty"><span class="empty-ico">' + ico + '</span>' + txt +
      (btn ? '<div style="margin-top:12px">' + btn + '</div>' : '') + '</div>';
  }
  function field(label, id, ph, val){
    return '<div class="form-group"><label class="label">' + label + '</label>' +
      '<input id="' + id + '" class="input" placeholder="' + (ph||'') + '" value="' + esc(val||'') + '"></div>';
  }
  function area(label, id, ph, val, h){
    return '<div class="form-group"><label class="label">' + label + '</label>' +
      '<textarea id="' + id + '" class="input" style="height:' + (h||72) + 'px" placeholder="' + (ph||'') + '">' + esc(val||'') + '</textarea></div>';
  }
  function sel(label, id, opts, val){
    return '<div class="form-group"><label class="label">' + label + '</label><select id="' + id + '" class="input">' +
      opts.map(function(o){ return '<option value="' + esc(o) + '"' + (o===val?' selected':'') + '>' + esc(o) + '</option>'; }).join('') +
      '</select></div>';
  }

  /* ==========================================================================
   * 页面 1：个案档案
   * ========================================================================*/
  function renderClients(){
    mountNav(); badge();
    var list = psy().clients.slice().sort(function(a,b){ return (b.at||0)-(a.at||0); });
    var active = list.filter(function(c){ return c.status !== '已结束'; });

    var cards = list.map(function(c){
      var ss = sessionsOf(c.id);
      var last = ss.slice().sort(function(a,b){ return (b.date||'').localeCompare(a.date||''); })[0];
      return '<div class="card" style="cursor:pointer" onclick="psyOpenClient(\'' + c.id + '\')">' +
        '<div style="display:flex;align-items:flex-start;gap:10px">' +
          '<div style="width:38px;height:38px;border-radius:10px;background:var(--brand-soft,#f3eef7);display:flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0">🧠</div>' +
          '<div style="flex:1;min-width:0">' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
              '<b style="font-size:14px">' + esc(clientName(c)) + '</b>' +
              '<span class="pill" style="font-size:10px">' + esc(c.age||'未填') + '</span>' +
              (c.status==='已结束' ? '<span class="pill" style="font-size:10px;opacity:.6">已结束</span>'
               : c.status==='暂停' ? '<span class="pill" style="font-size:10px;color:#c47f1a">暂停</span>' : '') +
            '</div>' +
            '<div style="font-size:12px;color:var(--text2);margin-top:5px;line-height:1.6;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' +
              esc((c.issue||'（未填主诉）').slice(0,40)) + '</div>' +
            '<div style="font-size:11px;color:var(--text3);margin-top:6px">' +
              '已咨询 <b>' + ss.length + '</b> 次' + (last ? ' · 最近 ' + esc(last.date||'') : ' · 还没记录') +
            '</div>' +
          '</div><span style="color:var(--text4);font-size:16px">›</span>' +
        '</div></div>';
    }).join('');

    document.getElementById('content').innerHTML =
      head('🧠 个案档案', '共 ' + list.length + ' 位 · 进行中 ' + active.length + ' 位',
        (list.length ? '<button class="btn btn-ghost btn-sm" onclick="psyExportAll()">导出全部数据</button>' : '') +
        '<button class="btn btn-black btn-sm" onclick="psyNewClient()">＋ 新建个案</button>') +
      '<div class="card" style="background:var(--bg-soft,#faf9fb);border-style:dashed">' +
        '<div style="font-size:13px;font-weight:800;margin-bottom:6px">这页是干什么的</div>' +
        '<div style="font-size:12.5px;color:var(--text2);line-height:1.8">' +
          '你手上的每个来访者，在这建一页。写代号、年龄段、她怎么说自己的问题、你想带她去哪。' +
          '不用记在本子上，也不用回头翻聊天记录 —— 下次她来之前，扫一眼这页就知道她是谁、停在哪。' +
        '</div>' +
        '<div style="font-size:12px;color:var(--text3);line-height:1.8;margin-top:8px;padding-top:8px;border-top:1px dashed var(--line)">' +
          '<b>建议用代号，不写真实姓名。</b>档案跟着你的账号备份，换设备能恢复；但代号制更稳妥 —— 设备借人、截图外流，都不构成泄露身份。' +
          '个案信息<b>不会</b>发给任何 AI。' +
        '</div>' +
      '</div>' +
      (list.length ? '<div class="grid grid-2">' + cards + '</div>'
        : emptyBox('🧠', '还没有个案档案。<br>建第一个，之后每次会谈就能在下面接着记。',
            '<button class="btn btn-black btn-sm" onclick="psyNewClient()">＋ 新建第一个个案</button>'));
  }

  window.psyNewClient = function(){
    Modal.open('新建个案', formClient(null), true);
  };
  window.psyEditClient = function(id){
    Modal.open('编辑个案', formClient(findClient(id)), true);
  };
  function formClient(c){
    c = c || {};
    return '<div style="font-size:12px;color:var(--text3);line-height:1.7;margin-bottom:14px">' +
        '代号越简单越好记，比如 <b>W-07</b>、<b>小林（32/已婚）</b>。不要写真名、单位、具体住址。</div>' +
      '<div class="grid grid-2">' +
        field('代号 *', 'pcCode', 'W-07 或 小林', c.code) +
        sel('年龄段', 'pcAge', AGE, c.age) +
      '</div>' +
      '<div class="grid grid-2">' +
        sel('性别', 'pcGender', ['未填','女','男','其他'], c.gender) +
        sel('频次', 'pcFreq', FREQ, c.freq) +
      '</div>' +
      area('主诉（她自己怎么说）', 'pcIssue', '如：老公常年出差，她一个人带孩子，最近控制不住发火', c.issue, 70) +
      area('咨询目标', 'pcGoal', '如：能识别自己的情绪临界点，减少对孩子的迁怒', c.goal, 60) +
      '<div class="grid grid-2">' +
        field('开始日期', 'pcStart', '2026-10-22', c.start || today()) +
        sel('状态', 'pcStatus', STATUS, c.status) +
      '</div>' +
      area('备注（成长史 / 重要背景，只写必要信息）', 'pcNote', '', c.note, 60) +
      '<div style="display:flex;gap:8px;margin-top:16px">' +
        '<button class="btn btn-black btn-block" onclick="psySaveClient(\'' + (c.id||'') + '\')">保存</button>' +
        (c.id ? '<button class="btn btn-ghost" onclick="psyDelClient(\'' + c.id + '\')">删除</button>' : '') +
      '</div>';
  }
  window.psySaveClient = function(id){
    var g = function(k){ var e = document.getElementById(k); return e ? String(e.value||'').trim() : ''; };
    var code = g('pcCode');
    if(!code){ Toast('代号不能空'); return; }
    var p = psy();
    var obj = { code:code, age:g('pcAge'), gender:g('pcGender'), freq:g('pcFreq'),
      issue:g('pcIssue'), goal:g('pcGoal'), start:g('pcStart'), status:g('pcStatus') || '进行中',
      note:g('pcNote'), at:Date.now() };
    if(id){
      var c = findClient(id);
      if(c) Object.assign(c, obj);
    } else {
      obj.id = uid('c'); obj.at = Date.now();
      p.clients.unshift(obj);
    }
    save(); Modal.close(); badge(); render();
    Toast(id ? '已更新' : '个案已建立');
  };
  window.psyDelClient = function(id){
    var c = findClient(id);
    Modal.open('删除个案', '<div style="font-size:13px;line-height:1.8">确定删除 <b>' + esc(clientName(c)) +
      '</b> 吗？<br>该个案的 <b>' + sessionsOf(id).length + '</b> 条会谈记录会一起删除，不能恢复。<br><br>' +
      '<span style="color:var(--text3);font-size:12px">如果只是结束咨询，建议把状态改成「已结束」，档案留着。</span></div>' +
      '<div style="display:flex;gap:8px;margin-top:16px"><button class="btn btn-ghost" onclick="Modal.close()">取消</button>' +
      '<button class="btn btn-red btn-block" onclick="psyDelClientDo(\'' + id + '\')">确认删除</button></div>');
  };
  window.psyDelClientDo = function(id){
    var p = psy();
    p.clients = p.clients.filter(function(c){ return c.id !== id; });
    p.sessions = p.sessions.filter(function(s){ return s.cid !== id; });
    delete p.ethics[id];
    save(); Modal.close(); badge(); render(); Toast('已删除');
  };

  /* ==========================================================================
   * 页面 2：个案详情
   * ========================================================================*/
  var curCid = '';
  window.psyOpenClient = function(id){
    curCid = id;
    try{ navigate('psyClient'); }catch(e){}
  };
  function renderClient(){
    mountNav();
    var c = findClient(curCid);
    if(!c){
      document.getElementById('content').innerHTML = emptyBox('🧠', '这个个案不存在或已被删除。',
        '<button class="btn btn-black btn-sm" onclick="navigate(\'psyClients\')">返回个案档案</button>');
      return;
    }
    var ss = sessionsOf(c.id).sort(function(a,b){ return (b.date||'').localeCompare(a.date||''); });
    var eth = (psy().ethics[c.id] || {});

    var rows = ss.map(function(s){
      return '<div class="card" style="margin-bottom:10px">' +
        '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">' +
          '<b style="font-size:13px">第 ' + (s.no||'?') + ' 次</b>' +
          '<span class="pill" style="font-size:10px">' + esc(s.date||'') + '</span>' +
          (s.mode ? '<span class="pill" style="font-size:10px">' + esc(s.mode) + '</span>' : '') +
          (s.dur ? '<span class="pill" style="font-size:10px">' + esc(s.dur) + ' 分钟</span>' : '') +
          '<span style="flex:1"></span>' +
          '<button class="icon-btn" onclick="psyDelSession(\'' + s.id + '\')" title="删除">🗑️</button>' +
        '</div>' +
        (s.topic ? '<div style="font-size:13px;margin-bottom:6px"><b>主题：</b>' + esc(s.topic) + '</div>' : '') +
        (s.observe ? '<div style="font-size:12.5px;color:var(--text2);line-height:1.75;margin-bottom:5px"><b>观察：</b>' + esc(s.observe) + '</div>' : '') +
        (s.intervene ? '<div style="font-size:12.5px;color:var(--text2);line-height:1.75;margin-bottom:5px"><b>干预：</b>' + esc(s.intervene) + '</div>' : '') +
        (s.homework ? '<div style="font-size:12.5px;color:var(--text2);line-height:1.75;margin-bottom:5px"><b>作业：</b>' + esc(s.homework) + '</div>' : '') +
        (s.next ? '<div style="font-size:12.5px;color:var(--text2);line-height:1.75"><b>下次方向：</b>' + esc(s.next) + '</div>' : '') +
      '</div>';
    }).join('');

    var ethKeys = [
      ['consent','知情同意已签署（保密条款、录音、督导用途都讲清）'],
      ['confidential','保密及其例外已告知（自伤/伤人/虐待未成年人）'],
      ['dual','自查无双重关系（不是亲友、无经济往来、无私交）'],
      ['crisis','已有危机预案（自伤风险时联系谁、转介到哪）'],
      ['super','这个个案在接受督导']
    ];
    var ethHtml = '<div class="card"><div class="card-title">⚖️ 伦理自查 · 这位个案</div>' +
      ethKeys.map(function(k){
        var on = !!eth[k[0]];
        return '<label style="display:flex;gap:10px;align-items:flex-start;justify-content:flex-start;padding:9px 0;border-bottom:1px solid var(--line);cursor:pointer">' +
          '<input type="checkbox" ' + (on?'checked':'') + ' onchange="psyEthicsToggle(\'' + c.id + '\',\'' + k[0] + '\',this.checked)" style="flex:0 0 auto;width:16px;height:16px;margin:2px 0 0 0">' +
          '<span style="flex:1;text-align:left;font-size:12.5px;line-height:1.65;color:' + (on?'var(--text)':'var(--text2)') + '">' + k[1] + '</span></label>';
      }).join('') +
      '<div style="font-size:11px;color:var(--text3);margin-top:10px;line-height:1.7">这五项不是形式。真要出事，能拿出「我做过这些检查」的记录，是最好的保护。</div></div>';

    document.getElementById('content').innerHTML =
      '<div class="section-head"><h2>' + esc(clientName(c)) + '</h2>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
          '<button class="btn btn-ghost btn-sm" onclick="navigate(\'psyClients\')">← 返回</button>' +
          '<button class="btn btn-ghost btn-sm" onclick="psyEditClient(\'' + c.id + '\')">编辑</button>' +
          '<button class="btn btn-ghost btn-sm" onclick="psyExport(\'' + c.id + '\')">导出</button>' +
          '<button class="btn btn-black btn-sm" onclick="psyNewSession(\'' + c.id + '\')">＋ 记一次会谈</button>' +
        '</div></div>' +
      '<div class="card"><div class="grid grid-2" style="gap:12px">' +
        '<div><div style="font-size:11px;color:var(--text3)">年龄段 / 性别</div><div style="font-size:13px;margin-top:3px">' + esc(c.age||'未填') + ' · ' + esc(c.gender||'未填') + '</div></div>' +
        '<div><div style="font-size:11px;color:var(--text3)">频次 / 状态</div><div style="font-size:13px;margin-top:3px">' + esc(c.freq||'未填') + ' · ' + esc(c.status||'进行中') + '</div></div>' +
        '<div><div style="font-size:11px;color:var(--text3)">开始日期</div><div style="font-size:13px;margin-top:3px">' + esc(c.start||'未填') + '</div></div>' +
        '<div><div style="font-size:11px;color:var(--text3)">会谈次数</div><div style="font-size:13px;margin-top:3px">' + ss.length + ' 次</div></div>' +
      '</div>' +
      (c.issue ? '<div style="margin-top:12px"><div style="font-size:11px;color:var(--text3)">主诉</div><div style="font-size:12.5px;line-height:1.75;margin-top:3px">' + esc(c.issue) + '</div></div>' : '') +
      (c.goal ? '<div style="margin-top:10px"><div style="font-size:11px;color:var(--text3)">咨询目标</div><div style="font-size:12.5px;line-height:1.75;margin-top:3px">' + esc(c.goal) + '</div></div>' : '') +
      (c.note ? '<div style="margin-top:10px"><div style="font-size:11px;color:var(--text3)">备注</div><div style="font-size:12.5px;line-height:1.75;margin-top:3px">' + esc(c.note) + '</div></div>' : '') +
      '</div>' +
      '<div class="section-label" style="margin-top:18px">会谈记录 · ' + ss.length + ' 次</div>' +
      (ss.length ? rows : emptyBox('📝', '还没有会谈记录。记第一次的时候不用写得多，主题 + 下次方向就够。',
        '<button class="btn btn-black btn-sm" onclick="psyNewSession(\'' + c.id + '\')">＋ 记第一次</button>')) +
      '<div style="margin-top:16px">' + ethHtml + '</div>';
  }

  window.psyNewSession = function(cid){
    var n = sessionsOf(cid).length + 1;
    Modal.open('记一次会谈', formSession(cid, null, n), true);
  };
  function formSession(cid, s, no){
    s = s || {};
    return '<div style="font-size:12px;color:var(--text3);line-height:1.7;margin-bottom:14px">' +
        '写给自己看的，不用工整。<b>观察</b>写你看到什么，「她说这话时一直看地板」比「情绪低落」有用。</div>' +
      '<div class="grid grid-2">' +
        field('日期', 'psDate', '', s.date || today()) +
        field('第几次', 'psNo', '', s.no || no) +
      '</div>' +
      '<div class="grid grid-2">' +
        sel('方式', 'psMode', MODE, s.mode) +
        field('时长（分钟）', 'psDur', '50', s.dur || '50') +
      '</div>' +
      area('本次主题', 'psTopic', '如：她说起婆婆要来住三个月，声音一下就低了', s.topic, 56) +
      area('观察（她的状态 / 说了什么原话）', 'psObserve', '', s.observe, 76) +
      area('干预（你做了什么 / 说了什么）', 'psIntervene', '', s.intervene, 76) +
      area('作业（这次留了什么）', 'psHomework', '', s.homework, 56) +
      area('下次方向', 'psNext', '', s.next, 56) +
      '<div style="display:flex;gap:8px;margin-top:16px">' +
        '<button class="btn btn-black btn-block" onclick="psySaveSession(\'' + cid + '\',\'' + (s.id||'') + '\')">保存</button>' +
      '</div>';
  }
  window.psySaveSession = function(cid, sid){
    var g = function(k){ var e = document.getElementById(k); return e ? String(e.value||'').trim() : ''; };
    if(!g('psTopic') && !g('psObserve') && !g('psNext')){ Toast('至少写一行主题或观察'); return; }
    var p = psy();
    var obj = { cid:cid, date:g('psDate') || today(), no:g('psNo'), mode:g('psMode'),
      dur:g('psDur'), topic:g('psTopic'), observe:g('psObserve'),
      intervene:g('psIntervene'), homework:g('psHomework'), next:g('psNext'), at:Date.now() };
    if(sid){
      var old = p.sessions.filter(function(x){ return x.id===sid; })[0];
      if(old) Object.assign(old, obj);
    } else {
      obj.id = uid('s'); p.sessions.push(obj);
    }
    save(); Modal.close(); render(); Toast('已记录');
  };
  window.psyDelSession = function(sid){
    var p = psy();
    p.sessions = p.sessions.filter(function(x){ return x.id !== sid; });
    save(); render(); Toast('已删除');
  };
  window.psyEthicsToggle = function(cid, key, on){
    var p = psy();
    p.ethics[cid] = p.ethics[cid] || {};
    p.ethics[cid][key] = !!on;
    save();
    // 只改这一行的文字颜色，不整页重渲染（重渲染会把人滚回顶部）
    try{
      var el = document.querySelector('input[onchange*="' + key + '"]');
      if(el && el.parentNode){
        var sp = el.parentNode.querySelector('span');
        if(sp) sp.style.color = on ? 'var(--text)' : 'var(--text2)';
      }
    }catch(e){}
  };
  window.psyExport = function(cid){
    var c = findClient(cid); if(!c){ Toast('个案不存在'); return; }
    var ss = sessionsOf(cid).sort(function(a,b){ return (a.date||'').localeCompare(b.date||''); });
    var md = '# 个案 ' + clientName(c) + '\n\n' +
      '- 年龄段：' + (c.age||'未填') + '\n- 性别：' + (c.gender||'未填') + '\n' +
      '- 频次：' + (c.freq||'未填') + '\n- 状态：' + (c.status||'进行中') + '\n' +
      '- 开始：' + (c.start||'') + '\n\n## 主诉\n' + (c.issue||'—') + '\n\n## 目标\n' + (c.goal||'—') + '\n\n';
    ss.forEach(function(s){
      md += '---\n\n### 第 ' + (s.no||'?') + ' 次 · ' + (s.date||'') + ' · ' + (s.mode||'') + ' ' + (s.dur||'') + ' 分钟\n\n';
      if(s.topic) md += '**主题**：' + s.topic + '\n\n';
      if(s.observe) md += '**观察**：' + s.observe + '\n\n';
      if(s.intervene) md += '**干预**：' + s.intervene + '\n\n';
      if(s.homework) md += '**作业**：' + s.homework + '\n\n';
      if(s.next) md += '**下次方向**：' + s.next + '\n\n';
    });
    Modal.open('导出 · ' + esc(clientName(c)),
      '<div style="font-size:12px;color:var(--text3);margin-bottom:10px">复制下面内容，可以贴进督导记录或自己的文档。</div>' +
      '<textarea class="input" style="height:340px;font-size:12px;line-height:1.7">' + esc(md) + '</textarea>' +
      '<div style="display:flex;gap:8px;margin-top:12px">' +
        '<button class="btn btn-black btn-block" onclick="psyCopyExport()">复制全部</button>' +
      '</div>', true);
    window.__psyExportText = md;
  };
  /* 数据是她的，随时能拿走 —— 不是嘴上说"可以导出"，是真的给一个文件。
     将来要拆成独立平台、或者她想换工具，这份 JSON 能直接迁走。 */
  window.psyExportAll = function(){
    try{
      var p = psy();
      var pack = {
        app: '家庭关系工作台',
        exportedAt: new Date().toISOString(),
        count: { clients: p.clients.length, sessions: p.sessions.length },
        clients: p.clients,
        sessions: p.sessions,
        ethics: p.ethics
      };
      var blob = new Blob([JSON.stringify(pack, null, 2)], { type:'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '个案数据-' + today() + '.json';
      document.body.appendChild(a); a.click();
      setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      try{ localStorage.setItem('xhs_xc_last_export', String(Date.now())); }catch(e){}
      Toast('已导出 ' + p.clients.length + ' 位个案 · ' + p.sessions.length + ' 条记录');
      setTimeout(function(){
        try{
          // 先拆掉旧卡片再插，否则 injectHomeCard 看到 id 已存在会直接 return，提醒不会消失
          var old = document.getElementById('psyHomeCard'); if(old) old.remove();
          if(currentPage === 'dashboard') injectHomeCard();
        }catch(e){}
      }, 300);
    }catch(e){ Toast('导出失败，请换个浏览器试试'); }
  };
  window.psyCopyExport = function(){
    try{ copyText(window.__psyExportText || '', '已复制'); }catch(e){ Toast('复制失败，请手动选中'); }
  };

  /* ==========================================================================
   * 页面 3：全部会谈记录
   * ========================================================================*/
  function renderSessions(){
    mountNav();
    var all = psy().sessions.slice().sort(function(a,b){ return (b.date||'').localeCompare(a.date||''); });
    if(!all.length){
      document.getElementById('content').innerHTML = head('📝 会谈记录','') +
        '<div class="card" style="background:var(--bg-soft,#faf9fb);border-style:dashed;margin-bottom:14px">' +
          '<div style="font-size:13px;font-weight:800;margin-bottom:6px">这页是干什么的</div>' +
          '<div style="font-size:12.5px;color:var(--text2);line-height:1.8">' +
            '每次谈完，记五行：这次聊了什么、你看到什么、你做了什么、留了什么作业、下次从哪接。' +
            '写给自己看的，不用工整。<br>督导前把某个个案导出来，就是一个完整的进程记录。' +
          '</div></div>' +
        emptyBox('📝','还没有会谈记录。记录是按个案存的，先去建个案，再往里记。',
          '<button class="btn btn-black btn-sm" onclick="navigate(\'psyClients\')">去个案档案</button>');
      return;
    }
    var byDate = {};
    all.forEach(function(s){ (byDate[s.date] = byDate[s.date] || []).push(s); });
    var html = Object.keys(byDate).sort().reverse().map(function(d){
      return '<div class="section-label">' + esc(d) + '</div>' +
        byDate[d].map(function(s){
          var c = findClient(s.cid);
          return '<div class="card" style="margin-bottom:8px;cursor:pointer" onclick="psyOpenClient(\'' + s.cid + '\')">' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
              '<b style="font-size:13px">' + esc(clientName(c)) + '</b>' +
              '<span class="pill" style="font-size:10px">第 ' + esc(s.no||'?') + ' 次</span>' +
              (s.mode?'<span class="pill" style="font-size:10px">'+esc(s.mode)+'</span>':'') +
            '</div>' +
            '<div style="font-size:12.5px;color:var(--text2);margin-top:6px;line-height:1.7">' + esc((s.topic||s.observe||'').slice(0,70)) + '</div>' +
          '</div>';
        }).join('');
    }).join('');
    document.getElementById('content').innerHTML =
      head('📝 会谈记录', '共 ' + all.length + ' 次',
        '<button class="btn btn-ghost btn-sm" onclick="navigate(\'psyClients\')">按个案看</button>') + html;
  }

  /* ==========================================================================
   * 页面 4：伦理自查总览
   * ========================================================================*/
  function renderEthics(){
    mountNav();
    var list = psy().clients.filter(function(c){ return c.status !== '已结束'; });
    var KEYS = [['consent','知情同意'],['confidential','保密例外'],['dual','无双重关系'],['crisis','危机预案'],['super','在督导']];
    if(!list.length){
      document.getElementById('content').innerHTML = head('⚖️ 伦理自查','') +
        emptyBox('⚖️','还没有进行中的个案。','<button class="btn btn-black btn-sm" onclick="navigate(\'psyClients\')">去个案档案</button>');
      return;
    }
    var rows = list.map(function(c){
      var e = psy().ethics[c.id] || {};
      var done = KEYS.filter(function(k){ return e[k[0]]; }).length;
      return '<div class="card" style="margin-bottom:10px">' +
        '<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">' +
          '<b style="font-size:13px">' + esc(clientName(c)) + '</b>' +
          '<span class="pill" style="font-size:10px">' + done + '/5</span>' +
          '<span style="flex:1"></span>' +
          '<button class="btn btn-ghost btn-sm" style="font-size:11px" onclick="psyOpenClient(\'' + c.id + '\')">去勾选</button>' +
        '</div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
          KEYS.map(function(k){
            var on = !!e[k[0]];
            return '<span class="pill" style="font-size:10.5px;' + (on?'':'opacity:.45') + '">' + (on?'✓ ':'○ ') + k[1] + '</span>';
          }).join('') +
        '</div></div>';
    }).join('');
    document.getElementById('content').innerHTML =
      head('⚖️ 伦理自查', list.length + ' 位进行中') +
      '<div class="card" style="background:var(--bg-soft,#faf9fb);border-style:dashed;margin-bottom:14px">' +
        '<div style="font-size:12px;color:var(--text2);line-height:1.8">' +
          '这 5 项是对每个个案的最低自查线，不是走形式。<br>' +
          '<b>知情同意</b>、<b>保密例外</b>要留书面或聊天记录；<b>双重关系</b>是最容易被投诉的一条；' +
          '<b>危机预案</b>要写清自伤风险时联系谁、转介到哪；<b>督导</b>能证明你没有独自硬扛。' +
        '</div></div>' + rows;
  }

  /* ==========================================================================
   * 页面 5：文案合规（心理学专属，不是通用违规词）
   * ========================================================================*/
  var PSY_RULES = [
    { re:/你(这就|这)?是[^，。！\n]{0,8}(症|障碍)/, lv:2, why:'诊断性表述', tip:'不能给结论。改成「这在心理学上通常和……有关」或「这种状态持续两周以上，建议找专业医生评估」。' },
    { re:/(厌学症|多动症|自闭症|躁郁|抑郁症|焦虑症|强迫症|人格障碍|PTSD|社恐|抑郁倾向)/, lv:2, why:'诊断性表述', tip:'这些是需要医生评估的临床概念，博主不能说「他是XX症」。改成描述行为：「他一走到校门口就肚子疼」。' },
    { re:/(确诊|诊断为|你就是有病)/, lv:2, why:'诊断性表述', tip:'诊断权在医疗机构，不在咨询师也不在博主。' },
    { re:/(治愈|根治|包好|保证好|一定能好|再也不复发|彻底解决)/, lv:2, why:'疗效承诺', tip:'心理问题没有"包好"。改成「很多人用这个方法缓解了……」「对我帮助很大」这类经验表述。' },
    { re:/(不用吃药|把药停了|停药就行|比吃药管用)/, lv:2, why:'替代医疗', tip:'这是最危险的一类，涉及延误治疗。删掉，或改成「用药请遵医嘱」。' },
    { re:/(替代治疗|代替心理咨询|不用看医生)/, lv:2, why:'替代医疗', tip:'可以说"科普"，不能说"替代"。' },
    { re:/(所有|每个|任何)人(都|都会)/, lv:1, why:'绝对化表述', tip:'改成「很多人」「我接触过的来访者里」。' },
    { re:/(永远|从来不|绝对)/, lv:1, why:'绝对化表述', tip:'关系里很少有"永远"。这类词让人不信，也容易被挑刺。' },
    { re:/(自杀|跳楼|割腕|轻生)/, lv:2, why:'高危话题', tip:'如果是为了蹭流量，别写。如果必须提，只做求助资源引导（如「如有需要请拨打当地心理援助热线」），不做细节描述、不做案例还原。' },
    { re:/(加微信|加V|私信我|扫码|联系方式在主页)/, lv:1, why:'站外导流', tip:'心理咨询导流是平台重点打击对象。内容里不出现，只在主页简介统一说明。' },
    { re:/(免费咨询|首咨免费|9\.9元咨询)/, lv:1, why:'低价引流', tip:'低价会筛掉真正需要长程工作的来访者，也容易引发投诉。' },
    { re:/(你有什么心理问题|评论区告诉我你的症状)/, lv:2, why:'公开征集个案', tip:'评论区不做咨询、不隔空诊断。改成「你遇到过类似的时刻吗」，只聊场景不聊症状。' }
  ];

  function renderCheck(){
    mountNav();
    var last = '';
    try{ last = lsGetStr('xhs_psy_check_draft', '') || ''; }catch(e){}
    document.getElementById('content').innerHTML =
      head('🩺 文案合规', '心理学专属，比通用违规词更细') +
      '<div class="card" style="background:var(--bg-soft,#faf9fb);border-style:dashed;margin-bottom:14px">' +
        '<div style="font-size:12px;color:var(--text2);line-height:1.8">' +
          '通用的「敏感词检查」管的是平台违禁词。<b>这一页管的是行业风险</b>：' +
          '诊断性表述、疗效承诺、替代医疗、公开征集个案 —— 这些不一定触发平台词库，但可能被投诉、被认定越界。' +
        '</div></div>' +
      '<div class="card"><textarea id="psyCheckInput" class="input" style="height:200px;font-size:13px;line-height:1.8" ' +
        'placeholder="把要发的小红书文案粘进来，先自查一遍再发。">' + esc(last) + '</textarea>' +
        '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">' +
          '<button class="btn btn-black" onclick="psyCheckRun()">开始检查</button>' +
          '<button class="btn btn-ghost" onclick="psyCheckDemo()">先看个例子</button>' +
          '<button class="btn btn-ghost" onclick="psyCheckClear()">清空</button>' +
        '</div>' +
        '<div style="font-size:11.5px;color:var(--text3);margin-top:8px;line-height:1.7">没东西可查？点「先看个例子」，会填一段典型的踩雷文案，直接看它能揪出什么。</div>' +
        '</div>' +
      '<div id="psyCheckOut"></div>';
  }
  window.psyCheckRun = function(){
    var el = document.getElementById('psyCheckInput');
    var t = el ? String(el.value||'') : '';
    try{ lsSetJSON('xhs_psy_check_draft', t); }catch(e){ try{ localStorage.setItem('xhs_psy_check_draft', JSON.stringify(t)); }catch(e2){} }
    var out = document.getElementById('psyCheckOut');
    if(!t.trim()){ out.innerHTML = emptyBox('🩺','先把文案粘进来'); return; }
    var hits = [];
    PSY_RULES.forEach(function(r){
      var m = t.match(r.re);
      if(m) hits.push({ word:m[0], lv:r.lv, why:r.why, tip:r.tip });
    });
    if(!hits.length){
      out.innerHTML = '<div class="card" style="border-color:rgba(46,160,67,.35)">' +
        '<div style="font-size:14px;font-weight:800;color:#2ea043;margin-bottom:6px">✅ 没查到心理学专属风险</div>' +
        '<div style="font-size:12px;color:var(--text2);line-height:1.75">' +
        '这一页只查行业风险（诊断、疗效、替代医疗、公开征集个案）。平台违禁词请再用「发文检查」跑一遍，两个都过再发。</div></div>';
      return;
    }
    var hi = hits.filter(function(h){ return h.lv===2; });
    out.innerHTML = '<div class="card" style="border-color:rgba(194,59,82,.35)">' +
      '<div style="font-size:14px;font-weight:800;margin-bottom:4px">' +
        (hi.length ? '⚠️ 有 ' + hi.length + ' 处高风险，建议改完再发' : '有 ' + hits.length + ' 处建议调整') + '</div>' +
      '<div style="font-size:11.5px;color:var(--text3);margin-bottom:12px">按风险从高到低排</div>' +
      hits.sort(function(a,b){ return b.lv-a.lv; }).map(function(h){
        return '<div style="padding:10px 0;border-bottom:1px solid var(--line)">' +
          '<div style="display:flex;align-items:center;gap:8px;margin-bottom:5px">' +
            '<span class="pill" style="font-size:10px;' + (h.lv===2?'background:#fdecef;color:#c23b52':'') + '">' + (h.lv===2?'高风险':'建议改') + '</span>' +
            '<b style="font-size:12.5px">' + esc(h.why) + '</b>' +
            '<span style="font-size:12px;color:var(--text3)">命中：' + esc(h.word) + '</span>' +
          '</div>' +
          '<div style="font-size:12.5px;color:var(--text2);line-height:1.75">' + esc(h.tip) + '</div>' +
        '</div>';
      }).join('') + '</div>';
  };
  window.psyCheckDemo = function(){
    var el = document.getElementById('psyCheckInput');
    if(el){
      el.value = '孩子突然不肯上学，你这就是厌学症。我用这套方法治愈过上百个孩子，保证三周就能好，不用吃药。有类似情况的评论区告诉我你的症状，也可以加微信细聊。';
    }
    window.psyCheckRun();
  };
  window.psyCheckClear = function(){
    var el = document.getElementById('psyCheckInput'); if(el) el.value='';
    var out = document.getElementById('psyCheckOut'); if(out) out.innerHTML='';
    try{ localStorage.removeItem('xhs_psy_check_draft'); }catch(e){}
  };


  /* ==========================================================================
   * 页面 6：内容复利
   * ------------------------------------------------------------------------
   * 客户原话：「个案管理对我来说，最重要的目的不是存储，而是这些独属于我的内容
   * 能够内容复利。我之前是放在 obsidian 里的，可以经常指定特定内容，和 AI 交互
   * 沟通，让知识内容不断复利。」
   *
   * 所以这一页不是"再做一个知识库"，是「挑几条 → 给个动作 → 出东西 → 存回去」。
   * 素材来源三类：知识库（她存的框架）、会谈记录（她的一手观察）、笔记（她写过的）。
   * 会谈记录含个案信息，勾选时会明确提示先脱敏 —— 这是伦理问题，不能装看不见。
   * ========================================================================*/
  var cpSel = {};        // { 'kn:xxx': true }
  var cpMsgs = [];       // [{role:'user'|'ai', text}]
  var cpBusy = false;
  var cpOut = '';        // 最新一版产出

  function cpSources(){
    var out = [];
    try{
      out.push({ k:'kn', name:'知识库', hint:'你存的理论框架、话术模板',
        items:(Store.data.knowledge||[]).filter(function(x){return x && x.title;})
          .map(function(x){ return { id:x.id, t:x.title, b:String(x.body||'') }; }) });
    }catch(e){}
    try{
      out.push({ k:'ss', name:'会谈记录', hint:'你的一手观察（含个案信息，发之前先脱敏）', warn:true,
        items: psy().sessions.map(function(x){
          return { id:x.id, t:(x.date||'') + ' · 第' + (x.no||'?') + '次 · ' + String(x.topic||'').slice(0,24),
                   b:[x.topic, x.observe, x.intervene, x.homework, x.next].filter(Boolean).join(' / ') };
        }) });
    }catch(e){}
    try{
      out.push({ k:'ct', name:'我的笔记', hint:'你写过、但还没发出去的内容',
        items:(Store.data.contents||[]).filter(function(x){return x && x.title;})
          .map(function(x){ return { id:x.id, t:x.title, b:String(x.body||'') }; }) });
    }catch(e){}
    return out;
  }
  function cpCount(){ return Object.keys(cpSel).filter(function(k){ return cpSel[k]; }).length; }
  function cpHasWarn(){
    // 必须「真的勾中了某条会谈记录」才提示，不能只看 key 存在（否则没勾也弹黄条）
    try{
      return cpSources().some(function(g){
        if(g.k !== 'ss') return false;
        return (g.items || []).some(function(it){ return !!cpSel['ss:' + it.id]; });
      });
    }catch(e){ return false; }
  }
  function cpPicked(){
    // 返回选中条目的完整内容（每条截断，防止 prompt 过长）
    var out = [];
    cpSources().forEach(function(g){
      g.items.forEach(function(it){
        if(cpSel[g.k + ':' + it.id]){
          out.push('【' + g.name + '】' + String(it.t||'').slice(0,60) + '\n' + String(it.b||'').replace(/\s+/g,' ').slice(0,600));
        }
      });
    });
    return out;
  }

  function renderCompound(){
    mountNav();
    var groups = cpSources();
    var n = cpCount();
    var total = groups.reduce(function(a,g){ return a + g.items.length; }, 0);

    var srcHtml = groups.map(function(g){
      if(!g.items.length){
        return '<div style="padding:10px 0;border-bottom:1px solid var(--line)">' +
          '<div style="font-size:12.5px;font-weight:700;color:var(--text3)">' + g.name + ' · 还没有内容</div>' +
          '<div style="font-size:11.5px;color:var(--text4);margin-top:3px">' + g.hint + '</div></div>';
      }
      return '<div style="padding:10px 0;border-bottom:1px solid var(--line)">' +
        '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">' +
          '<b style="font-size:12.5px">' + g.name + '</b>' +
          '<span class="pill" style="font-size:10px">' + g.items.length + '</span>' +
          (g.warn ? '<span class="pill" style="font-size:10px;color:#c47f1a">含个案信息</span>' : '') +
          '<span style="flex:1"></span>' +
          '<button class="btn btn-ghost" style="font-size:10.5px;padding:2px 8px" onclick="psyCpAll(\'' + g.k + '\',true)">全选</button>' +
          '<button class="btn btn-ghost" style="font-size:10.5px;padding:2px 8px" onclick="psyCpAll(\'' + g.k + '\',false)">清空</button>' +
        '</div>' +
        '<div style="font-size:11.5px;color:var(--text4);margin-bottom:6px">' + g.hint + '</div>' +
        g.items.slice(0,6).map(function(it){
          var kk = g.k + ':' + it.id;
          var on = !!cpSel[kk];
          return '<label style="display:flex;gap:9px;align-items:flex-start;padding:7px 8px;border-radius:7px;cursor:pointer;' +
            (on ? 'background:rgba(122,92,142,.08)' : '') + '">' +
            '<input type="checkbox" ' + (on?'checked':'') + ' onchange="psyCpToggle(\'' + kk + '\',this.checked)" ' +
              'style="flex:0 0 auto;width:15px;height:15px;margin:3px 0 0 0">' +
            '<div style="flex:1;min-width:0">' +
              '<div style="font-size:12px;font-weight:600;line-height:1.5">' + esc(String(it.t||'').slice(0,42)) + '</div>' +
              '<div style="font-size:11px;color:var(--text3);line-height:1.55;margin-top:2px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical">' +
                esc(String(it.b||'').replace(/\s+/g,' ').slice(0,60)) + '</div>' +
            '</div></label>';
        }).join('') +
        (g.items.length > 6 ? '<div style="font-size:11px;color:var(--text4);padding:4px 8px">还有 ' + (g.items.length-6) + ' 条，先在上面的知识库/会谈记录里翻</div>' : '') +
        '</div>';
    }).join('');

    var actions = [
      ['topic','提炼选题','从这些内容里找出 5 个能写小红书的选题'],
      ['note','写成一篇笔记','按我的语气写成一篇完整笔记'],
      ['common','找共性','这些个案之间反复出现的模式是什么'],
      ['course','课程大纲','整理成一个可对外讲的课程大纲'],
      ['free','我自己问','直接在下面输入']
    ];

    document.getElementById('content').innerHTML =
      head('🧪 内容复利', '挑几条 → 给个动作 → 出东西 → 存回去',
        '<button class="btn btn-black btn-sm" onclick="psyCpImport()">＋ 粘一段笔记</button>' +
        '<button class="btn btn-ghost btn-sm" onclick="navigate(\'psyClients\')">去个案档案</button>') +
      '<div class="card" style="background:var(--bg-soft,#faf9fb);border-style:dashed;margin-bottom:14px">' +
        '<div style="font-size:12.5px;color:var(--text2);line-height:1.85">' +
          '这页不是知识库。知识库是<b>往里放</b>，这页是<b>拿出来用</b>：' +
          '左边勾几条你自己的内容，右边选一个动作，AI 基于<b>这几条</b>产出新东西，产完可以再存回知识库。<br>' +
          '<span style="color:var(--text3)">跟 Obsidian 那套的区别：不用装插件、不用自己写 prompt，动作是现成的；想自己写也留了输入框。</span>' +
        '</div></div>' +
      '<div class="grid grid-2" style="gap:14px;align-items:start">' +
        '<div class="card"><div class="card-title">① 选素材 <span class="pill" style="font-size:10px">已选 ' + n + ' / ' + total + '</span></div>' +
          (total ? srcHtml : ('<div style="padding:16px 4px;text-align:center">' +
            '<div style="font-size:13px;color:var(--text2);line-height:1.8;margin-bottom:12px">' +
              '这里现在还是空的 —— 因为还没有素材。<br>' +
              '<span style="color:var(--text3);font-size:12px">素材从三个地方来：你在 Obsidian 里的笔记、你记过的会谈、你写过的稿子。</span>' +
            '</div>' +
            '<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">' +
              '<button class="btn btn-black btn-sm" onclick="psyCpImport()">📥 粘一段 Obsidian 的笔记</button>' +
              '<button class="btn btn-ghost btn-sm" onclick="navigate(\'psyClients\')">🧠 先去建个案</button>' +
            '</div></div>')) +
          (cpHasWarn ? '<div style="margin-top:10px;padding:9px 11px;border-radius:8px;background:#fff8e6;border:1px solid #f0d9a8;font-size:11.5px;line-height:1.7;color:#8a6320">' +
            '<b>你选了会谈记录。</b>发出去之前，把里面的真名、单位、能对上的细节换成代号或删掉。' +
            'AI 这边不会留存，但记录本身属于来访者。</div>' : '') +
        '</div>' +
        '<div class="card"><div class="card-title">② 干什么</div>' +
          '<div style="display:flex;flex-wrap:wrap;gap:8px">' +
            actions.map(function(a){
              return '<button class="btn ' + (a[0]==='free'?'btn-ghost':'btn-black') + ' btn-sm" onclick="psyCpRun(\'' + a[0] + '\')">' + a[1] + '</button>';
            }).join('') +
          '</div>' +
          '<div style="margin-top:10px"><textarea id="cpFree" class="input" style="height:64px;font-size:12.5px" placeholder="也可以直接问，比如「这几条里我最该写成哪一篇」「帮我找两个个案之间的共同点」"></textarea></div>' +
          '<div id="cpOutBox" style="margin-top:12px"></div>' +
        '</div>' +
      '</div>';
    cpRenderOut();
  }

  /* 她有 Obsidian，素材在本地。不能读她的 vault，但可以让她一键粘进来 —— 
     粘完立刻能勾、能用，这是"内容复利"从空到有的最短路径。 */
  window.psyCpImport = function(){
    Modal.open('粘一段笔记',
      '<div style="font-size:12px;color:var(--text3);line-height:1.7;margin-bottom:12px">' +
        '从 Obsidian 里复制一段，粘进来就变成素材。以后再打开这页，它就能被勾选。' +
      '</div>' +
      '<div class="form-group"><label class="label">标题</label>' +
        '<input id="cpImpTitle" class="input" placeholder="如：边界感的三句话术 / 家庭系统笔记"></div>' +
      '<div class="form-group"><label class="label">内容</label>' +
        '<textarea id="cpImpBody" class="input" style="height:220px;font-size:12.5px;line-height:1.8" placeholder="粘在这里，多长都行"></textarea></div>' +
      '<div style="display:flex;gap:8px;margin-top:14px">' +
        '<button class="btn btn-black btn-block" onclick="psyCpImportSave()">存为素材</button>' +
      '</div>', true);
  };
  window.psyCpImportSave = function(){
    var t = (document.getElementById('cpImpTitle') || {}).value || '';
    var b = (document.getElementById('cpImpBody') || {}).value || '';
    if(!String(t).trim() && !String(b).trim()){ Toast('标题或内容写一个'); return; }
    try{
      Store.data.knowledge = Store.data.knowledge || [];
      Store.data.knowledge.unshift({
        id: 'kn' + Date.now(),
        title: String(t).trim() || ('粘贴笔记 · ' + new Date().toLocaleDateString('zh-CN')),
        body: String(b).trim(),
        cat: '导入',
        at: Date.now()
      });
      save(); Modal.close(); renderCompound();
      Toast('已存为素材，现在可以勾了');
    }catch(e){ Toast('保存失败'); }
  };

  window.psyCpToggle = function(k, on){
    cpSel[k] = !!on;
    renderCompound();
  };
  window.psyCpAll = function(k, on){
    var g = cpSources().filter(function(x){ return x.k === k; })[0];
    if(!g) return;
    g.items.forEach(function(it){ cpSel[k + ':' + it.id] = !!on; });
    renderCompound();
  };

  function cpRenderOut(){
    var box = document.getElementById('cpOutBox');
    if(!box) return;
    if(!cpMsgs.length){ box.innerHTML = ''; return; }
    box.innerHTML = cpMsgs.map(function(m){
      if(m.role === 'user'){
        return '<div style="font-size:11.5px;color:var(--text3);margin:10px 0 4px;text-align:right">' + esc(m.text) + '</div>';
      }
      return '<div style="font-size:12.5px;line-height:1.8;padding:10px 12px;border-radius:9px;background:var(--bg-soft,#faf9fb);border:1px solid var(--line);white-space:pre-wrap">' + esc(m.text) + '</div>';
    }).join('') +
    (cpOut ? '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">' +
      '<button class="btn btn-ghost btn-sm" onclick="psyCpCopy()">📋 复制</button>' +
      '<button class="btn btn-ghost btn-sm" onclick="psyCpSave()">⭐ 存进知识库</button>' +
      '<button class="btn btn-ghost btn-sm" onclick="psyCpClear()">重新开始</button>' +
    '</div>' +
    '<div style="margin-top:10px"><textarea id="cpFollow" class="input" style="height:52px;font-size:12.5px" placeholder="接着说，比如「第二个选题展开写」「再狠一点，别像科普」"></textarea>' +
    '<button class="btn btn-black btn-sm" style="margin-top:8px" onclick="psyCpFollow()">继续</button></div>' : '');
  }
  window.psyCpClear = function(){ cpMsgs = []; cpOut = ''; cpRenderOut(); };

  var CP_SYS = '你是一位同时做心理咨询和内容创作的人的专业助手。规则：'
    + '1) 只基于用户提供的素材说话，不要引入素材里没有的案例、数据、理论流派；'
    + '2) 输出要能直接用，不要写"以下是""希望对你有帮助"这类客套；'
    + '3) 涉及个案的内容一律用「来访者」「她/他」指代，绝不复述可能识别身份的信息；'
    + '4) 不给诊断、不承诺疗效，写科普时用「通常和……有关」而不是「你就是……」。';

  function cpAsk(action, extra){
    var picked = cpPicked();
    if(!picked.length){ Toast('先勾几条素材'); return; }
    var TASK = {
      topic:'请从这些素材里提炼 5 个可以直接写小红书的选题。每个给出：①标题（20 字内、有具体场景、不要术语） ②一句话切入角度 ③这条适合谁看。',
      note:'请基于这些素材写一篇完整的小红书笔记。要求：开头用一个具体场景或一句原话，中间给 2-3 个能照着做的方法，结尾留一句让人想评论的话。语气像跟朋友聊天，不要写成心理学科普。600-800 字。',
      common:'请找出这些素材之间反复出现的模式：哪些主题一再出现、哪些人的处境在结构上相似、哪些是我自己反复在用的假设。分点说，每点给一句依据（引用素材里的哪句话）。',
      course:'请把这些素材整理成一个可以对外讲的课程大纲：4-6 个模块，每个模块写清「解决谁的什么问题」「讲什么」「留什么作业」。不要写成理论目录，要按学员的真实困惑排。',
      free: extra || ''
    };
    if(!TASK[action] || !TASK[action].trim()){ Toast('先写你想问什么'); return; }
    var prompt = '【素材，共 ' + picked.length + ' 条】\n' + picked.join('\n\n---\n\n') +
      '\n\n【我要你做的】\n' + TASK[action];
    if(cpMsgs.length){
      prompt = '【之前聊到的】\n' + cpMsgs.map(function(m){ return (m.role==='user'?'我：':'你：') + m.text; }).join('\n').slice(-2000) +
        '\n\n' + prompt;
    }
    cpMsgs.push({ role:'user', text: TASK[action].slice(0,50) + (TASK[action].length>50?'…':'') });
    cpBusy = true; cpRenderOut();
    var box = document.getElementById('cpOutBox');
    if(box) box.innerHTML += '<div style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--text3);padding:10px 0"><span class="stream-pulse"></span><span>AI 正在读你的素材…（一般 20-40 秒）</span></div>';
    aiAsk(prompt, CP_SYS).then(function(r){
      cpBusy = false;
      if(!r || !r.ok){
        cpMsgs.push({ role:'ai', text:'没写成：' + ((r && r.msg) || 'AI 暂时没响应，再试一次') });
      } else {
        cpOut = String(r.text||'').trim();
        cpMsgs.push({ role:'ai', text: cpOut });
      }
      cpRenderOut();
    }).catch(function(e){
      cpBusy = false;
      cpMsgs.push({ role:'ai', text:'出错了：' + (e && e.message ? e.message : '未知错误') });
      cpRenderOut();
    });
  }
  window.psyCpRun = function(action){
    if(cpBusy){ Toast('还在写，等一下'); return; }
    var extra = '';
    if(action === 'free'){
      var el = document.getElementById('cpFree');
      extra = el ? String(el.value||'').trim() : '';
    }
    cpAsk(action, extra);
  };
  window.psyCpFollow = function(){
    if(cpBusy){ Toast('还在写，等一下'); return; }
    var el = document.getElementById('cpFollow');
    var q = el ? String(el.value||'').trim() : '';
    if(!q){ Toast('先说你要改什么'); return; }
    el.value = '';
    cpAsk('free', q);
  };
  window.psyCpCopy = function(){
    try{ copyText(cpOut, '已复制'); }catch(e){ Toast('复制失败，请手动选中'); }
  };
  window.psyCpSave = function(){
    if(!cpOut){ Toast('还没有产出'); return; }
    try{
      Store.data.knowledge = Store.data.knowledge || [];
      Store.data.knowledge.unshift({
        id:'kn' + Date.now(),
        title:'复利产出 · ' + new Date().toLocaleDateString('zh-CN'),
        body: cpOut,
        cat:'复利产出',
        at: Date.now()
      });
      save();
      Toast('已存进知识库，下次能再被勾选 👍');
    }catch(e){ Toast('保存失败'); }
  };

  /* ---------- 接管导航 ----------
   * 客户反馈「左侧有内容复利，点了没反应」。
   * 根因：SW 对 JS 用的是 stale-while-revalidate —— 先给缓存再后台更新，
   * 所以她那台机器还在跑旧版 app.js（render 的 switch 里没有 psy 页面），
   * 而 pro-psy.js 已经是新的（菜单画得出来）。两者对不上 = 点了没动静。
   * 修法不依赖 app.js 版本：这里直接接管 navigate，psy 页面自己渲染。 */
  function goPsy(page){
    try{
      // 同步 app.js 的状态：高亮、标题、抽屉、滚动位置
      try{ currentPage = page; }catch(e){}
      try{
        var tt = document.getElementById('topbarTitle');
        if(tt && PageMeta && PageMeta[page]) tt.textContent = PageMeta[page].t;
      }catch(e){}
      document.querySelectorAll('.nav-item, .tab-item, .bt-item').forEach(function(el){
        el.classList.toggle('active', el.dataset.page === page);
      });
      var sb = document.getElementById('sidebar'); if(sb) sb.classList.remove('open');
      var mk = document.getElementById('mask'); if(mk) mk.classList.remove('show');
      window.PsyPages[page]();
      window.scrollTo({ top: 0 });
      badge();
      return true;
    }catch(e){ return false; }
  }
  function isPsy(page){ return !!(page && /^psy/.test(page) && window.PsyPages && typeof window.PsyPages[page] === 'function'); }

  // ① 覆盖 window.navigate：管内联 onclick="navigate('psy…')"
  var _origNavigate = window.navigate;
  window.navigate = function(page){
    if(isPsy(page)){ if(goPsy(page)) return; }
    return _origNavigate.apply(this, arguments);
  };

  /* ② 捕获阶段拦截侧边栏点击。
   * app.js 里是 el.addEventListener('click', ()=>navigate(el.dataset.page)) —— 
   * 它调的是文件内部那个 navigate，不是 window 上的，所以覆盖 window 管不到它。
   * 只有在 document 的捕获阶段先拦下来，才能保证「点了一定有反应」。 */
  document.addEventListener('click', function(e){
    try{
      var el = e.target && e.target.closest ? e.target.closest('.nav-item, .tab-item, .bt-item') : null;
      if(!el) return;
      var p = el.dataset.page;
      if(isPsy(p)){
        e.preventDefault();
        e.stopPropagation();
        goPsy(p);
      }
    }catch(err){}
  }, true);

  /* ==========================================================================
   * 页面 7：数据与隐私
   * ------------------------------------------------------------------------
   * 客户原话：「内容存在服务器上吗？哪天你突然消失了，我的东西是不是都没了？」
   *        「谁凭网址都能进？」
   *        「总不能把希望建立在'你为人负责靠谱'上」
   * 她要的不是保证，是能自己核对的边界。所以这一页只写事实，不写承诺。
   * ========================================================================*/
  function renderPrivacy(){
    mountNav();
    var p = psy();
    var nC = p.clients.length, nS = p.sessions.length, nK = (Store.data.knowledge || []).length;

    function row(icon, title, body){
      return '<div style="padding:13px 0;border-bottom:1px solid var(--line)">' +
        '<div style="display:flex;gap:9px;align-items:flex-start">' +
          '<span style="font-size:15px;line-height:1.4">' + icon + '</span>' +
          '<div style="flex:1;min-width:0">' +
            '<div style="font-size:13px;font-weight:700;margin-bottom:4px">' + title + '</div>' +
            '<div style="font-size:12.5px;color:var(--text2);line-height:1.8">' + body + '</div>' +
          '</div></div></div>';
    }

    document.getElementById('content').innerHTML =
      head('🔐 数据与隐私', '这一页只写事实，不写保证') +
      '<div class="card" style="margin-bottom:14px">' +
        '<div style="display:flex;gap:18px;flex-wrap:wrap">' +
          '<div><div style="font-size:11px;color:var(--text3)">个案</div><div style="font-size:19px;font-weight:800">' + nC + '</div></div>' +
          '<div><div style="font-size:11px;color:var(--text3)">会谈记录</div><div style="font-size:19px;font-weight:800">' + nS + '</div></div>' +
          '<div><div style="font-size:11px;color:var(--text3)">知识/素材</div><div style="font-size:19px;font-weight:800">' + nK + '</div></div>' +
        '</div>' +
        '<div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap">' +
          '<button class="btn btn-black btn-sm" onclick="psyExportAll()">📦 导出全部数据</button>' +
        '</div>' +
        '<div style="font-size:11.5px;color:var(--text3);margin-top:8px;line-height:1.7">' +
          '下载一个 JSON 文件，里面是个案、会谈记录、知识库的全部内容。不用经过任何人，随时能导。</div>' +
      '</div>' +

      '<div class="card">' +
        row('📍', '数据存在哪里',
          '存在这台服务的硬盘上（不是只存在你浏览器里）。这样做的好处：换电脑、换手机、清缓存，登录回来东西还在。') +
        row('👁️', '谁能看到',
          '只有你自己。<b>卖家后台看不到你的个案和会谈内容</b> —— 那边只有三样：你的授权码、到期日、最近一次登录时间。' +
          '后台没有任何入口能打开你的档案。') +
        row('🚪', '别人能不能进',
          '地址是一串随机字符（你现在这个链接），别人不知道地址就进不来。所以这个链接只发你自己，别放进群或公开页。') +
        row('📤', '你不用了怎么办',
          '点上面的「导出全部数据」，所有内容打包成一个文件带走。格式是通用的 JSON，换任何工具都能导入。') +
        row('🗑️', '想删掉怎么办',
          '跟卖家说一声，删掉这个账号即可，服务器上的文件会一并清除。删之前建议先导一份。') +
        '<div style="padding:13px 0 3px">' +
          '<div style="font-size:12px;color:var(--text3);line-height:1.85">' +
            '<b style="color:var(--text2)">有一件事我得说实话：</b>' +
            '数据存在服务器上，服务器的运维权限在服务商和我这里。' +
            '这一层<b>没法用技术向你证明</b>我没有看过 —— 任何人说"绝对看不到"都是在骗你。' +
            '我能做到的是：后台不给你开入口、内容不做任何展示、导出必须由你本人操作。' +
            '<br>如果你需要更强的保证，可以把个案里的真名换成代号（默认就建议这么做），' +
            '这样即使文件被别人看到，也对不上具体是谁。' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  /* ---------- 挂载 ---------- */
  window.PsyPages = {
    psyClients: renderClients,
    psyClient: renderClient,
    psySessions: renderSessions,
    psyEthics: renderEthics,
    psyCheck: renderCheck,
    psyCompound: renderCompound,
    psyPrivacy: renderPrivacy
  };

  /* ---------- 品牌替换（只在 xc 版） ----------
   * 不改 HTML 模板，避免两个版本维护两份 index.html。
   * 直接替换文本节点：客户看到的每一处 Crazy Friday 都变成「小彩老师」。 */
  function brandize(){
    try{
      var FULL = '小彩老师的家庭关系工作台';
      var SHORT = '小彩老师';
      // 正文里的品牌名用短名 —— 「夜深了，还在努力，小彩老师」通顺，
      // 「…，小彩老师的家庭关系工作台」就不像人话。全名只用在标题、开屏、登录门。
      var MAP = [
        ['Crazy Friday · WORKBENCH', FULL],
        ['Crazy Friday.', SHORT],
        ['Crazy Friday', SHORT],
        ['小红书AI运营工作台', '家庭关系工作台'],
        ['小红书AI工作台', '家庭关系工作台']
      ];
      var walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
      var n, nodes = [];
      while((n = walk.nextNode())) nodes.push(n);
      nodes.forEach(function(node){
        var t = node.nodeValue || '';
        if(!/Crazy Friday|小红书AI(运营)?工作台/.test(t)) return;
        MAP.forEach(function(m){ t = t.split(m[0]).join(m[1]); });
        node.nodeValue = t;
      });
      // 侧边栏是「主名 + 副名」两行，直接按位置写死，避免两行都说同一句话
      // 侧边栏只有 150px 宽，全名放不下 —— 拆成「小彩老师 / 家庭关系工作台」两行读起来还是全名，
      // 其他地方（开屏、登录门、页面标题、分享卡片）都用完整名。
      var bn = document.querySelector('.brand-name'); if(bn) bn.textContent = '小彩老师';
      var bs = document.querySelector('.brand-sub');  if(bs) bs.textContent = '家庭关系工作台';
      // 开屏页 / 登录门 / 页面标题 —— 这三处空间够，用完整名
      document.querySelectorAll('.lg-name,.splash-name').forEach(function(e){
        e.textContent = '小彩老师的家庭关系工作台';
      });
      // logo 换成她的主色，别用别人的红色
      var lg = document.querySelector('.brand-logo');
      if(lg && !lg.dataset.xc){
        lg.dataset.xc = '1';
        lg.style.background = 'linear-gradient(135deg,#8a6aa0,#5f4573)';
        lg.innerHTML = '<span style="color:#fff;font-size:14px;font-weight:800;letter-spacing:1px">彩</span>';
      }
      document.title = '小彩老师的家庭关系工作台';
      var am = document.querySelector('meta[name="apple-mobile-web-app-title"]');
      if(am) am.setAttribute('content', '小彩老师');
    }catch(e){}
  }

  /* 备份提醒：说了"每月提醒你导一次"，就得真提醒。
     30 天没导出、且有数据时，在首页挂一条 —— 不弹窗、不打扰，但看得见。 */
  function backupHintHtml(){
    try{
      var p = psy();
      var n = p.clients.length + p.sessions.length + (Store.data.knowledge||[]).length;
      if(n <= 0) return '';
      var last = Number(localStorage.getItem('xhs_xc_last_export') || 0);
      var days = last ? Math.floor((Date.now() - last) / 86400000) : 999;
      if(days < 30) return '';
      return '<div style="margin:8px 0 10px;padding:9px 11px;border-radius:8px;background:#fff8e6;border:1px solid #f0d9a8;font-size:11.5px;line-height:1.7;color:#8a6320">' +
        '<b>' + (last ? ('已经 ' + days + ' 天没导出了') : '还没导出过备份') + '。</b>' +
        '个案和记录都在服务器上，但建议每个月存一份到自己电脑 —— 万一哪天网断了、或者我不做了，你手上还有。' +
        '<div style="margin-top:7px"><button class="btn btn-ghost btn-sm" style="font-size:11px;padding:3px 10px" onclick="psyExportAll()">现在就导一份</button></div>' +
        '</div>';
    }catch(e){ return ''; }
  }

  /* ---------- 首页入口卡：菜单只有四个词，客户看不出这四块干什么 ----------
   * 在她每次回到首页时，把「这四块分别解决什么」摆在最上面，点一下就能进。
   * 只在她自己的账号出现，通用版没有这个文件内容。 */
  function injectHomeCard(){
    try{
      if(typeof currentPage === 'undefined' || currentPage !== 'dashboard') return;
      var c = document.getElementById('content');
      if(!c || document.getElementById('psyHomeCard')) return;
      var rows = [
        ['psyClients','🧠','个案档案','每个来访者一页：代号、主诉、目标、停在哪'],
        ['psySessions','📝','会谈记录','每次谈完记五行，下次开口前扫一眼'],
        ['psyEthics','⚖️','伦理自查','五项打勾。真被投诉，这是你能拿出来的东西'],
        ['psyCheck','🩺','文案合规','发之前查一遍：别被认定诊断、别承诺疗效']
      ];
      // 资产计数：让她看见「这里的东西在变多」—— 也是这套东西最难被替代的地方
      var pp = psy();
      var nC = pp.clients.length, nS = pp.sessions.length;
      var nK = (Store.data.knowledge || []).length;
      var assetTxt = (nC + nS + nK) > 0
        ? ('已积累 <b>' + nC + '</b> 位个案 · <b>' + nS + '</b> 条会谈记录 · <b>' + nK + '</b> 条可复用素材')
        : '还是空的。建第一个个案，这里就开始积累';
      var div = document.createElement('div');
      div.id = 'psyHomeCard';
      div.innerHTML =
        '<div class="card" style="margin-bottom:14px;border:1px solid rgba(122,92,142,.28)">' +
          '<div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">' +
            '<b style="font-size:14px">🧠 个案管理</b>' +
            '<span class="pill" style="font-size:10px">你这边独有的</span>' +
          '</div>' +
          '<div style="font-size:11.5px;color:var(--text3);line-height:1.7;margin-bottom:8px">' + assetTxt + '</div>' +
          backupHintHtml() +
          '<div style="font-size:12px;color:var(--text3);line-height:1.7;margin-bottom:10px">上面那一堆是「把内容发出去」，这四块是「把人接住」。点进去看看，都用得上。</div>' +
          rows.map(function(r){
            return '<div onclick="navigate(\''+r[0]+'\')" style="display:flex;gap:10px;align-items:flex-start;padding:9px 0;border-top:1px solid var(--line);cursor:pointer">' +
              '<span style="font-size:15px;line-height:1.3">'+r[1]+'</span>' +
              '<div style="flex:1;min-width:0">' +
                '<div style="font-size:12.5px;font-weight:700">'+r[2]+'</div>' +
                '<div style="font-size:11.5px;color:var(--text3);line-height:1.6;margin-top:2px">'+r[3]+'</div>' +
              '</div><span style="color:var(--text4);font-size:14px">›</span></div>';
          }).join('') +
        '</div>';
      c.insertBefore(div, c.firstChild);
    }catch(e){}
  }

  /* ---------- 清掉通用版带过来的种子数据 ----------
   * 她的账号是从通用版 seed 出来的：选题雷达里是「通勤妆 3 分钟」「小个子显高穿搭」，
   * 发布计划里 7 条「待定选题」还标着逾期，对标账号是「美妆小M」。
   * 她第一眼看到这些，会觉得「这不是我的东西」—— 比空着难受得多。
   * 只删能确认是种子特征的数据，她自己建的绝不动；执行一次后打标记。 */
  function cleanSeedData(){
    try{
      if(!Store || !Store.data) return;
      if(localStorage.getItem('xhs_xc_clean_v1') === '1') return;
      var d = Store.data;
      var hit = 0;
      // 选题池：Seed.topics 的 id 是 t1…t24，她自己建的 id 是时间戳串 —— 按这个区分
      if(Array.isArray(d.topicPool)){
        var b0 = d.topicPool.length;
        d.topicPool = d.topicPool.filter(function(x){ return !(x && /^t\d{1,3}$/.test(String(x.id||''))); });
        hit += b0 - d.topicPool.length;
      }
      // 内容 / 灵感 / 收藏：按种子标题特征删（这些标题只可能来自通用版预设）
      var BAD = /通勤妆|显高穿搭|宝宝辅食|油皮亲妈|化妆刷|减脂期外卖|出租屋|空气炸锅|小个子女生|冷白皮|梨形身材|千元机横评|快手菜合集|AirPods|iPad 配件|citywalk|小众旅行地|增肌 90 天|拉伸|收纳神器|升主管|碎片学习|涨粉 1 万|标题公式|粉底液|口红/;
      ['contents','ideas','favorites'].forEach(function(k){
        if(!Array.isArray(d[k])) return;
        var before = d[k].length;
        d[k] = d[k].filter(function(x){ return !BAD.test((x && x.title) || ''); });
        hit += before - d[k].length;
      });
      // 占位排期（7 条「待定选题」）
      if(Array.isArray(d.schedule)){
        var b2 = d.schedule.length;
        d.schedule = d.schedule.filter(function(x){ return !(x && (x.tpl || x.title === '待定选题')); });
        hit += b2 - d.schedule.length;
      }
      // 假爆款 / 假对标 / 假达人 / 假素材 —— 这些全是通用版 seed 的，她自己一条都还没建
      if(hit > 0){
        if(Array.isArray(d.viralPool) && d.viralPool.length) { hit += d.viralPool.length; d.viralPool = []; }
        if(Array.isArray(d.benchmarks) && d.benchmarks.length) { hit += d.benchmarks.length; d.benchmarks = []; }
        if(Array.isArray(d.creators) && d.creators.length) { hit += d.creators.length; d.creators = []; }
        if(Array.isArray(d.assets) && d.assets.length) { d.assets = []; }
        if(d.diagnosis) { try{ delete d.diagnosis; }catch(e){} }
      }
      if(hit > 0){
        save();
        localStorage.setItem('xhs_xc_clean_v1','1');
        console.log('[小彩版] 已清掉 ' + hit + ' 条通用版种子数据');
      }
    }catch(e){}
  }

  function boot(){
    mountNav(); mountMeta(); badge(); brandize(); injectHomeCard();
    setTimeout(cleanSeedData, 900);
    setTimeout(function(){ try{ if(typeof render==='function') render(); }catch(e){} }, 1400);
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  // 开屏页 / 登录页是后渲染的，补两次
  setTimeout(brandize, 700);
  setTimeout(brandize, 1800);
  setTimeout(brandize, 3200);
  // app.js 每次渲染后刷新角标
  var _t = setInterval(function(){
    if(document.getElementById('sideNav')){ mountNav(); badge(); clearInterval(_t); }
  }, 400);
  setTimeout(function(){ mountNav(); badge(); }, 1200);
  // 首页是每次 navigate 重绘的，卡片会被冲掉 —— 低频补插，30 次后自停（约 40 秒，覆盖首屏交互）
  var _hc = 0, _hcT = setInterval(function(){
    _hc++;
    if(_hc > 30){ clearInterval(_hcT); return; }
    injectHomeCard();
  }, 1300);
  document.addEventListener('click', function(e){
    var a = e.target && e.target.closest ? e.target.closest('.nav-item') : null;
    if(a && /^psy/i.test(a.dataset.page||'')) setTimeout(badge, 60);
  }, true);
})();
