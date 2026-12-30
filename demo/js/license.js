/* ================= Crazy Friday. 授权系统（云端双轨 V5.4） =================
 * 客户激活码机制：专属链接(uid) 隔离数据 + 激活码控制有效期
 * 双轨校验：
 *   本地：快速解码激活码（防"随手改日期"）
 *   云端：白名单登记校验（防破解，可远程吊销），配置 xhs_cloud_api 后生效
 *   降级：云端不可达时自动用本地校验，绝不误锁正常用户
 */
'use strict';
const LIC_SEED = 20260826; // 混淆种子（防轻易破解）

/* V7.12.2 平台网关要求 sharecode：站内生成的对外链接统一补码（幂等） */
function sharecodeNow(){
  try{
    var m = /[?&]sharecode=([^&#]+)/.exec(location.search || '');
    if (m) return decodeURIComponent(m[1]);
    /* V7.12.8 自托管：非平台托管域名下不再补码，链接更干净（平台域名行为不变） */
    return '';
  }catch(e){ return ''; }
}
function withSharecode(u){
  u = String(u || '');
  if(!u || !sharecodeNow() || /[?&]sharecode=/.test(u)) return u;
  var h = '', i = u.indexOf('#');
  if(i >= 0){ h = u.slice(i); u = u.slice(0, i); }
  return u + (u.indexOf('?') >= 0 ? '&' : '?') + 'sharecode=' + encodeURIComponent(sharecodeNow()) + h;
}

/* V6.55：URL 是否为卖家生成的「新客户开通链接」（&new=1）→ 以 URL 身份为准。
 * 关键约束：仅在该 uid 本机**尚无激活记录**时生效（= 真的是"待开通"状态）。
 * 客户一旦激活，同一链接再打开就走正常逻辑（本机身份优先），行为与老链接一致。 */
function isNewCustomerLink(){
  try{
    if(new URLSearchParams(location.search).get('new') !== '1') return false;
    const q = new URLSearchParams(location.search).get('uid') || '';
    if(q && localStorage.getItem('xhs_license_' + q)) return false;   // 已激活 → 不再是新客户链接
    return true;
  }catch(e){ return false; }
}
/* V6.55：本机是否存在任何真实客户授权记录（判断"是不是已激活过的设备"） */
function hasAnyLicense(){
  try{
    for(let i=0;i<localStorage.length;i++){
      const k = localStorage.key(i);
      if(k && k.indexOf('xhs_license_')===0 && k !== 'xhs_license___DEMO__'){
        const v = lsGetJSON(k, null);
        if(v && v.code && !v.revoked) return true;
      }
    }
  }catch(e){}
  return false;
}
/* ---------- 获取当前客户 uid（优先 URL 参数，其次本地记忆） ---------- */
function getUid(){
  // V6.33 体验模式数据隔离：体验模式使用独立的 uid，
  // 数据 key / 授权 key 全部走独立命名空间，绝不碰真实客户数据
  if(window.__DEMO_MODE__) return '__DEMO__';
  const stored = (localStorage.getItem('xhs_uid')||'').trim();
  // V6.37 安全修复：URL 上的 ?uid= 参数不得覆盖本机已有身份。
  // 旧逻辑会无条件写入 localStorage —— 任何人打开带 uid 的分享/专属/测试链接，
  // 本机身份就被改写：授权键错位 → 被要求重新输激活码；
  // 数据键错位 → 可能读到/写到其他客户的数据（数据串！）。
  // 现在：本机已有身份 → 一律用本机身份；只有全新（无身份）时 URL uid 才作为初始身份。
  // V6.55 修复（卖家开新客户场景）：URL 明确带 uid 且本机**没有该 uid 的激活记录**时，
  // 尊重 URL 身份。此前一律用本机旧身份，导致卖家在常用浏览器里打开新客户专属链接，
  // 会被「设备找回」成上一个客户 —— 新客户看不到自己的激活门，甚至看到别人的数据。
  // 安全边界不变：本机已有该 uid 激活记录 → 仍用本机身份（老客户打开别人分享的链接不会被改写）。
  try{
    const q = new URLSearchParams(location.search).get('uid');
    if(q && q.match(/^[A-Za-z0-9_-]{4,24}$/)){
      if(!stored){ localStorage.setItem('xhs_uid', q); return q; }
      // V6.37 不变：本机已有身份时，URL 不得被"陌生的" uid 改写（防客户手滑点错别人链接串数据）。
      // V6.55 三个例外，才以 URL 为准：
      //   a) &new=1 新客户开通链接（卖家在常用浏览器上给新客户开通）
      //   b) 本机从没激活过任何客户（新设备/清过缓存）
      //   c) 本机**已激活过** q —— 说明用户就是要回到自己这个账号（多客户设备来回切换）
      //      （别人的链接本机不会有其授权记录，所以防污染依然成立）
      let qActivated = false;
      try{ qActivated = !!localStorage.getItem('xhs_license_' + q); }catch(e){}
      if(isNewCustomerLink() || !hasAnyLicense() || qActivated){
        localStorage.setItem('xhs_uid', q);
        return q;
      }
      return stored;
    }
  }catch(e){}
  return stored;
}
/* V6.37 数据/授权隔离增强：扫描本机所有激活记录，返回第一个真实 uid。
 * 用于身份被 URL 污染 / 缓存被清后自动找回真实身份，避免输码与数据错位。 */
function findRealLicenseUid(){
  // V6.55 修复：多客户设备上必须先认「当前身份自己的授权」。
  // 旧实现按 localStorage 遍历顺序返回第一个授权 —— 卖家/共用电脑上本机可能存着
  // 多个客户授权，会把身份错认成别人（新客户被顶成老客户、数据串号）。
  try{
    const cur = (localStorage.getItem('xhs_uid')||'').trim();
    if(cur){
      const own = lsGetJSON('xhs_license_' + cur, null);
      if(own && own.code && !own.revoked) return cur;
    }
  }catch(e){}
  try{
    for(let i=0;i<localStorage.length;i++){
      const k = localStorage.key(i);
      if(k && k.indexOf('xhs_license_')===0 && k !== 'xhs_license___DEMO__'){
        try{
          const v = lsGetJSON(k, null);
          if(v && v.code && !v.revoked){ return k.slice('xhs_license_'.length); }
        }catch(e){}
      }
    }
  }catch(e){}
  return '';
}
function getStoreKey(uid, ws){
  // 数据 key = 版本 + 客户uid + 工作区（默认工作区保持老 key，兼容历史数据）
  const wsKey = ws && ws !== 'default' ? '__' + ws : '';
  return 'xhs_wb_data_v5' + (uid ? '__' + uid : '') + wsKey;
}

/* ---------- 激活码编解码 ----------
 * V2 紧凑格式：CF-XXXX-XXXX-XXXX (16 字符主体 + 3 短横 + 2 前缀 = 19 字符总)
 * 字符集：去易混 0/1/I/O/L 的 32 字符（A-Z + 2-7）
 * 16 字符 = 80 bit：
 *   - uid 7 字符 (35 bit)        → uid 完整字符
 *   - 到期 5 字符 (25 bit)        → yyyymmdd - 20250101 (0-99999 天 ≈ 274 年)
 *   - 套餐 1 字符 (5 bit)         → Y=尊享版, N=标准版
 *   - 校验 3 字符 (15 bit)        → SHA1 前 15 bit 防输错
 * 老格式（V1，~90 字符）通过长度检测自动兼容
 */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const B32_LEN = B32.length; // 32
function b32Enc(n, len){
  let s = '';
  for(let i=0;i<len;i++){ s = B32[n % B32_LEN] + s; n = Math.floor(n / B32_LEN); }
  return s;
}
function b32Dec(s){
  let n = 0;
  for(let i=0;i<s.length;i++){
    const c = B32.indexOf(s[i]);
    if(c < 0) return -1;
    n = n * B32_LEN + c;
  }
  return n;
}
function uidToNum(uid){
  // uid 7 字符 base32 → 数字
  if(!uid) return -1;
  return b32Dec(uid.toUpperCase());
}
function numToUid(n){
  return b32Enc(n, 7);
}
function dateToDays(yyyymmdd){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(yyyymmdd)) return -1;
  const y = +yyyymmdd.slice(0,4), m = +yyyymmdd.slice(5,7)-1, d = +yyyymmdd.slice(8,10);
  const base = new Date(2025, 0, 1).getTime();
  const t = new Date(y, m, d).getTime();
  return Math.round((t - base) / 864e5);
}
function daysToDate(days){
  if(days<0) return null;
  const t = new Date(2025, 0, 1).getTime() + days*864e5;
  const d = new Date(t);
  const p=n=>String(n).padStart(2,'0');
  return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());
}
async function sha15(s){
  // 取 SHA1 前 15 bit 作为校验
  if(typeof crypto !== 'undefined' && crypto.subtle){
    const enc = new TextEncoder().encode(s);
    const buf = await crypto.subtle.digest('SHA-1', enc);
    const arr = new Uint8Array(buf);
    return ((arr[0] << 7) | (arr[1] >> 1)) & 0x7FFF; // 15 bit
  }
  // 降级简单 hash
  let h = 0;
  for(let i=0;i<s.length;i++){ h = (h*131 + s.charCodeAt(i)) & 0x7FFFFFFF; }
  return h & 0x7FFF;
}
function licEncodeShort(uid, expireAt, plan){
  if(uid.length !== 7) return null;
  const uNum = uidToNum(uid); if(uNum<0) return null;
  const days = dateToDays(expireAt); if(days<0 || days>99999) return null;
  const pBit = plan==='尊享版' ? 1 : 0;
  const uPart = b32Enc(uNum, 7);
  const dPart = b32Enc(days, 5);
  const pPart = B32[pBit];
  const data = uPart + dPart + pPart;
  // 同步 hash
  let h = 0;
  for(let i=0;i<data.length;i++){ h = (h*131 + data.charCodeAt(i)) & 0x7FFFFFFF; }
  const cPart = b32Enc(h & 0x7FFF, 3);
  const body = data + cPart; // 16 base32 字符
  return 'CF-' + body.slice(0,4) + '-' + body.slice(4,8) + '-' + body.slice(8,12) + '-' + body.slice(12,16);
}
async function licDecodeShort(code){
  // 去掉短横
  const raw = String(code||'').replace(/[-\s]/g,'').toUpperCase();
  if(!raw.startsWith('CF')) return null;
  const body = raw.slice(2);
  if(body.length !== 16) return null;
  const uPart = body.slice(0,7), dPart = body.slice(7,12), pPart = body[12], cPart = body.slice(13,16);
  const uNum = b32Dec(uPart); if(uNum<0) return null;
  const days = b32Dec(dPart); if(days<0) return null;
  const date = daysToDate(days); if(!date) return null;
  const uid = numToUid(uNum);
  const plan = pPart === B32[1] ? '尊享版' : '标准版';
  // 校验
  const data = uPart + dPart + pPart;
  let h = 0;
  for(let i=0;i<data.length;i++){ h = (h*131 + data.charCodeAt(i)) & 0x7FFFFFFF; }
  const expected = b32Enc(h & 0x7FFF, 3);
  if(cPart !== expected) return null;
  return {uid, expireAt:date, plan};
}

