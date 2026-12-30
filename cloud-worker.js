/**
 * ============================================================
 * Crazy Friday. 激活码云端校验服务
 * ============================================================
 * 部署方式（约 5 分钟，免费）：
 *   1. 注册 https://dash.cloudflare.com （免费）
 *   2. 左侧 Workers 和 Pages → 创建应用程序 → 创建 Worker
 *   3. 把本文件全部内容粘贴进去 → 部署
 *   4. 打开 Worker 设置 → 变量与机密：
 *      - 添加机密 SELLER_SECRET = 你自定义的一串密码（如 CF2026secret）
 *   5. 创建 KV 存储：Workers → KV → 创建命名空间（如 LIC_DB）
 *      然后在 Worker 设置 → 绑定 → 添加绑定：变量名填 LICENSES，选你建的 KV
 *   6. 部署后得到域名 https://xxx.workers.dev
 *      把这个地址 + SELLER_SECRET 填进「卖家后台 → 云端防护」即可
 * ============================================================
 * 接口：
 *   POST /verify  {code, uid}                  → 校验激活码（客户工作台调用）
 *   POST /heartbeat {code, uid}                → 使用统计心跳（客户工作台每日首次打开调用，无需密钥）
 *   POST /issue   {secret, code, uid, expireAt, plan}  → 登记激活码（卖家后台调用）
 *   POST /revoke  {secret, code}               → 吊销激活码（停用客户，即时生效）
 *   POST /usage   {secret}                     → 查询全部激活码的使用统计（卖家后台调用）
 *   GET  /status  ?secret=xxx                  → 查看全部码表
 *   GET  /ping                                 → 连通性测试
 * ============================================================
 */
const KV = LICENSES; // KV 绑定名称

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json;charset=utf-8', ...CORS }
  });
}

function today() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

async function getLic(code) {
  const raw = await KV.get('lic:' + code);
  return raw ? JSON.parse(raw) : null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'OPTIONS') return json({ ok: true });

    // ---- 连通性测试 ----
    if (path === '/ping' && request.method === 'GET') {
      return json({ ok: true, name: 'Crazy Friday License API', time: today() });
    }

    // ---- 校验激活码 ----
    if (path === '/verify' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const { code, uid } = body;
      if (!code || !uid) return json({ ok: false, reason: '参数不完整' });

      const lic = await getLic(code);
      if (!lic) return json({ ok: false, reason: '激活码不存在或未登记' });
      if (lic.uid !== uid) return json({ ok: false, reason: '激活码与当前链接不匹配' });
      if (lic.revoked) return json({ ok: false, reason: '激活码已被停用，请联系卖家' });
      if (lic.expireAt < today()) return json({ ok: false, reason: '激活码已过期，请联系卖家续费' });

      return json({
        ok: true,
        data: { uid: lic.uid, expireAt: lic.expireAt, plan: lic.plan }
      });
    }

    // ---- 使用统计心跳（客户工作台每日首次打开调用；只记使用时长，不涉及内容） ----
    if (path === '/heartbeat' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const { code, uid } = body;
      if (!code || !uid) return json({ ok: false, reason: '参数不完整' });

      const lic = await getLic(code);
      if (!lic) return json({ ok: false, reason: '激活码不存在' });

      const t = today();
      let changed = false;
      if (!lic.firstSeen) { lic.firstSeen = t; changed = true; }
      if (lic.lastSeen !== t) {
        lic.activeDays = (lic.activeDays || 0) + 1;
        lic.lastSeen = t;
        changed = true;
      }
      if (changed) await KV.put('lic:' + code, JSON.stringify(lic));
      return json({ ok: true });
    }

    // ---- 卖家鉴权 ----
    const body = await request.json().catch(() => ({}));
    if (body.secret !== (env.SELLER_SECRET || '')) {
      return json({ ok: false, reason: '密钥错误' }, 403);
    }

    // ---- 登记激活码 ----
    if (path === '/issue' && request.method === 'POST') {
      const { code, uid, expireAt, plan } = body;
      if (!code || !uid || !expireAt) return json({ ok: false, reason: '参数不完整' });

      const exist = await getLic(code);
      if (exist) return json({ ok: false, reason: '激活码已存在，请勿重复登记' });

      await KV.put('lic:' + code, JSON.stringify({
        uid, expireAt, plan: plan || '年度会员', revoked: false, issuedAt: today()
      }));
      return json({ ok: true, data: { code, uid, expireAt, plan } });
    }

    // ---- 吊销激活码 ----
    if (path === '/revoke' && request.method === 'POST') {
      const { code } = body;
      const lic = await getLic(code);
      if (!lic) return json({ ok: false, reason: '激活码不存在' });
      lic.revoked = true;
      await KV.put('lic:' + code, JSON.stringify(lic));
      return json({ ok: true, data: { code, revoked: true } });
    }

    // ---- 重新启用 ----
    if (path === '/unrevoke' && request.method === 'POST') {
      const { code } = body;
      const lic = await getLic(code);
      if (!lic) return json({ ok: false, reason: '激活码不存在' });
      lic.revoked = false;
      await KV.put('lic:' + code, JSON.stringify(lic));
      return json({ ok: true, data: { code, revoked: false } });
    }

    // ---- 使用统计查询（卖家后台） ----
    if (path === '/usage' && request.method === 'POST') {
      const list = await KV.list({ prefix: 'lic:' });
      const items = [];
      for (const key of list.keys) {
        const raw = await KV.get(key.name);
        if (raw) {
          const o = JSON.parse(raw);
          items.push({
            code: key.name.replace('lic:', ''),
            uid: o.uid, expireAt: o.expireAt, plan: o.plan,
            revoked: !!o.revoked, issuedAt: o.issuedAt || '',
            firstSeen: o.firstSeen || '', lastSeen: o.lastSeen || '', activeDays: o.activeDays || 0
          });
        }
      }
      return json({ ok: true, data: items });
    }

    // ---- 码表查询 ----
    if (path === '/status' && request.method === 'GET') {
      const list = await KV.list({ prefix: 'lic:' });
      const items = [];
      for (const key of list.keys) {
        const raw = await KV.get(key.name);
        if (raw) items.push({ code: key.name.replace('lic:', ''), ...JSON.parse(raw) });
      }
      return json({ ok: true, data: items });
    }

    return json({ ok: false, reason: '未知接口' }, 404);
  }
};