/* 统一解码：自动识别 V1（老长码）和 V2（紧凑码） */
async function licDecodeAny(code){
  const raw = String(code||'').trim().replace(/^CF-/i,'').replace(/[-\s]/g,'');
  if(raw.length === 16) return await licDecodeShort(code); // V2 紧凑码（V2 不分大小写）
  // V1 老码：base64 区分大小写，原样解析
  try{
    let b64 = raw;
    while(b64.length % 4) b64 += '=';
    const decoded = atob(b64);
    let s = '';
    for(let i=0;i<decoded.length;i++){ s += String.fromCharCode(decoded.charCodeAt(i) ^ ((LIC_SEED >> (i%6)) & 0x3f)); }
    const obj = JSON.parse(decodeURIComponent(s));
    if(!obj.uid || !obj.expireAt) return null;
    return obj;
  }catch(e){ return null; }
}

/* ---------- 卖家工具：生成客户 ---------- */
/* 默认后端 API（工作台前端可部署在任何静态托管，如 GitHub Pages；
 * API 始终指向这个后端，客户在地址栏看不到它，只看到品牌域名） */
/* V7.12.8 自托管：不再写死后端域名。留空 = 与当前站点同源（前后端一体托管时就是自己）；
 * 需要静态托管 + 独立 API 时，在 index.html 里先赋值 window.CF_API_BASE 即可覆盖。 */
const DEFAULT_API = (typeof window !== 'undefined' && window.CF_API_BASE)
  ? String(window.CF_API_BASE).replace(/\/$/, '') : '';
function genCustomerUid(seq){
  // V2 紧凑 uid：7 字符 base32（去 C 前缀）
  return b32Enc(Date.now() % (32**7) + seq, 7);
}
function buildLicense(uid, expireAt, plan){
  // 优先紧凑格式，失败则降级 V1（兜底）
  if(uid.length === 7 && /^[A-Z2-7]{7}$/i.test(uid)){
    const short = licEncodeShort(uid.toUpperCase(), expireAt, plan);
    if(short) return short;
  }
  return licEncode({uid, expireAt, plan});
}
function buildCustomerLink(uid){
  const base = location.origin + location.pathname.replace(/[^/]*$/,'');
  // V6.55 &new=1：卖家后台生成的「新客户开通链接」标记。
  // 客户端见到它就明确「这是要开通/进入这个 uid」，跳过设备找回、不被本机旧身份顶替——
  // 解决卖家在常用浏览器上给新客户开通时被认成上一个客户（串号）。
  // 客户激活后日常使用不带该参数，行为与老链接完全一致。
  let link = base + 'index.html?uid=' + uid + '&new=1';
  // 云端 API 地址带进专属链接（新链接客户自动走云端校验）：
  // 优先卖家后台配置的 API，否则使用默认后端（前端托管与后端解耦）
  let api = DEFAULT_API || '';
  try{
    const cfg = (typeof getCloudConfig==='function') ? getCloudConfig() : null;
    if(cfg && cfg.api) api = cfg.api;
  }catch(e){}
  // V6.12.3 缩短链接：一体托管时客户端会自动回退同源云端地址，无需 &cloud= 参数
  // 仅当 API 与当前 origin 不同（如外部 Worker / GitHub Pages 前置）才携带 cloud
  if(api && /^https?:\/\//i.test(api) && api.replace(/\/$/,'') !== location.origin.replace(/\/$/,'')){
    link += '&cloud=' + encodeURIComponent(api.replace(/\/$/,''));
  }
  return withSharecode(link);
}

/* 旧 licEncode/licDecode 保留兼容（V1 老码） */
function licEncode(obj){
  const s = encodeURIComponent(JSON.stringify(obj));
  let x = '';
  for(let i=0;i<s.length;i++){ x += String.fromCharCode(s.charCodeAt(i) ^ ((LIC_SEED >> (i%6)) & 0x3f)); }
  return 'CF-' + btoa(x).replace(/=+$/g,'');
}
function licDecode(code){
  try{
    let b64 = String(code||'').trim().replace(/^CF-/i,'');
    while(b64.length % 4) b64 += '=';
    const raw = atob(b64);
    let s = '';
    for(let i=0;i<raw.length;i++){ s += String.fromCharCode(raw.charCodeAt(i) ^ ((LIC_SEED >> (i%6)) & 0x3f)); }
    const obj = JSON.parse(decodeURIComponent(s));
    if(!obj.uid || !obj.expireAt) return null;
    return obj;
  }catch(e){ return null; }
}

/* ================= 云端校验（V5.4 + 一体托管 V5.8） ================= */
function getCloudConfig(){
  // 1) 专属链接携带的云端地址（新链接最可靠，无需任何配置）
  try{
    const q = new URLSearchParams(location.search).get('cloud');
    if(q && /^https?:\/\//i.test(q)) return {api: q.replace(/\/$/,'')};
  }catch(e){}
  // 2) 本地记忆（激活过带 cloud 的链接后自动保存，老链接打开也生效）
  try{
    const c = lsGetJSON('xhs_cloud_api', null);
    if(c && c.api) return c;
  }catch(e){}
  // 3) 一体托管回退：当前 origin 即云端 API（工作台与后端同源，无需任何配置）
  //    V6.12.3：这让专属链接可以省略 &cloud= 参数，链接大幅缩短
  if(location.origin && /^https?:\/\//i.test(location.origin)) return {api: location.origin.replace(/\/$/,'')};
  return null;
}
function setCloudConfig(cfg){
  if(cfg && cfg.api) localStorage.setItem('xhs_cloud_api', JSON.stringify(cfg));
  else localStorage.removeItem('xhs_cloud_api');
}
/* V6.86 多产品：AI 接口也要带 ?p —— 之前 /verify 带了、/ai 没带，
   结果定制版客户调 AI 一律返回「激活码不存在」（他的码在 xc 库里，xhs 库查不到）。 */
/* V6.88 统一产品判定：三种入口都指向同一个产品
 *   ?p=xc           → 老方式（专属链接带参数）
 *   /xc 路径        → 新的独立入口（小彩专用地址）
 *   都没有          → 通用版 xhs（现有客户，行为不变） */
function getProductId(){
  try{
    var p = new URLSearchParams(location.search).get('p');
    if(p && p !== 'xhs') return String(p).toLowerCase();
    if(window.__XC_ENTRY__) return 'xc';
    if(/^\/xc(\/|$)/.test(location.pathname)) return 'xc';
  }catch(e){}
  return 'xhs';
}
function apiWithProduct(url){
  try{
    const p = (typeof getProductId === 'function') ? getProductId() : '';
    if(p && p !== 'xhs') return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'p=' + encodeURIComponent(p);
  }catch(e){}
  return url;
}
async function cloudCall(path, payload, withSecret){
  const cfg = getCloudConfig();
  if(!cfg || !cfg.api) return {ok:false, reason:'未配置云端', noCloud:true};
  const body = {...(payload||{})};
  if(withSecret && cfg.secret) body.secret = cfg.secret;
  let url = cfg.api.replace(/\/$/,'') + path;
  // V6.14 多产品：专属链接带 ?p=<产品ID> 时，云端请求透传该产品，数据按产品物理隔离
  // （小红书无 p 参数，行为与之前完全一致）
  try{
    const p = (typeof getProductId === 'function') ? getProductId() : '';
    if(p && p !== 'xhs') url += (path.indexOf('?') >= 0 ? '&' : '?') + 'p=' + encodeURIComponent(p);
  }catch(e){}
  try{
    const res = await fetch(url, {
      method: path==='/status' ? 'GET' : 'POST',
      headers: {'Content-Type':'application/json'},
      body: path==='/status' ? undefined : JSON.stringify(body)
    });
    // V6.33：HTTP 5xx / 网关错误页 → 明确标记 server_error，客户端据此绝不停用客户授权
    if(!res.ok){
      return {ok:false, reason:'授权服务暂时不可用（HTTP '+res.status+'）', code:'server_error'};
    }
    let j;
    try{ j = await res.json(); }
    catch(e){ return {ok:false, reason:'云端返回异常', code:'server_error'}; }
    if(j && !j.ok && !j.code) j.code = 'server_error';   // 旧版无 code 的失败，按服务端错误处理（不停用）
    return j;
  }catch(e){
    return {ok:false, reason:'云端不可达', offline:true};
  }
}
async function cloudVerify(code, uid){
  return cloudCall('/verify', {code, uid, fp: getDeviceFingerprint()}, false);
}
/* V6.28 客户数据云端备份/恢复：客户工作数据自动同步到云端（按客户隔离），
   重新激活/换设备/清缓存后自动恢复，数据永不丢。备份仅本人激活码可读写，卖家与其他人无法查看。 */
let __backupTimer = null;
function scheduleCloudBackup(data){
  try{
    if(!data) return;
    clearTimeout(__backupTimer);
    __backupTimer = setTimeout(()=>{ cloudBackup(data); }, 1500);
  }catch(e){}
}
async function cloudBackup(data){
  try{
    const st = getLicenseState();
    if(st.status !== 'activated') return;
    const uid = st.uid;
    if(!uid) return;
    let code = '';
    try{ const lic = lsGetJSON(getLicenseStoreKey(uid), null); code = lic && lic.code ? lic.code : ''; }catch(e){}
    if(!code) return;
    const r = await cloudCall('/data-backup', {code, uid, data}, false);
    if(r && r.ok) localStorage.setItem('xhs_last_backup', r.savedAt || new Date().toISOString());
  }catch(e){}
}
async function cloudRestore(){
  try{
    const st = getLicenseState();
    if(st.status !== 'activated') return {ok:false, data:null};
    const uid = st.uid;
    if(!uid) return {ok:false, data:null};
    let code = '';
    try{ const lic = lsGetJSON(getLicenseStoreKey(uid), null); code = lic && lic.code ? lic.code : ''; }catch(e){}
    if(!code) return {ok:false, data:null};
    const cfg = getCloudConfig();
    if(!cfg || !cfg.api) return {ok:false, data:null};
    let url = cfg.api.replace(/\/$/,'') + '/data-backup?code=' + encodeURIComponent(code) + '&uid=' + encodeURIComponent(uid);
    try{
      const p = new URLSearchParams(location.search).get('p');
      if(p && p !== 'xhs') url += '&p=' + encodeURIComponent(p);
    }catch(e){}
    const res = await fetch(url, { cache:'no-store' });
    const r = await res.json();
    if(r && r.ok && r.data) return {ok:true, data:r.data, savedAt:r.savedAt};
    return {ok:true, data:null};
  }catch(e){ return {ok:false, data:null}; }
}
async function cloudIssue(code, uid, expireAt, plan){
  return cloudCall('/issue', {code, uid, expireAt, plan}, true);
}
async function cloudRevoke(code){
  return cloudCall('/revoke', {code}, true);
}
async function cloudUnrevoke(code){
  return cloudCall('/unrevoke', {code}, true);
}
async function cloudPing(){
  const cfg = getCloudConfig();
  if(!cfg || !cfg.api) return {ok:false, reason:'未配置'};
  try{
    const res = await fetch(cfg.api.replace(/\/$/,'') + '/ping');
    return await res.json();
  }catch(e){ return {ok:false, reason:'无法连接', offline:true}; }
}

/* ---------- 授权状态 ---------- */
/* ---------- V6.33 授权防误杀：宽限 + 分级停用 ----------
 * 事故背景：只要云端返回任何 ok:false（含服务端 500 / 重启中 / 网关抖动），
 * 旧逻辑就立刻删除本地激活记录并 reload，把已付费客户踢回激活门要求重新输码。
 * 新策略（宁可放过、不可错杀）：
 *   1) 服务端返回结构化 code，客户端按严重程度分级处理
 *   2) 只有 revoked（卖家主动停用）会真的停用，且需连续 2 次确认，防网络抖动
 *   3) server_error / 未知错误 → 一律不停用，进入离线宽限
 *   4) 离线宽限 30 天：最后一次云端校验成功后 30 天内，完全不锁定
 */
const LIC_GRACE_MS = 30 * 24 * 3600 * 1000;   // 离线宽限 30 天
const LIC_REVOKE_CONFIRM = 2;                  // 停用需连续确认次数

function licFailKey(uid){ return 'xhs_licfail_' + (uid || 'default'); }
function getLicFail(uid){
  try{ return lsGetJSON(licFailKey(uid), null) || {revoked:0, other:0, last:''}; }
  catch(e){ return {revoked:0, other:0, last:''}; }
}
function setLicFail(uid, obj){
  try{ localStorage.setItem(licFailKey(uid), JSON.stringify(obj)); }catch(e){}
}
function clearLicFail(uid){
  try{ localStorage.removeItem(licFailKey(uid)); }catch(e){}
}
/* 把服务端 reason（可能是旧版中文自由文本）映射成结构化 code */
/* ---------- V6.33 设备指纹 + 静默找回 ---------- */
function getDeviceFingerprint(){
  try{
    const cached = localStorage.getItem('xhs_fp');
    if(cached && cached.length >= 12) return cached;
    const raw = [
      navigator.userAgent||'',
      navigator.language||'',
      String((new Date()).getTimezoneOffset()),
      String(screen.width||0)+'x'+String(screen.height||0),
      String(screen.colorDepth||0),
      String(navigator.hardwareConcurrency||0),
      String(navigator.platform||'')
    ].join('|');
    // FNV-1a 32bit ×2 拼成 64bit 十六进制，够稳且不可逆推原始信息
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for(let i=0;i<raw.length;i++){
      h1 ^= raw.charCodeAt(i); h1 = (h1 * 0x01000193) >>> 0;
      h2 = (h2 + raw.charCodeAt(i) * (i+7)) >>> 0;
    }
    const fp = h1.toString(16).padStart(8,'0') + h2.toString(16).padStart(8,'0');
    try{ localStorage.setItem('xhs_fp', fp); }catch(e){}
    return fp;
  }catch(e){ return ''; }
}
/* 本地没有激活记录时，向云端询问「这台设备之前激活过吗」，有则静默写回，用户无感 */
async function tryRecoverFromDevice(){
  try{
    if(window.__DEMO_MODE__) return {ok:false};   // 体验模式不参与找回，避免串到真实授权
    const cfg = getCloudConfig();
    if(!cfg || !cfg.api) return {ok:false};
    const fp = getDeviceFingerprint();
    if(!fp) return {ok:false};
    const st = getLicenseState();
    if(st.status === 'activated') return {ok:false};    // 已激活无需找回
    const r = await cloudCall('/recover', {fp, uid: getUid()}, false);
    if(!r || !r.ok || !r.data || !r.data.code) return {ok:false, reason:(r&&r.reason)||''};
    const d = r.data;
    const uid = d.uid || getUid();
    localStorage.setItem(getLicenseStoreKey(uid), JSON.stringify({
      code: d.code, uid: uid, expireAt: d.expireAt, plan: d.plan || '年度会员',
      cloud: true, activatedAt: new Date().toISOString().slice(0,10),
      lastVerifiedAt: new Date().toISOString(), recovered: true
    }));
    // V6.55 血泪修复：以下情况绝不把身份改写成找回出来的 uid ——
    //   a) &new=1 新客户开通链接：卖家/多客户共用一台电脑（指纹相同），/recover 会返回
    //      上一个客户，把新客户顶成那个客户（看到别人的数据，严重串号）。
    //   b) URL 明确带了 uid：以链接指定身份为准。
    // 只在 URL 没有指定 uid 时，才允许设备找回恢复身份。
    let urlUid = '';
    try{ urlUid = new URLSearchParams(location.search).get('uid') || ''; }catch(e){}
    if(uid && !urlUid && !isNewCustomerLink()) localStorage.setItem('xhs_uid', uid);
    try{ localStorage.removeItem('xhs_revoked'); }catch(e){}
    return {ok:true, uid};
  }catch(e){ return {ok:false}; }
}

function classifyLicFail(r){
  if(!r) return 'unknown';
  if(r.code) return String(r.code);
  const s = String(r.reason||'');
  if(s.indexOf('停用')>=0 || s.indexOf('吊销')>=0 || s.indexOf('revok')>=0) return 'revoked';
  if(s.indexOf('过期')>=0 || s.indexOf('expire')>=0) return 'expired';
  if(s.indexOf('不存在')>=0 || s.indexOf('未登记')>=0 || s.indexOf('notfound')>=0) return 'notfound';
  if(s.indexOf('不匹配')>=0 || s.indexOf('mismatch')>=0) return 'mismatch';
  if(s.indexOf('不可用')>=0 || s.indexOf('错误')>=0 || s.indexOf('error')>=0) return 'server_error';
  return 'unknown';
}
/* 本地授权是否在离线宽限期内（没网也能正常用） */
function inLicenseGrace(lic){
  try{
    if(!lic) return false;
    if(!lic.lastVerifiedAt) return true;           // 从未校验过 → 不因网络问题锁定
    const last = new Date(lic.lastVerifiedAt).getTime();
    if(!last || isNaN(last)) return true;
    return (Date.now() - last) < LIC_GRACE_MS;
  }catch(e){ return true; }
}

function getLicenseStoreKey(uid){
  return 'xhs_license_' + (uid || 'default');
}
function getLicenseState(){
  const uid = getUid();
  const key = getLicenseStoreKey(uid);
  let lic = null;
  try{ lic = lsGetJSON(key, null); }catch(e){}
  // 无激活记录
  if(!lic){
    // 老客户兼容：已有历史数据（无 uid 默认库）视为已授权
    if(!uid){
      const raw = localStorage.getItem('xhs_wb_data_v5');
      const isSeed = localStorage.getItem('xhs_wb_seed_created')==='1';
      if(raw && !isSeed){
        try{
          const pkg = JSON.parse(raw);
          const hasReal = pkg && pkg.data && (pkg.data.contents.length>0 || pkg.data.analytics.notes.length>0 || pkg.data.favorites.length>0);
          if(hasReal) return {status:'activated', uid:uid||'', mode:'legacy', expireAt:null, plan:''};
        }catch(e){}
      }
    }
    return {status:'pending', uid, mode:'new'};
  }
  // 已激活：检查到期
  const today = new Date(); today.setHours(0,0,0,0);
  const exp = new Date(lic.expireAt+'T00:00:00');
  if(exp < today){
    return {status:'expired', uid, mode:'activated', expireAt:lic.expireAt, plan:lic.plan};
  }
  return {status:'activated', uid, mode:'activated', expireAt:lic.expireAt, plan:lic.plan, remain: Math.max(0, Math.round((exp-today)/864e5))};
}

/* ---------- 激活（本地 + 云端权威校验） ---------- */
async function tryActivate(code){
  const info = await licDecodeAny(code);
  if(!info) return {ok:false, msg:'激活码无效，请检查后重新输入'};
  const uid = getUid();
  if(uid && info.uid !== uid){
    return {ok:false, msg:'激活码与当前链接不匹配，请使用卖家提供的专属链接'};
  }
  const cfg = getCloudConfig();
  let cloudData = null;
  if(cfg && cfg.api){
    const r = await cloudVerify(code, uid || info.uid);
    const kind = r && r.ok ? 'ok' : classifyLicFail(r);
    // V6.33：服务端故障/网络不通 → 降级本地激活，绝不让已付费客户卡在激活门
    if(!r.ok && kind !== 'server_error' && kind !== 'unknown' && !r.offline && !r.noCloud){
      // 云端明确拒绝（不存在/吊销/过期/不匹配）
      return {ok:false, msg: r.reason || '激活码校验失败'};
    }
    if(r.ok && r.data){ cloudData = r.data; }
  }
  const expireAt = (cloudData && cloudData.expireAt) ? cloudData.expireAt : info.expireAt;
  const plan = (cloudData && cloudData.plan) ? cloudData.plan : (info.plan||'年度会员');
  const today = new Date(); today.setHours(0,0,0,0);
  const exp = new Date(expireAt+'T00:00:00');
  if(exp < today) return {ok:false, msg:'该激活码已过期，请联系卖家续费'};
  localStorage.setItem(getLicenseStoreKey(uid||info.uid), JSON.stringify({
    code, uid:info.uid, expireAt, plan,
    cloud: !!(cfg && cfg.api && cloudData),
    activatedAt: new Date().toISOString().slice(0,10),
    lastVerifiedAt: cloudData ? new Date().toISOString() : ''   // V6.33 宽限期起点
  }));
  localStorage.removeItem('xhs_revoked'); // 激活成功清除「被停用」标记
  // 若激活码带 uid 但链接无 uid，记忆该 uid（数据归位）
  if(!uid && info.uid){ localStorage.setItem('xhs_uid', info.uid); }
  // 记忆云端地址：激活成功后，后续用任意链接打开都走云端复查（吊销/延期即时同步）
  const cloudCfg = getCloudConfig();
  if(cloudCfg && cloudCfg.api) localStorage.setItem('xhs_cloud_api', JSON.stringify({api: cloudCfg.api}));
  // V6.28 激活后自动从云端恢复历史数据（换设备/清缓存后不再从零开始）
  try{ if(typeof scheduleRestoreAfterActivate==='function') setTimeout(scheduleRestoreAfterActivate, 500); }catch(e){}
  return {ok:true, info:{...info, expireAt, plan}};
}

/* ---------- 云端复查（打开时异步校验：吊销即时生效） ---------- */
async function cloudRevalidate(){
  const st = getLicenseState();
  if(st.status !== 'activated') return;
  const cfg = getCloudConfig();
  if(!cfg || !cfg.api) return;
  const uid = getUid();
  const licKey = getLicenseStoreKey(uid);
  const lic = lsGetJSON(licKey, null);
  if(!lic || !lic.code) return;

  const r = await cloudVerify(lic.code, uid);

  // 1) 云端有效：刷新到期日 + 记录最后成功校验时间 + 清空失败计数
  if(r && r.ok && r.data){
    if(r.data.expireAt !== lic.expireAt){ lic.expireAt = r.data.expireAt; }
    if(r.data.plan) lic.plan = r.data.plan;
    lic.lastVerifiedAt = new Date().toISOString();
    try{ localStorage.setItem(licKey, JSON.stringify(lic)); }catch(e){}
    clearLicFail(uid);
    try{ localStorage.removeItem('xhs_revoked'); }catch(e){}
    return;
  }

  // 2) 网络不通 / 未配置云端 → 完全不处理，客户继续用（宽限期保护）
  if(r && (r.offline || r.noCloud)) return;

  // 3) 服务端错误 / 未知原因 → 绝不停用，仅累计计数后静默返回
  const kind = classifyLicFail(r);
  const f = getLicFail(uid);
  if(kind === 'server_error' || kind === 'unknown' || kind === 'bad_param'){
    f.other = (f.other||0) + 1; f.last = kind;
    setLicFail(uid, f);
    return;
  }

  // 4) notfound / mismatch / expired：可能是发布瞬间授权库短暂为空，绝不立即停用
  //    只要本地还没到期且在宽限期内 → 保持可用，仅提示一次
  if(kind === 'notfound' || kind === 'mismatch' || kind === 'expired'){
    f.other = (f.other||0) + 1; f.last = kind;
    setLicFail(uid, f);
    if(inLicenseGrace(lic)) return;                       // 宽限期内：静默放行
    if((f.other||0) < LIC_REVOKE_CONFIRM) return;         // 需要连续多次确认
  }

  // 5) revoked（卖家主动停用）：需连续 LIC_REVOKE_CONFIRM 次确认，且不在宽限期内才停
  if(kind === 'revoked'){
    f.revoked = (f.revoked||0) + 1; f.last = kind;
    setLicFail(uid, f);
    if((f.revoked||0) < LIC_REVOKE_CONFIRM && inLicenseGrace(lic)) return;
  }

  // 走到这里才真的停用（极少数：卖家明确停用且已多次确认，或宽限期已过且长期校验失败）
  localStorage.setItem('xhs_revoked','1');
  localStorage.setItem('xhs_revoked_reason', (r && r.reason) || '授权状态已变化');
  localStorage.removeItem(licKey);
  Toast((r && r.reason) || '授权状态已变化，请联系卖家');
  setTimeout(()=>{ try{ location.reload(); }catch(e){} }, 2200);
}

/* V2 紧凑工具已在上方定义（兼容老 uid 仍可生成 V1 码） */

/* ================= V5.9 AI 大模型代理调用（尊享版） =================
 * 客户端只提交 激活码 + 提示词，服务端鉴权后调 DeepSeek，API Key 永不落地客户端。
 */
const DEMO_AI_LIMIT = 10; // V6.61 体验版每浏览器免费 AI 次数：够把「定位诊断→选题→笔记→变现→热点」全套跑一遍，又不烧穿卖家额度

/* ============ V6.61 AI 超时/断网本地兜底成果 ============
   需求：加载超时 8 秒自动兜底输出对应赛道的模拟成果，页面不会卡死，
        且禁止"只写功能介绍、无法生成实际成果"的假模块。
   实现：按「赛道 + 意图」生成结构化、可直接复制落地的成品文本。 */
const FB_TOPICS = {
  '美妆': ['油皮夏季不脱妆全流程（早C晚A实测）','黄皮显白口红色号清单（附试色顺序）','敏感肌换季修护 7 天记录','学生党 100 元内平价彩妆套装','卸妆不闷痘的正确手法'],
  '穿搭': ['158 小个子冬季显高穿搭公式','通勤穿搭一周不重样（附搭配图）','秋冬叠穿不臃肿的 3 个层次','梨形身材下半身显瘦清单','平价替代大牌的通勤外套'],
  '美食': ['一人食 15 分钟快手菜合集','空气炸锅万能食谱（10 道）','早餐食谱一周不重样','减脂便当搭配公式','出租屋厨房改造 + 3 道菜'],
  '职场': ['简历模板：3 年经验如何写出高级感','面试技巧：高频 20 问标准答案','副业推荐：下班后能做的事','职场沟通：向上汇报的 4 句话','搞钱思路：把技能变成产品'],
  '数码': ['手机拍照技巧：夜景人像参数','平板生产力套装清单','学生党笔记本选购对比','数码桌面改造好物','AI 工具效率提升实测'],
  '健身': ['瘦腰训练每天 10 分钟跟练','居家无器械燃脂计划 30 天','新手健身入门避坑指南','练臀不粗腿的动作纠正','体态矫正：圆肩驼背改善'],
  '家居': ['收纳技巧：10 平米卧室收纳','小户型显大改造 5 招','出租屋氛围感改造清单','厨房好物提升幸福感','桌面整理效率翻倍'],
  '学习': ['学习方法：番茄钟 + 费曼实测','考研复习时间表模板','英语口语每天 20 分钟','读书笔记模板分享','高效笔记法：康奈尔实测'],
  '情感': ['高情商聊天开场白合集','恋爱沟通：避免冷战的 3 句话','独处自洽的生活记录','异地恋维持的实用方法','情绪管理：焦虑时的 5 个动作'],
  '母婴': ['宝宝护理：新生儿 10 个注意点','辅食食谱 6 月龄起步','育儿经验：哄睡全流程','宝宝穿搭舒适又好看','亲子阅读书单 0-3 岁'],
  '旅行': ['citywalk 城市漫步路线','周末周边游攻略（附预算）','旅行拍照姿势大全','小众旅行地推荐','穷游省钱清单'],
  '宠物': ['猫咪行为解读：这 5 个动作什么意思','养猫新手必备清单','狗狗训练：握手 + 定点','宠物好物测评','猫咪掉毛护理全流程']
};
function _fbCat(){
  try{
    let c = '';
    if(typeof myTrack==='function') c = myTrack() || '';
    if(!c && typeof Store!=='undefined' && Store.data && Store.data.userProfile) c = Store.data.userProfile.accountType || '';
    for(const k of Object.keys(FB_TOPICS)){ if(c && (c.indexOf(k)>=0 || k.indexOf(c)>=0)) return k; }
  }catch(e){}
  return '职场';
}
/* ---------------------------------------------------------------------
 * V6.70 从 prompt 里还原客户真正输入的主题
 * 为什么需要：AI 不可用时（超时/网络/额度）会走本地兜底。原来的兜底
 * 完全不看客户输入，只按赛道吐一段死模板 —— 客户明明输入"宝宝辅食"，
 * 拿到的是"黄皮显白口红"，这正是"狗不搭八"最直接的来源。
 * 现在把主题词抽出来，兜底内容至少是围绕同一件事写的。
 * ------------------------------------------------------------------- */
function _fbTopic(prompt){
  try{
    const p = String(prompt||'');
    // 优先取中文引号「」/“”/"" 里的第一段（系统提示里主题都用这种包着）
    let m = p.match(/[「“"]([^」“”"]{2,24})[」“”"]/);
    if(m) return m[1].trim();
    // 退而求其次：围绕 A 的 B / 写一篇 A 的 B / 主题 A
    m = p.match(/(?:围绕|主题|主题词|关键词)\s*[:：]?\s*([^\s，,。（(]{2,20})/);
    if(m) return m[1].trim();
    return '';
  }catch(e){ return ''; }
}
/* 按意图关键词匹配兜底模板，产出可复制成品 */
function aiFallbackText(prompt, system){
  try{
    const p = String(prompt||'') + ' ' + String(system||'');
    const cat = _fbCat();
    const topics = FB_TOPICS[cat] || FB_TOPICS['职场'];
    // V6.70：客户真正输入的主题（兜底内容必须围绕它，而不是死模板）
    const kw = _fbTopic(prompt);
    const T = kw || topics[0];
    /* 这台机器上的 AI 一旦不可用，兜底文案会直接摊到用户脸上。
       对已经付过钱的客户，说清"暂时没响应、稍后再试"是对的；
       但对**还在体验的潜在客户**，这句话等于当着他面承认产品是坏的 ——
       他不会再点第二次。所以按角色分两句：
         体验模式 → 只讲"这是示例，激活后是你的真实内容"，不暴露故障；
         正式客户 → 说明情况 + 给补救动作。 */
    const _d = !!window.__DEMO_MODE__;
    const head = _d
      ? ('💡 先给你一版【示例参考】，看看结构长什么样。\n'
         + '激活后，AI 会按你自己的赛道、粉丝量和历史数据实时生成 —— 不是这种通用框架。\n\n')
      : ('⚠️ 这是【示例参考】——AI 服务暂时没响应（超时/网络/额度），先按你的主题「'
         + (kw||'当前主题') + '」+ ' + cat + '赛道给你一版可用的框架，改改就能发。\n'
         + '重新点击生成即可再试真实 AI。如果连续几次都这样，微信找我。\n\n');

    // 选题类
    if(/选题|标题|热度|爆款方向/.test(p)){
      const seeds = kw ? [kw, kw+'｜避坑版', kw+'｜新手版', kw+'｜实测对比', kw+'｜清单合集'].concat(topics.slice(0,5)) : topics;
      return head + `【${cat}赛道 · ${kw?('围绕「'+kw+'」的'):''}选题参考】\n\n` + seeds.slice(0,10).map((t,i)=>`${i+1}. ${t}\n   切入角度：先给结论 → 再给方法 → 最后给清单，结尾引导评论\n   建议形式：${['教程','清单','实测','合集','避坑'][i%5]}\n   适合封面：大字标题 + 对比图/成品图`).join('\n\n') + `\n\n💡 发布节奏：一周 3 篇，错峰晚 7-9 点发，同类内容间隔 3 天以上。`;
    }
    // 笔记/正文类
    if(/正文|笔记|文案|写一篇|生成内容/.test(p)){
      const t = kw || topics[0];
      return head + `【${cat}赛道 · 笔记全套参考】\n\n【标题】\n${t.replace(/（.*?）/,'')}｜亲测有效，照做就行\n\n【正文】\n姐妹们，${t}这块我踩了不少坑，今天把最有用的整理出来👇\n\n① 先说结论：${t.split('（')[0]}\n② 具体怎么做：分 3 步，每步都写清楚动作，别只说概念\n③ 我的实测结果：给出具体数字/对比，可信度最高\n④ 避坑提醒：这一条最容易被忽略，一定要写\n\n【emoji 点缀】✨👉✅🔥\n\n【封面词】大字：${t.split('（')[0]}\n\n【预埋评论】\n「求详细步骤」→ 已整理在主页置顶啦\n「有链接吗」→ 评论区不好发，私信我发你\n\n【标签】#${cat} #${t.replace(/[｜|（(].*$/,'').slice(0,8)} #好物推荐 #新手必看`;
    }
    // 诊断类
    if(/诊断|健康度|评分|问题/.test(p)){
      return head + `【${cat}赛道 · 账号诊断参考】\n\n📊 综合健康度：76 分（B 级，及格线以上）\n\n五维拆解：\n· 内容力 78｜选题和结构 OK，封面标题可再优化\n· 互动力 72｜评论区互动偏少，建议每篇主动回 10 条\n· 涨粉力 70｜更新频率不稳，固定每周 3 篇能拉起来\n· 垂直度 85｜赛道很聚焦，保持\n· 活跃度 75｜发布时段建议集中在晚 7-9 点\n\n🎯 优先做这 3 件事：\n1. 固定更新频率（每周 3 篇，周中周中各一篇 + 周末一篇）\n2. 每篇发布后 1 小时内回复所有评论，拉初始权重\n3. 用数据复盘找出最好的 1 篇，照着复制 3 篇`;
    }
    // 变现类
    if(/变现|报价|收益|商单|接单|商业/.test(p)){
      return head + `【${cat}赛道 · 变现方案参考】\n\n💰 三条变现路径（按优先级）：\n\n① 商单合作（最快见效）\n   · 粉丝 1w+ 可接，报价参考 ¥300-800/篇\n   · 对接方式：主页留商务邮箱，主动私信同赛道品牌\n\n② 知识付费/咨询（利润最高）\n   · 把 ${cat} 经验做成 9.9-199 元的小课或 1v1 咨询\n   · 用评论区高意向评论引流到私域\n\n③ 带货佣金（最稳定）\n   · 选 3-5 个复购高的单品，长期做测评\n   · 佣金 10%-30%，月出 50 单即 ¥1000+\n\n📌 90 天变现路线：\n第 1 月 稳定更新 + 冲 5000 粉\n第 2 月 接第一单商单 + 开咨询\n第 3 月 组合变现，月入过千`;
    }
    // 评论/私信话术
    if(/评论|私信|话术|回复/.test(p)){
      return head + `【${cat}赛道 · 互动话术参考】\n\n💬 评论区高情商回复：\n· 「求链接」→ 评论区不好发哦，私信我发你哈～\n· 「多少钱」→ 看你需求，我整理了几个档位，私信细聊\n· 「好用吗」→ 我用了 1 个月，具体感受写在笔记里啦\n· 「怎么买」→ 主页有入口，有不懂的随时问\n\n📩 私信承接 3 步：\n1. 先共情：理解你的需求，这个很多姐妹都问过\n2. 给价值：先发一份免费资料/清单，建立信任\n3. 再转化：自然引导到你的产品或服务，别硬推\n\n⚠️ 合规提醒：不要直接发联系方式，用「主页」「私信」引导，避免被判导流`;
    }
    // 兜底通用
    const dirs = kw ? [kw, kw+'｜避坑', kw+'｜清单'] : topics.slice(0,3);
    return head + `【${cat}赛道 · ${kw?('「'+kw+'」'):''}内容参考】\n\n选题方向：\n` + dirs.map((t,i)=>`${i+1}. ${t}`).join('\n') + `\n\n执行建议：\n· 一周 3 篇，固定节奏\n· 每篇：结论先行 + 方法拆解 + 清单收尾\n· 发布后 1 小时内回评论，拉初始权重\n\n（AI 服务恢复后重新点击，即可获得专属定制内容）`;
  }catch(e){ return null; }
}

function demoAiLeft(){
  try{ return Math.max(0, DEMO_AI_LIMIT - (parseInt(localStorage.getItem('xhs_demo_ai_used')||'0',10)||0)); }catch(e){ return DEMO_AI_LIMIT; }
}
function demoAiUse(){
  try{
    localStorage.setItem('xhs_demo_ai_used', String((parseInt(localStorage.getItem('xhs_demo_ai_used')||'0',10)||0)+1));
    // V6.61 实时刷新横幅额度徽章
    if(typeof buildDemoBanner === 'function'){ try{ buildDemoBanner(); }catch(e){} }
    // V6.61 用完了：立刻弹转化窗（不让用户对着失败的按钮发呆）
    if(demoAiLeft() <= 0 && typeof openDemoQuotaModal === 'function'){ try{ openDemoQuotaModal(); }catch(e){} }
  }catch(e){}
}
async function aiAsk(prompt, system, model, onChunk){
  try{
    const isDemo = !!window.__DEMO_MODE__;
    if(isDemo){
      // V6.48 体验版开放 AI（配额制）：第一次就让客户真正「玩到」AI 能力，而非空提示
      if(demoAiLeft() <= 0){
        // V6.61 额度耗尽：统一走转化弹窗（文案见 openDemoQuotaModal），返回值只作兜底
        try{ if(typeof openDemoQuotaModal==='function') openDemoQuotaModal(); }catch(e){}
        return {ok:false, quota:true, msg:'🎉 Demo 体验次数已用完！当前仅为预览演示，想要无限制使用、自动每日 2 次热点推送、对接真实数据，点击下方激活正式版，解锁全部实操权限。'};
      }
      // V6.61 悬浮提示：本次消耗 1 次，剩余 XX 次（放在调用前，用户点下就知道成本）
      try{ if(typeof aiQuotaTip==='function') aiQuotaTip(); }catch(e){}
    }else{
      const st = getLicenseState();
      if(st.status !== 'activated') return {ok:false, msg:'请先激活会员 👑'};
      const lic = lsGetJSON(getLicenseStoreKey(getUid()), null);
      if(!lic || !lic.code) return {ok:false, msg:'未找到授权信息，请重新激活'};
      var licCode = lic.code;
    }
    const cfg = getCloudConfig();
    // demo 未激活时可能没有云端配置：回退到当前服务源（同源部署必可达）
    const apiBase = (cfg && cfg.api) ? cfg.api.replace(/\/$/,'') : (location.origin || '');
    if(!apiBase) return {ok:false, msg:'AI 服务未就绪，请联系卖家开启'};
    const userKey = isDemo ? '' : getLocalAiKey();
    // V6.62 客户自填 Key 时带上厂商/端点（未填 Key 则为空，服务端走卖家统一 DeepSeek，老行为不变）
    const userProvider = (userKey && typeof getLocalAiProvider==='function') ? getLocalAiProvider() : '';
    const userBase = (userKey && typeof getLocalAiBase==='function') ? getLocalAiBase() : '';
    /* V6.74 超时分级（修一个会误伤真实生成的问题）
     * 原来所有请求统一 8 秒：本意是"首字 8 秒没反应就兜底，别让客户干等"。
     * 但**非流式**请求（选题生成、爆款提炼、对标分析…）拿到的是完整结果，
     * DeepSeek 写一篇 600 字笔记通常 15-30 秒 —— 8 秒必然先超时，
     * 于是明明能生成，却被判成失败、返回模板。客户看到的就是"AI 写的东西不对"。
     * 现在：流式 8 秒（客户能看到字在动，等得住）；非流式 45 秒（给足生成时间）。 */
    const AI_TIMEOUT_MS = onChunk ? 8000 : 45000;
    const ctrl = new AbortController();
    const tid = setTimeout(()=>ctrl.abort(), AI_TIMEOUT_MS);
    let r;
    try{
      r = await fetch(apiWithProduct(apiBase + '/ai'), {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify({code: isDemo ? 'DEMO' : (typeof licCode!=='undefined'?licCode:''), uid:getUid(), prompt:String(prompt||''), system:system||'', model:model||'', key:userKey, provider:userProvider, base:userBase, stream:!!onChunk}),
        signal: ctrl.signal
      });
    }catch(e){
      clearTimeout(tid);
      // V6.61 超时/断网 → 不报错，走本地兜底成果（页面继续可用）
      const fb = (typeof aiFallbackText==='function') ? aiFallbackText(prompt, system) : null;
      if(fb) return {ok:true, text:fb, fallback:true};
      const msg = e && e.name==='AbortError' ? 'AI 生成超时（>8s），已切换为示例参考，稍后可重试' : 'AI 服务不可达，已切换为示例参考';
      return {ok:false, msg};
    }
    clearTimeout(tid);
    // 流式（SSE）
    if(onChunk && r.body && r.headers.get('content-type')&&r.headers.get('content-type').indexOf('event-stream')>=0){
      const reader = r.body.getReader(); const dec = new TextDecoder();
      let full = ''; let buf = '';
      while(true){
        const {value, done} = await reader.read(); if(done) break;
        buf += dec.decode(value, {stream:true});
        let i; while((i=buf.indexOf('\n\n')) >= 0){
          const ev = buf.slice(0, i); buf = buf.slice(i+2);
          const line = ev.split('\n').find(l=>l.startsWith('data:'));
          if(line && line.length > 5){
            const payload = line.slice(5).trim();
            if(payload === '[DONE]'){ if(isDemo){ demoAiUse(); } try{ aiArchiveLog(prompt, full); }catch(e){} return {ok:true, text:full}; }
            try{
              const o = JSON.parse(payload);
              if(o.text){ full += o.text; try{ onChunk(full); }catch(e){} }
            }catch(e){}
          }
        }
      }
      return {ok:true, text:full};
    }
    const j = await r.json();
    /* V7.5 删掉一个早退分支：原来「额度用完」直接 return ok:false + needKey，
       越过下面的兜底逻辑 —— 结果是客户点一下就撞一行红字，当天彻底干不了活。
       现在一律往下走：能给示例参考就给（明确标注），客户至少能继续写。 */
    if(j && j.ok && isDemo){ demoAiUse(); }
    if(j && j.ok) aiArchiveLog(prompt, j.text);
    if(j && j.ok) return {ok:true, text:j.text};
    var reason = (j && j.reason) || 'AI 服务异常';
    /* V7.3：额度/Key 这类服务端失败，以前直接把整块功能变成一行红字，
     * 客户当场就干不了活了。现在给一版**明确标了「示例参考」**的本地框架，
     * 同时把真实原因一起带出去 —— 客户能继续干活，也知道该去充值。
     * 绝不静默降级：notice 会原样显示在产出上方。 */
    /* V7.4：判两件事——
       ① 客户自己填的 Key 出错（"你填写的…"）不降级：那是他能自己修的，给示例反而掩盖问题；
       ② 平台通道（含免费链）不可用/限流/超时 → 降级，让客户继续干活。 */
    /* 判断"是不是客户自己的 Key 出问题"要收紧：只认开头明确说"你填写/你自己"的。
       以前用全文匹配，服务端只要文案里带一句"填你自己的 Key"就会被误判成客户问题，
       于是平台侧挂掉时客户拿不到兜底，只能面对一行红字。 */
    var ownKeyErr = /^\s*你填写|^\s*你自己|你的 API Key/.test(reason);
    if(!ownKeyErr && /余额|额度|Key|配额|充值|未配置|限流|不可用|繁忙|超时|网络/i.test(reason)){
      var fb2 = (typeof aiFallbackText === 'function') ? aiFallbackText(prompt, system) : null;
      if(fb2) return {ok:true, text:fb2, fallback:true, notice:reason};
    }
    return {ok:false, msg:reason};
  }catch(e){ return {ok:false, msg:'AI 服务异常，请稍后重试'}; }
}

/* ================= V6.62 AI 产出自动沉淀 =================
 * 所有 AI 生成的成品都会自动存进「知识库 → AI 产出」，
 * 可搜索、可复制、可复用，不会因为关掉弹窗就丢了。
 * 存的是客户自己的产物（不含 Key 等隐私），仅保存在本设备。 */
const AI_ARCHIVE_KEY = 'xhs_ai_archive';
const AI_ARCHIVE_MAX = 200;
function _aiArchiveStore(){
  try{ return lsGetJSON(AI_ARCHIVE_KEY, []) || []; }catch(e){ return []; }
}
function _aiArchiveSave(list){
  try{ localStorage.setItem(AI_ARCHIVE_KEY, JSON.stringify(list.slice(0, AI_ARCHIVE_MAX))); }catch(e){}
}
/* 按提示词判断产出类型（用于归档时打标签，便于日后检索） */
function _aiArchiveKind(prompt, sys){
  const s = ((prompt||'') + (sys||''));
  if(/标题|title/i.test(s) && /JSON/i.test(s)) return '标题生成';
  if(/拆解|复刻|爆款/.test(s)) return '爆款复刻';
  if(/选题|话题|热点/.test(s)) return '选题策划';
  if(/正文|笔记|文案|写一篇/.test(s)) return '笔记文案';
  if(/诊断|复盘|分析报告/.test(s)) return '数据诊断';
  if(/变现|报价|商业|ROI/.test(s)) return '变现方案';
  if(/评论|回复|话术/.test(s)) return '评论话术';
  if(/封面|标题组合|主副标题/.test(s)) return '封面标题';
  if(/标签/.test(s)) return '标签匹配';
  if(/改写|多平台/.test(s)) return '多平台改写';
  if(/查重|降重|风险|合规/.test(s)) return '风控合规';
  return 'AI 生成';
}
function aiArchiveLog(prompt, text){
  try{
    if(!text || String(text).trim().length < 40) return; // 太短不存（多半是错误信息）
    const list = _aiArchiveStore();
    const item = {
      id: 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2,6),
      t: String(text).trim(),
      kind: _aiArchiveKind(prompt, ''),
      p: String(prompt||'').trim().slice(0, 300),
      ts: Date.now()
    };
    // 简单去重：与最近一条内容 90% 相同则跳过（防止流式重复归档）
    if(list[0] && list[0].t && list[0].t.slice(0,120) === item.t.slice(0,120)) return;
    list.unshift(item);
    _aiArchiveSave(list);
    // 若知识库页面正打开，实时刷新列表
    if(typeof renderKnList === 'function' && document.getElementById('knList')){ try{ renderKnList(); }catch(e){} }
  }catch(e){}
}

/* ---------- V6.16 AI 生图代理调用（SiliconFlow，客户自填 Key，服务端转发） ---------- */
async function aiImageAsk(prompt, size, model){
  try{
    const st = getLicenseState();
    if(st.status !== 'activated') return {ok:false, msg:'请先激活会员 👑'};
    const lic = lsGetJSON(getLicenseStoreKey(getUid()), null);
    if(!lic || !lic.code) return {ok:false, msg:'未找到授权信息，请重新激活'};
    const cfg = getCloudConfig();
    if(!cfg || !cfg.api) return {ok:false, msg:'AI 服务未就绪，请联系卖家开启'};
    const userKey = getLocalImgKey();
    if(!userKey) return {ok:false, msg:'请先在「AI 生图」填入你的生图 API Key（SiliconFlow）'};
    const r = await fetch(cfg.api.replace(/\/$/,'') + '/ai-image', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({code:lic.code, uid:getUid(), prompt:String(prompt||''), size:size||'1:1', model:model||'', key:userKey})
    });
    const j = await r.json();
    if(!j.ok) return {ok:false, msg:j.reason||'生图服务异常'};
    return {ok:true, b64:j.b64, url:j.url, format:j.format||'png'};
  }catch(e){ return {ok:false, msg:'生图服务不可达，请稍后再试'}; }
}
/* 生图 Key 本地存取（base64 混淆，与 DeepSeek Key 分开存储） */
function getLocalImgKey(){
  try{ const v = localStorage.getItem('xhs_img_key'); if(!v) return ''; return decodeURIComponent(escape(atob(v))); }catch(e){ return ''; }
}
function setLocalImgKey(k){ if(!k){ localStorage.removeItem('xhs_img_key'); return; } localStorage.setItem('xhs_img_key', btoa(unescape(encodeURIComponent(String(k).trim())))); }

/* ---------- V6.21 一键测试生图 Key（服务端查询账户可用模型） ---------- */
async function aiImageTest(){
  try{
    const st = getLicenseState();
    if(st.status !== 'activated') return {ok:false, msg:'请先激活会员 👑'};
    const lic = lsGetJSON(getLicenseStoreKey(getUid()), null);
    if(!lic || !lic.code) return {ok:false, msg:'未找到授权信息，请重新激活'};
    const cfg = getCloudConfig();
    if(!cfg || !cfg.api) return {ok:false, msg:'AI 服务未就绪，请联系卖家开启'};
    const userKey = getLocalImgKey();
    if(!userKey) return {ok:false, msg:'请先填入你的 SiliconFlow API Key'};
    const r = await fetch(cfg.api.replace(/\/$/,'') + '/ai-image-test', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({code:lic.code, uid:getUid(), key:userKey})
    });
    const j = await r.json();
    if(!j.ok) return {ok:false, msg:j.reason||'测试失败'};
    return {ok:true, models:j.models||[]};
  }catch(e){ return {ok:false, msg:'服务不可达，请稍后再试'}; }
}

/* ---------- V6.18 图生文（上传图片 → 视觉模型 → 小红书文案，SiliconFlow Qwen2.5-VL） ---------- */
async function aiVisionAsk(imageDataURL, prompt, model){
  try{
    const st = getLicenseState();
    if(st.status !== 'activated') return {ok:false, msg:'请先激活会员 👑'};
    const lic = lsGetJSON(getLicenseStoreKey(getUid()), null);
    if(!lic || !lic.code) return {ok:false, msg:'未找到授权信息，请重新激活'};
    const cfg = getCloudConfig();
    if(!cfg || !cfg.api) return {ok:false, msg:'AI 服务未就绪，请联系卖家开启'};
    /* V7.7：不再强制自填 Key —— 以前这里一句「请先填入 SiliconFlow API Key」，
       把「零配置」承诺当场打断：客户想截图识数，得先去注册第三方账号。
       现在的规则：有自己的图 Key 就用自己的（额度不占）；
       自己的通用 Key 恰好是带视觉的厂商也用它；否则走平台免费视觉通道。 */
    const imgKey = getLocalImgKey();
    const genKey = getLocalAiKey();
    const genProv = getLocalAiProvider();
    const VISION_PROVIDERS = ['zhipu','siliconflow','dashscope','moonshot'];
    let useKey = '', useProv = '';
    if (imgKey) { useKey = imgKey; useProv = 'siliconflow'; }
    else if (genKey && VISION_PROVIDERS.indexOf(genProv) >= 0) { useKey = genKey; useProv = genProv; }
    /* V6.75：第一个参数可以是单张（字符串）或多张（数组），服务端兼容两种 */
    const payload = {code:lic.code, uid:getUid(), prompt:String(prompt||''), model:model||''};
    if (useKey) { payload.key = useKey; payload.provider = useProv; }
    if(Array.isArray(imageDataURL)) payload.images = imageDataURL.slice(0, 9).map(String);
    else payload.image = String(imageDataURL||'');
    const r = await fetch(apiWithProduct(cfg.api.replace(/\/$/,'') + '/ai-vision'), {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify(payload)
    });
    const j = await r.json();
    if(!j.ok){
      /* needVision：卖家没配视觉模型。别把技术细节甩给客户，给两条能自己走的路。 */
      if(j.needVision) return {ok:false, needVision:true, guestOff:!!j.guestOff,
        msg:(j.guestOff
          ? '看图功能需要你自己填一个 Key。推荐智谱（官方免费，3 分钟），填完就能截图识数。'
          : '看图功能还没开通。让卖家在后台加一条智谱免费通道，或者你自己填个 Key。')};
      return {ok:false, msg:j.reason||'识别服务异常'};
    }
    return {ok:true, text:j.text};
  }catch(e){ return {ok:false, msg:'识别服务不可达，请稍后再试'}; }
}

/* ---------- V6.0 AI Key 本地存取（客户自填） ---------- */
function getLocalAiKey(){
  try{ const v = localStorage.getItem('xhs_ai_key'); if(!v) return ''; return decodeURIComponent(escape(atob(v))); }catch(e){ return ''; }
}
function setLocalAiKey(k){ if(!k){ localStorage.removeItem('xhs_ai_key'); return; } localStorage.setItem('xhs_ai_key', btoa(unescape(encodeURIComponent(String(k).trim())))); }
function hasLocalAiKey(){ return !!getLocalAiKey(); }
/* V6.62 多供应商：客户端自选 AI 厂商（都兼容 OpenAI 协议，客户花自己的钱）
   存 provider id（明文）+ 自定义 baseUrl（可选）。缺省 deepseek → 老客户零影响。 */
function getLocalAiProvider(){ try{ return localStorage.getItem('xhs_ai_provider') || 'deepseek'; }catch(e){ return 'deepseek'; } }
function setLocalAiProvider(p){ try{ if(!p||p==='deepseek'){ localStorage.removeItem('xhs_ai_provider'); return; } localStorage.setItem('xhs_ai_provider', String(p)); }catch(e){} }
function getLocalAiBase(){ try{ const v = localStorage.getItem('xhs_ai_base'); if(!v) return ''; return decodeURIComponent(escape(atob(v))); }catch(e){ return ''; } }
function setLocalAiBase(b){ try{ if(!b){ localStorage.removeItem('xhs_ai_base'); return; } localStorage.setItem('xhs_ai_base', btoa(unescape(encodeURIComponent(String(b).trim())))); }catch(e){} }
/* V7.10 Key 验证状态：存「厂商|Key 末 6 位」，换 Key 或换厂商自动失效。
   以前只要本地有 Key 就显示「✓ 已启用专属 Key」，坏的 Key 也打绿勾。 */
function getAiKeyVerified(){ try{ return localStorage.getItem('xhs_ai_key_ok') || ''; }catch(e){ return ''; } }
function setAiKeyVerified(v){ try{ if(!v){ localStorage.removeItem('xhs_ai_key_ok'); return; } localStorage.setItem('xhs_ai_key_ok', String(v)); }catch(e){} }
function aiProviderLabel(p){ const M={deepseek:'DeepSeek',siliconflow:'硅基流动',dashscope:'通义千问',moonshot:'Kimi',zhipu:'智谱GLM',custom:'自定义'}; return M[p]||'DeepSeek'; }

/* ---------- 联系方式（卖家后台配置，全局共享） ---------- */
function getContactInfo(){
  try{ const c = lsGetJSON('xhs_seller_contact', null); if(c) return c; }catch(e){}
  const wx = localStorage.getItem('xhs_contact_wx');
  const em = localStorage.getItem('xhs_contact_em');
  if(wx||em) return {wechat:wx||'', email:em||''};
  return null;
}
function setContactInfo(cfg){ localStorage.setItem('xhs_seller_contact', JSON.stringify({wechat:cfg.wechat||'', email:cfg.email||''})); }

/* ================= V5.7 使用统计（本地 + 云端心跳） =================
 * 目的：让卖家后台能如实掌握每位客户「使用了多久」，同时保护客户隐私——
 * 只记录「首次使用 / 最近使用 / 活跃天数」三个数字，不涉及任何内容数据。
 */
function getUsageStoreKey(uid){
  return 'xhs_usage_' + (uid || 'default');
}
function todayStrShort(){
  const d = new Date();
  const p = n=>String(n).padStart(2,'0');
  return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());
}
function touchUsage(lic){
  try{
    const key = getUsageStoreKey(getUid());
    let u = null;
    try{ u = lsGetJSON(key, null); }catch(e){}
    if(!u) u = {firstSeen:'', lastSeen:'', activeDays:0};
    const today = todayStrShort();
    if(!u.firstSeen) u.firstSeen = (lic && lic.activatedAt) || today;
    if(u.lastSeen !== today) u.activeDays = (u.activeDays||0) + 1;
    u.lastSeen = today;
    if(lic && lic.activatedAt) u.activatedAt = lic.activatedAt;
    localStorage.setItem(key, JSON.stringify(u));
    return u;
  }catch(e){ return null; }
}
function getUsageState(){
  try{ return lsGetJSON(getUsageStoreKey(getUid()), null); }catch(e){ return null; }
}
function getElapsedDays(firstSeen){
  if(!firstSeen) return 0;
  const t = new Date(firstSeen+'T00:00:00'); if(isNaN(t)) return 0;
  return Math.max(1, Math.round((new Date() - t)/864e5) + 1);
}
/* 云端心跳：每日首次打开上报一次（fire-and-forget，失败静默） */
async function cloudHeartbeat(){
  try{
    const cfg = getCloudConfig();
    const st = getLicenseState();
    if(!cfg || !cfg.api || st.status!=='activated') return;
    const lic = lsGetJSON(getLicenseStoreKey(getUid()), null);
    if(!lic || !lic.code) return;
    await cloudCall('/heartbeat', {code:lic.code, uid:getUid()}, false);
  }catch(e){}
}

/* ================= V5.7 隐私与数据条款（极小字入口，保护双方） =================
 * 位置：登录页 / 设置中心 / 移动端抽屉 / 卖家后台 底部的小字链接
 * 目的：① 明确告知客户数据只在本机、卖家无法偷看；
 *       ② 免责声明保护卖家，避免客户无理追责。
 */
const LEGAL_TEXT = [
  ['一、数据归属与隐私（请放心）', [
    '1. 你的所有工作数据（选题、内容、素材、数据记录等）仅保存在当前设备浏览器的本地存储中，不经过任何服务器，我们无法查看、读取或收集你的任何内容。',
    '2. 工作台不会上传、分享或出售你的任何个人数据；无需注册账号，也无需提供手机号等个人信息。',
    '3. 若卖家启用了「云端防护」，云端仅记录激活码有效性（是否有效、是否停用）与使用统计（首次使用、最近使用、活跃天数），不涉及你的任何内容数据。'
  ]],
  ['二、使用须知', [
    '1. 建议定期在「设置中心 → 数据备份」导出数据。产品升级、更新绝不会影响你的任何数据；但自行清理浏览器数据、卸载应用、换设备未备份等导致的丢失，我们无法代为恢复，亦与产品本身无关。',
    '2. 请勿公开分享你的专属链接，以免他人读取或覆盖同设备数据。'
  ]],
  ['三、免责声明', [
    '1. 本产品按"现状"提供服务，我们会持续优化，但不承诺服务永不出错、永不中断。',
    '2. 小红书等第三方平台规则可能随时调整，由此导致的账号限制、内容影响等，本产品不承担相关责任。',
    '3. 本产品为运营效率工具，不构成任何运营效果或变现收益的承诺，请结合自身情况理性使用。',
    '4. 使用本产品即视为你已阅读并同意以上条款；如有异议请停止使用并联系卖家处理。'
  ]]
];
function openLegal(){
  const old = document.getElementById('legalMask');
  if(old) old.remove();
  const rows = LEGAL_TEXT.map(function(s){
    return '<div style="margin-bottom:14px"><div style="font-size:12.5px;font-weight:700;margin-bottom:6px;color:var(--text)">'+s[0]+'</div>'+
      s[1].map(function(t){ return '<div style="font-size:11.5px;color:var(--text2);line-height:1.8;margin-bottom:4px">· '+t+'</div>'; }).join('')+
      '</div>';
  }).join('');
  const mask = document.createElement('div');
  mask.id = 'legalMask';
  mask.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:900;display:flex;align-items:center;justify-content:center;padding:20px;animation:legalIn .2s';
  mask.innerHTML =
    '<div style="background:var(--card);color:var(--text);border-radius:16px;width:min(560px,94vw);max-height:82vh;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(0,0,0,.25);overflow:hidden">'+
      '<div style="display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid var(--line)"><div style="font-size:15px;font-weight:700">隐私与数据条款</div><button onclick="document.getElementById(\'legalMask\').remove()" style="border:none;background:none;font-size:18px;color:var(--text3);cursor:pointer;line-height:1">✕</button></div>'+
      '<div style="padding:18px;overflow-y:auto">'+rows+
        '<div style="font-size:10px;color:var(--text4);text-align:center;padding-top:8px;border-top:1px solid var(--line)">Crazy Friday. · 小红书AI运营工作台 · 条款最后更新 2026-08-26</div>'+
      '</div>'+
    '</div>';
  mask.addEventListener('click', function(e){ if(e.target===mask) mask.remove(); });
  document.body.appendChild(mask);
  const style = document.createElement('style');
  style.textContent = '@keyframes legalIn{from{opacity:0}to{opacity:1}}';
  document.head.appendChild(style);
}
/* 极简小字入口（统一 10.5px、弱化色，放在最底部不显眼位置） */
function legalLink(){
  return '<a href="javascript:void(0)" onclick="openLegal()" style="color:var(--text4);font-size:11px;text-decoration:underline;text-underline-offset:2px;opacity:.75">隐私与数据条款</a>';
}
