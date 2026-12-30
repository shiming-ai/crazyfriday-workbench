/* ============================================================
   Crazy Friday — 数据与导航注册表
   说明：产品条目为公开信息整理 + 平台自营项目；
   统计数字一律标注来源状态，未接入的显示“数据积累中”。
   ============================================================ */

/* ---------------- ICONS ---------------- */
const ICONS = {
  home:'<path d="M3.5 10.6 12 3.8l8.5 6.8V20a.9.9 0 0 1-.9.9h-5.2v-6.2H9.6v6.2H4.4a.9.9 0 0 1-.9-.9z"/>',
  folder:'<path d="M3.2 7.4A1.6 1.6 0 0 1 4.8 5.8h4.3l2 2.4h8.1a1.6 1.6 0 0 1 1.6 1.6v7.8a1.6 1.6 0 0 1-1.6 1.6H4.8a1.6 1.6 0 0 1-1.6-1.6z"/>',
  bolt:'<path d="M13.2 2.8 4.6 13.4h6.1l-.9 7.8 8.6-10.6h-6.1z"/>',
  brain:'<path d="M9.4 4.2a2.6 2.6 0 0 0-2.6 2.6 2.6 2.6 0 0 0-1.4 4.7A2.6 2.6 0 0 0 7 16.4a2.6 2.6 0 0 0 4.9 1.2V4.9a2.6 2.6 0 0 0-2.5-.7Z"/><path d="M14.6 4.2a2.6 2.6 0 0 1 2.6 2.6 2.6 2.6 0 0 1 1.4 4.7A2.6 2.6 0 0 1 17 16.4a2.6 2.6 0 0 1-4.9 1.2"/>',
  cube:'<path d="M12 2.9 20.3 7v10L12 21.1 3.7 17V7z"/><path d="M3.9 7.2 12 11.4l8.1-4.2M12 11.4v9.5"/>',
  sparkles:'<path d="M12 3.2l1.9 4.6 4.6 1.9-4.6 1.9L12 16.2l-1.9-4.6L5.5 9.7l4.6-1.9z"/><path d="M18.4 15.2l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z"/>',
  store:'<path d="M4 9.4V19a1.4 1.4 0 0 0 1.4 1.4h13.2A1.4 1.4 0 0 0 20 19V9.4"/><path d="M3 9.4 4.8 4h14.4L21 9.4a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z"/><path d="M9.6 20.4v-5.2h4.8v5.2"/>',
  images:'<rect x="3.2" y="4.6" width="17.6" height="14.8" rx="2"/><circle cx="8.6" cy="9.6" r="1.6"/><path d="M3.6 16.4 8.8 12l3.4 3 2.6-2.2 4.8 4.2"/>',
  megaphone:'<path d="M4 10.2v3.6a1.4 1.4 0 0 0 1.4 1.4h1.9l6.9 3.4V5.4L7.3 8.8H5.4A1.4 1.4 0 0 0 4 10.2Z"/><path d="M17.4 8.6a4.4 4.4 0 0 1 0 6.8M7 15.2v4.2"/>',
  users:'<circle cx="9" cy="8.2" r="3.2"/><path d="M3.4 20.2c0-3.1 2.5-5.6 5.6-5.6s5.6 2.5 5.6 5.6"/><path d="M16.2 5.4a3 3 0 0 1 0 5.7M17.6 14.9a5.3 5.3 0 0 1 3 4.8"/>',
  briefcase:'<rect x="3" y="7.4" width="18" height="12.4" rx="2"/><path d="M8.6 7.4V5.8a1.6 1.6 0 0 1 1.6-1.6h3.6a1.6 1.6 0 0 1 1.6 1.6v1.6M3.2 12.6h17.6"/>',
  handshake:'<path d="M3 12.4l3.4-3.4 3.2 3.2 1.8-1.8 3.4 3.4-2.4 2.4-2.6-2.6"/><path d="M12.4 9.4l2.2-2.2 6.4 6.4-3.4 3.4-2.6-2.6"/>',
  trending:'<path d="M3.4 16.8 9 11.2l3.6 3.6 7.8-7.8"/><path d="M15.4 7h5v5"/>',
  tag:'<path d="M11.6 3.4H20a.6.6 0 0 1 .6.6v8.4a1.6 1.6 0 0 1-.5 1.1l-7.6 7.6a1.6 1.6 0 0 1-2.3 0l-6.8-6.8a1.6 1.6 0 0 1 0-2.3l7.6-7.6a1.6 1.6 0 0 1 1.1-.5Z"/><circle cx="16" cy="8" r="1.3"/>',
  grid:'<rect x="3.6" y="3.6" width="7" height="7" rx="1.6"/><rect x="13.4" y="3.6" width="7" height="7" rx="1.6"/><rect x="3.6" y="13.4" width="7" height="7" rx="1.6"/><rect x="13.4" y="13.4" width="7" height="7" rx="1.6"/>',
  rocket:'<path d="M13.6 3.6c3.2-.9 6 .1 6.8 1 .9.8 1.9 3.6 1 6.8-1 3.6-5.4 7.2-6.6 8.2l-9.4-9.4c1-1.2 4.6-5.6 8.2-6.6Z"/><circle cx="15.6" cy="8.4" r="1.9"/><path d="M7.4 16.6c-1.4 1.4-1.6 4-1.6 4s2.6-.2 4-1.6"/>',
  card:'<rect x="2.8" y="5.4" width="18.4" height="13.2" rx="2.2"/><path d="M2.9 10h18.2M6.6 14.6h3.6"/>',
  bell:'<path d="M6.4 10a5.6 5.6 0 0 1 11.2 0c0 4.2 1.6 5.6 1.6 5.6H4.8s1.6-1.4 1.6-5.6Z"/><path d="M10 18.6a2.2 2.2 0 0 0 4 0"/>',
  settings:'<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M4.5 4.5l1.7 1.7M17.8 17.8l1.7 1.7M2.8 12h2.4M18.8 12h2.4M4.5 19.5l1.7-1.7M17.8 6.2l1.7-1.7"/>',
  search:'<circle cx="10.8" cy="10.8" r="6.4"/><path d="M15.6 15.6 20.4 20.4"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  chevronDown:'<path d="m6.5 9.5 5.5 5 5.5-5"/>',
  chevronRight:'<path d="m9.5 6.5 5 5.5-5 5.5"/>',
  arrowRight:'<path d="M4.5 12h15M13.4 5.8 19.6 12l-6.2 6.2"/>',
  arrowUp:'<path d="M12 19V5M5.8 11.2 12 5l6.2 6.2"/>',
  arrowUpRight:'<path d="M7 17 17 7M9 7h8v8"/>',
  mic:'<rect x="9.2" y="3" width="5.6" height="10.4" rx="2.8"/><path d="M5.6 11.4a6.4 6.4 0 0 0 12.8 0M12 17.8V21"/>',
  paperclip:'<path d="M20 11.4 12.2 19a4.4 4.4 0 0 1-6.2-6.2l8-8a3 3 0 0 1 4.2 4.2l-8 8a1.6 1.6 0 0 1-2.2-2.2l7.3-7.3"/>',
  link:'<path d="M10 13.8a4 4 0 0 0 5.7 0l2.6-2.6a4 4 0 0 0-5.7-5.7l-1.2 1.2"/><path d="M14 10.2a4 4 0 0 0-5.7 0l-2.6 2.6a4 4 0 0 0 5.7 5.7l1.2-1.2"/>',
  close:'<path d="M6 6l12 12M18 6 6 18"/>',
  check:'<path d="m5 12.6 4.4 4.4L19 7.4"/>',
  globe:'<circle cx="12" cy="12" r="8.6"/><path d="M3.6 12h16.8M12 3.4c4.4 4.8 4.4 12.4 0 17.2-4.4-4.8-4.4-12.4 0-17.2Z"/>',
  lock:'<rect x="4.6" y="10.4" width="14.8" height="10" rx="2"/><path d="M8.2 10.4V7.8a3.8 3.8 0 0 1 7.6 0v2.6"/>',
  clock:'<circle cx="12" cy="12" r="8.6"/><path d="M12 7.2V12l3.2 2"/>',
  external:'<path d="M13.4 4.6H19.4v6M19 5 11 13"/><path d="M18 14.4V19a1.4 1.4 0 0 1-1.4 1.4H5A1.4 1.4 0 0 1 3.6 19V7.4A1.4 1.4 0 0 1 5 6h4.6"/>',
  chart:'<path d="M4 20V4M4 20h16"/><rect x="7" y="12" width="3" height="5.4" rx=".6"/><rect x="12.4" y="8.6" width="3" height="8.8" rx=".6"/><rect x="17.8" y="5.4" width="3" height="12" rx=".6"/>',
  layers:'<path d="m12 3.4 8.2 4.4L12 12.2 3.8 7.8z"/><path d="m3.8 12.2 8.2 4.4 8.2-4.4M3.8 16.4l8.2 4.4 8.2-4.4"/>',
  pen:'<path d="M4 20h4l10.2-10.2a2.2 2.2 0 0 0-3.1-3.1L5 16.9z"/><path d="m14.4 6.6 3.1 3.1"/>',
  code:'<path d="m8.6 8-4.4 4 4.4 4M15.4 8l4.4 4-4.4 4"/>',
  wand:'<path d="m4 20 9.6-9.6M14.8 4.2l1 2.2 2.2 1-2.2 1-1 2.2-1-2.2-2.2-1 2.2-1z"/><path d="m18.6 13.6.7 1.5 1.5.7-1.5.7-.7 1.5-.7-1.5-1.5-.7 1.5-.7z"/>',
  shield:'<path d="M12 3.2 19.4 6v6.2c0 4.2-3 7.4-7.4 8.6-4.4-1.2-7.4-4.4-7.4-8.6V6z"/><path d="m9.2 12 2 2 3.6-3.8"/>',
  info:'<circle cx="12" cy="12" r="8.6"/><path d="M12 11v5.4M12 8.1v.1"/>',
  filter:'<path d="M3.6 6h16.8M6.6 12h10.8M9.8 18h4.4"/>',
  download:'<path d="M12 3.6v11M7.6 10.4 12 14.8l4.4-4.4"/><path d="M4.4 18.4h15.2"/>',
  play:'<path d="M8.6 5.4 18.4 12l-9.8 6.6z"/>',
  star:'<path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.6 9.7l5.8-.8z"/>',
  eye:'<path d="M2.6 12S6 6.4 12 6.4 21.4 12 21.4 12 18 17.6 12 17.6 2.6 12 2.6 12Z"/><circle cx="12" cy="12" r="2.8"/>',
  refresh:'<path d="M20.2 12a8.2 8.2 0 1 1-2.4-5.8"/><path d="M20.4 3.6v5h-5"/>',
  menu:'<path d="M3.6 7h16.8M3.6 12h16.8M3.6 17h16.8"/>',
  panelLeft:'<rect x="3.2" y="4.4" width="17.6" height="15.2" rx="2"/><path d="M9.4 4.6v14.8"/>',
  upload:'<path d="M12 20V8.6M7.6 12.4 12 8l4.4 4.4"/><path d="M4.4 4.6h15.2"/>',
  calendar:'<rect x="3.4" y="5.2" width="17.2" height="15.2" rx="2"/><path d="M3.6 9.8h16.8M8 3.4v3.4M16 3.4v3.4"/>',
  book:'<path d="M4 4.8h6.4a2 2 0 0 1 2 2v13a1.6 1.6 0 0 0-1.6-1.6H4z"/><path d="M20 4.8h-6.4a2 2 0 0 0-2 2v13a1.6 1.6 0 0 1 1.6-1.6H20z"/>',
  message:'<path d="M20.4 12a7.6 7.6 0 0 1-7.6 7.6H8.2L4 21.4l1.2-4.4A7.6 7.6 0 0 1 12.8 4.4 7.6 7.6 0 0 1 20.4 12Z"/>',
  file:'<path d="M13.6 3.4H7A1.6 1.6 0 0 0 5.4 5v14A1.6 1.6 0 0 0 7 20.6h10a1.6 1.6 0 0 0 1.6-1.6V8.4z"/><path d="M13.4 3.6v5h5.2"/>',
  image:'<rect x="3.4" y="4.6" width="17.2" height="14.8" rx="2"/><circle cx="8.4" cy="9.4" r="1.4"/><path d="m3.8 16.6 4.6-4.4 3.4 3 2.8-2.4 5.4 4.6"/>',
  database:'<ellipse cx="12" cy="6" rx="7.6" ry="2.8"/><path d="M4.4 6v6c0 1.5 3.4 2.8 7.6 2.8s7.6-1.3 7.6-2.8V6"/><path d="M4.4 12v6c0 1.5 3.4 2.8 7.6 2.8s7.6-1.3 7.6-2.8v-6"/>',
  zap:'<path d="M13.6 2.8 5.4 13.6h5.6l-1 7.6 8.6-10.8h-5.6z"/>',
  target:'<circle cx="12" cy="12" r="8.4"/><circle cx="12" cy="12" r="4.4"/><circle cx="12" cy="12" r=".8" fill="currentColor" stroke="none"/>',
  gift:'<rect x="3.4" y="8.6" width="17.2" height="4" rx="1"/><path d="M4.8 12.6V19a1.4 1.4 0 0 0 1.4 1.4h11.6A1.4 1.4 0 0 0 19.2 19v-6.4M12 8.6v11.8"/><path d="M12 8.6S10.6 3.4 8.2 3.4a2.4 2.4 0 0 0 0 5.2zM12 8.6s1.4-5.2 3.8-5.2a2.4 2.4 0 0 1 0 5.2z"/>',
  medal:'<circle cx="12" cy="14.6" r="5.4"/><path d="m8.4 9.6-3-6M15.6 9.6l3-6M12 12.4l.8 1.7 1.9.3-1.4 1.3.3 1.9-1.6-.9-1.6.9.3-1.9-1.4-1.3 1.9-.3z"/>',
  userPlus:'<circle cx="9.4" cy="8" r="3.4"/><path d="M3.4 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M17.6 8v6M14.6 11h6"/>',
  coins:'<ellipse cx="12" cy="6.6" rx="6.6" ry="2.6"/><path d="M5.4 6.6v4.8c0 1.4 3 2.6 6.6 2.6s6.6-1.2 6.6-2.6V6.6"/><path d="M5.4 11.4v4.8c0 1.4 3 2.6 6.6 2.6s6.6-1.2 6.6-2.6v-4.8"/>',
  command:'<path d="M8.6 8.6h6.8v6.8H8.6z"/><path d="M8.6 8.6a2.4 2.4 0 1 0-2.4 2.4h2.4M15.4 8.6a2.4 2.4 0 1 1 2.4 2.4h-2.4M8.6 15.4a2.4 2.4 0 1 0-2.4-2.4h2.4M15.4 15.4a2.4 2.4 0 1 1 2.4-2.4h-2.4"/>',
  sliders:'<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'
};

function ic(name, cls){
  const p = ICONS[name] || ICONS.info;
  return '<svg class="ico '+(cls||'')+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+p+'</svg>';
}

/* ---------------- 导航注册表 ---------------- */
/* id, route, group, order, capability, status */
const NAV = [
  {id:'new',    label:'新建任务',   route:'index.html',      group:'top',   status:'live', icon:'plus',    kind:'action'},
  {id:'home',   label:'工作空间',   route:'index.html',      group:'top',   status:'live', icon:'home'},
  {id:'projects',label:'项目与文件',route:'module.html?m=projects', group:'top', status:'live', icon:'folder'},
  {id:'auto',   label:'自动化',     route:'module.html?m=automations', group:'top', status:'live', icon:'bolt'},

  {id:'brain',  label:'超脑工坊',   route:'module.html?m=brain', group:'create', status:'beta', icon:'brain'},
  {id:'build',  label:'造物工坊',   route:'module.html?m=build', group:'create', status:'beta', icon:'cube'},
  {id:'camp',   label:'AI营',       route:'module.html?m=ai-camp', group:'create', status:'live', icon:'sparkles', tag:'每日发现'},
  {id:'store',  label:'AI Store',   route:'store.html',        group:'create', status:'live', icon:'store', sub:[
      {label:'全部应用', route:'store.html'},
      {label:'榜单',     route:'rankings.html'},
      {label:'OPC 专区', route:'store.html?c=opc'},
      {label:'官方产品', route:'store.html?c=official'}
  ]},
  {id:'cases',  label:'案例与作品', route:'module.html?m=cases', group:'create', status:'live', icon:'images'},

  {id:'opps',   label:'机会广场',   route:'module.html?m=opportunities', group:'biz', status:'beta', icon:'megaphone'},
  {id:'makers', label:'达人汇',     route:'module.html?m=creators', group:'biz', status:'planned', icon:'users'},
  {id:'services',label:'接单工坊',  route:'module.html?m=services', group:'biz', status:'beta', icon:'briefcase'},
  {id:'cocreate',label:'共创局',    route:'module.html?m=co-create', group:'biz', status:'planned', icon:'handshake'},
  {id:'growth', label:'增长联盟',   route:'module.html?m=growth', group:'biz', status:'planned', icon:'trending'},
  {id:'sell',   label:'开卖',       route:'module.html?m=sell', group:'biz', status:'planned', icon:'tag', tag:'筹备'},
  {id:'ext',    label:'扩展中心',   route:'module.html?m=extensions', group:'biz', status:'beta', icon:'grid'},
  {id:'opc',    label:'OPC 创业站', route:'module.html?m=opc', group:'biz', status:'live', icon:'rocket'}
];

const TOP_LINKS = [
  {label:'企业服务', route:'module.html?m=enterprise'},
  {label:'开发者',   route:'maker.html'},
  {label:'商务合作', route:'module.html?m=partners'}
];

/* ---------------- 产品数据 ----------------
   integration: native | external | service
   ownership: official | third_party
   status: live | beta | planned
   ------------------------------------------- */
const PRODUCTS = [
  {
    slug:'chaonao', name:'超脑工坊', mark:'超', color:'#0D6959',
    one:'从研究到成稿的完整办公工作台：写文档、做 PPT、查资料、跑数据。',
    desc:'把目标、对象、风格和材料一次性交给它，得到可编辑的 DOCX 与 PPTX。大纲可改、段落可局部重写、图表数据可回填，不是截图版 PPT。',
    cats:['办公与研究'], tags:['文档','PPT','深度研究'], price:'按积分消耗', priceNote:'单次约 3–12 积分，提交前显示预估值',
    integration:'native', ownership:'official', status:'beta', route:'module.html?m=brain',
    maker:'crazy-friday', updated:'2026-10-24',
    caps:['生成大纲后可逐节调整再成稿','DOCX / PPTX 真可编辑导出','引用来源逐条可打开核对'],
    limits:['单次任务建议不超过 40 页','导出 PDF 需单独配置渲染服务'],
    data:'文档与来源留在你的工作空间，不进入公共检索。'
  },
  {
    slug:'zaowu', name:'造物工坊', mark:'造', color:'#1B5E8A',
    one:'描述一个应用，得到能真的打开、真的提交表单的网站或 H5。',
    desc:'左侧对话与文件树、中间预览、右侧构建进展。每项目独立沙箱，构建日志是真实日志，构建失败会说清哪一行出错，而不是转圈。',
    cats:['开发与自动化'], tags:['网站','H5','小应用'], price:'按构建时长计费', priceNote:'预览免费，发布前显示资源与费用范围',
    integration:'native', ownership:'official', status:'beta', route:'module.html?m=build',
    maker:'crazy-friday', updated:'2026-10-26',
    caps:['桌面与手机双预览','局部修改只产生新版本','可下载源码或回滚到任意版本'],
    limits:['微信小程序需单独构建与审核','发布依赖已配置的部署适配器'],
    data:'源码与预览默认私有，发布前需确认可见范围。'
  },
  {
    slug:'xiaohongshu-desk', name:'小红书 AI 运营工作台', mark:'红', color:'#C0392B',
    one:'选题、拆解、创作、排期、复盘，一条内容流水线跑完。',
    desc:'平台自营，已上线运行。26 个功能模块覆盖选题雷达、爆款拆解、AI 创作、发布排期、数据复盘、素材管理、变现与达人库；配 ⌘K 全局搜索、Markdown 导出、发布热力图与内容漏斗。数据默认留在客户自己的设备上，AI 走服务端代理，前端不暴露 Key。',
    cats:['内容与运营'], tags:['内容','排期','复盘'], price:'年度订阅', priceNote:'按档位开通，以开通页为准',
    integration:'native', ownership:'official', status:'live', route:'/?demo=1', url:'/?demo=1',
    maker:'crazy-friday', updated:'2026-10-30',
    caps:['选题雷达与爆款结构拆解','AI 创作 + 内容日历排期','数据复盘：发布热力图 / 内容漏斗','素材库：图片存本地图库，不占主数据','⌘K 全局搜索与一键导出 Markdown'],
    limits:['平台数据依赖手动导入或已授权的接口','不含代运营服务'],
    data:'内容数据存在客户自己的设备（localStorage + IndexedDB），不上传服务器；仅授权状态与到期日由服务端校验，可随时撤销。'
  },
  {
    slug:'weimo', name:'WEIMO 未茉 · 门店系统', mark:'未', color:'#8A6A4F',
    one:'婚纱与礼服门店的预约、量体、档期与客户跟进系统。',
    desc:'来自真实客户交付的脱敏演示版本。原客户定制版不默认拥有转售权，这里展示的是可复用范围内的门店系统定制能力。',
    cats:['企业与门店'], tags:['门店','预约','客户管理'], price:'定制报价', priceNote:'按门店规模与范围评估，不做固定标价',
    integration:'service', ownership:'official', status:'live', route:'module.html?m=weimo',
    maker:'crazy-friday', updated:'2026-10-12',
    caps:['档期与试穿预约','客户档案与跟进记录','量体数据与交付节点'],
    limits:['演示数据与生产环境完全隔离','不提供原客户后台访问'],
    data:'演示使用独立示例数据，不连接任何真实门店。'
  },
  {
    slug:'ai-camp', name:'AI营 · 每日发现', mark:'营', color:'#2F6B4F',
    one:'整个 AI 圈的新产品、模型更新、开源项目与变现实践。',
    desc:'不是培训营，也不是平台公告栏。按来源、原文日期、收录时间整理，区分新闻、教程、案例与观点；没有真实抓取时显示上次同步时间与空状态。',
    cats:['办公与研究'], tags:['资讯','开源','变现'], price:'免费', priceNote:'公开内容，无需登录即可浏览',
    integration:'native', ownership:'official', status:'live', route:'module.html?m=ai-camp',
    maker:'crazy-friday', updated:'2026-10-29',
    caps:['按主题订阅，进入每日摘要','一键用某条思路新建任务','每条保留原文链接与发布日期'],
    limits:['外链内容不整篇搬运','变现案例区分自述与可查佐证'],
    data:'阅读记录仅用于你自己的推荐，不出现在公共页面。'
  },
  {
    slug:'enterprise-custom', name:'企业定制与系统交付', mark:'企', color:'#3E4A52',
    one:'从需求梳理到上线验收，交付一套能用的内部系统。',
    desc:'适合有明确流程、但市面产品套不上的团队。先做范围与验收标准，再报价；不做“先做出来看看”。',
    cats:['企业与门店'], tags:['定制','交付','验收'], price:'项目报价', priceNote:'按范围评估，通常 3–8 周',
    integration:'service', ownership:'official', status:'live', route:'module.html?m=enterprise',
    maker:'crazy-friday', updated:'2026-10-08',
    caps:['需求与验收标准先落文档','按里程碑交付，可分段验收','交付后提供 30 天缺陷修复'],
    limits:['不含长期驻场运维','第三方系统对接按接口实际情况评估'],
    data:'客户资料仅用于本项目，不进入公共案例。'
  },
  {
    slug:'claude', name:'Claude', mark:'C', color:'#C4703E',
    one:'长文本写作、代码理解与复杂推理。',
    desc:'Anthropic 的通用助手，擅长长文档处理与代码库理解。本站为外部官网收录，不代表平台托管或统一计分。',
    cats:['办公与研究','开发与自动化'], tags:['对话','长文本','代码'], price:'以官网为准', priceNote:'订阅与用量价格请以 Anthropic 官网为准',
    integration:'external', ownership:'third_party', status:'live', url:'https://claude.ai',
    maker:'anthropic', updated:'2026-10-20',
    caps:['长上下文文档分析','代码阅读与修改建议','结构化写作'],
    limits:['账号与计费在站外','数据合规以对方条款为准'],
    data:'点击后跳转官网，本平台不接触你的对话内容。'
  },
  {
    slug:'cursor', name:'Cursor', mark:'Cu', color:'#2B2F36',
    one:'把编辑器变成能读懂整个仓库的编程搭档。',
    desc:'面向开发者的 AI 编辑器，支持跨文件修改、终端指令与代码库索引。外部工具收录。',
    cats:['开发与自动化'], tags:['IDE','代码','重构'], price:'以官网为准', priceNote:'免费额度与订阅以官网为准',
    integration:'external', ownership:'third_party', status:'live', url:'https://cursor.com',
    maker:'anysphere', updated:'2026-10-22',
    caps:['跨文件重构','代码库问答','终端命令生成与执行确认'],
    limits:['需本地安装客户端','企业版合规能力以官网为准'],
    data:'本地代码索引，具体策略见其官方文档。'
  },
  {
    slug:'figma', name:'Figma', mark:'F', color:'#A259FF',
    one:'界面设计、原型与团队协作的行业标准。',
    desc:'从线框到高保真原型，多人实时协作。外部工具收录，用于设计到开发的衔接。',
    cats:['图片与设计'], tags:['设计','原型','协作'], price:'以官网为准', priceNote:'按席位计费，详见官网',
    integration:'external', ownership:'third_party', status:'live', url:'https://figma.com',
    maker:'figma', updated:'2026-10-15',
    caps:['多人实时协作','组件与设计变量','原型与交付标注'],
    limits:['国内访问速度视网络而定','离线能力有限'],
    data:'文件存储在其云端，权限由你自行管理。'
  },
  {
    slug:'dify', name:'Dify', mark:'D', color:'#1F6FEB',
    one:'把提示词、知识库和工具编排成一个可上线的 AI 应用。',
    desc:'开源 LLM 应用开发平台，支持工作流编排、RAG 与 API 发布。适合团队自建内部 AI 工具。',
    cats:['开发与自动化'], tags:['开源','工作流','RAG'], price:'开源免费 / 云版付费', priceNote:'自部署免费，云版以官网为准',
    integration:'external', ownership:'third_party', status:'live', url:'https://dify.ai',
    maker:'langgenius', updated:'2026-10-19',
    caps:['可视化工作流','知识库检索','一键发布为 API'],
    limits:['自部署需要服务器与运维','模型费用另计'],
    data:'自部署时数据完全在你自己的环境。'
  },
  {
    slug:'n8n', name:'n8n', mark:'n8', color:'#E4573D',
    one:'把几百个服务连成自动化流程，支持自托管。',
    desc:'开源自动化平台，节点式编排，适合把重复的运营动作交给机器。',
    cats:['开发与自动化','内容与运营'], tags:['自动化','集成','开源'], price:'开源免费 / 云版付费', priceNote:'自托管免费',
    integration:'external', ownership:'third_party', status:'live', url:'https://n8n.io',
    maker:'n8n', updated:'2026-10-11',
    caps:['数百个服务节点','定时与 Webhook 触发','自托管数据可控'],
    limits:['复杂流程需一定技术基础','自托管需维护'],
    data:'自托管数据不出你的服务器。'
  },
  {
    slug:'gamma', name:'Gamma', mark:'G', color:'#7B5BD6',
    one:'用一句话生成结构完整的演示文稿。',
    desc:'以卡片式排版见长的演示工具，适合快速出稿。与超脑工坊的区别：它偏版式，我们偏可编辑的中文长文档与数据。',
    cats:['办公与研究'], tags:['PPT','排版','快速出稿'], price:'以官网为准', priceNote:'免费额度有限，订阅见官网',
    integration:'external', ownership:'third_party', status:'live', url:'https://gamma.app',
    maker:'gamma', updated:'2026-09-28',
    caps:['一句话生成演示','卡片式版式','网页分享'],
    limits:['中文长文档排版一般','导出 PPTX 有格式损失'],
    data:'内容存储在其云端。'
  },
  {
    slug:'jimeng', name:'即梦 AI', mark:'即', color:'#0E7490',
    one:'中文语境下的图像与视频生成。',
    desc:'字节跳动的图像视频生成工具，中文提示词理解较好，适合电商与内容配图。',
    cats:['图片与设计','视频与音乐'], tags:['图像','视频','中文'], price:'以官网为准', priceNote:'按积分或订阅，见官网',
    integration:'external', ownership:'third_party', status:'live', url:'https://jimeng.jianying.com',
    maker:'bytedance', updated:'2026-10-21',
    caps:['中文提示词友好','图生视频','风格模板'],
    limits:['商用授权需按其条款确认','生成排队视时段'],
    data:'生成内容存储在其平台。'
  }
];

/* ---------------- 榜单（示例口径） ---------------- */
const RANK_METHOD = {
  version:'v0.1 · 2026-10-29',
  cutoff:'2026-10-29 23:00 (Asia/Shanghai)',
  delay:'约 1 小时',
  threshold:10
};

/* 数值仅为演示结构，接口未接入前不对外宣称真实统计 */
const RANKINGS = {
  new:{label:'新品榜', hint:'按首次审核公开时间排序，产品更新不刷新首发时间', unit:'公开时间', key:'publishedAt'},
  visit:{label:'访问榜', hint:'统计有效详情访问的独立访客，不含列表曝光', unit:'有效访客', key:'uv'},
  hot:{label:'人气榜', hint:'有效官网跳转 / 原生启动的独立访客，热度不代表质量', unit:'有效启动', key:'starts'},
  saved:{label:'收藏榜', hint:'统计窗口内去重新增收藏，取消后按口径扣除', unit:'新增收藏', key:'saves'}
};

const RANK_DATA = {
  new:[
    {slug:'ai-camp', v:'10-29', sub:'首次公开 2026-10-29'},
    {slug:'zaowu', v:'10-26', sub:'首次公开 2026-10-26'},
    {slug:'chaonao', v:'10-24', sub:'首次公开 2026-10-24'},
    {slug:'cursor', v:'10-22', sub:'收录 2026-10-22'},
    {slug:'dify', v:'10-19', sub:'收录 2026-10-19'}
  ],
  visit:[
    {slug:'claude', v:'—', sub:'待接入统计', low:true},
    {slug:'chaonao', v:'—', sub:'待接入统计', low:true},
    {slug:'zaowu', v:'—', sub:'待接入统计', low:true},
    {slug:'cursor', v:'—', sub:'待接入统计', low:true},
    {slug:'ai-camp', v:'—', sub:'待接入统计', low:true}
  ],
  hot:[
    {slug:'claude', v:'—', sub:'待接入统计', low:true},
    {slug:'cursor', v:'—', sub:'待接入统计', low:true},
    {slug:'chaonao', v:'—', sub:'待接入统计', low:true},
    {slug:'xiaohongshu-desk', v:'—', sub:'待接入统计', low:true},
    {slug:'dify', v:'—', sub:'待接入统计', low:true}
  ],
  saved:[
    {slug:'chaonao', v:'—', sub:'待接入统计', low:true},
    {slug:'zaowu', v:'—', sub:'待接入统计', low:true},
    {slug:'ai-camp', v:'—', sub:'待接入统计', low:true},
    {slug:'gamma', v:'—', sub:'待接入统计', low:true}
  ]
};

/* 数据积累中的条目（低于阈值） */
const ACCUMULATING = ['makers','services','cocreate','growth','sell'];

/* ---------------- 案例 ---------------- */
const CASES = [
  {name:'小红书 AI 运营工作台', type:'自用实践', status:'内测', role:'产品与开发', span:'2026.03 – 至今',
   line:'把选题、拆解、创作、排期、复盘压进一个工作台，单人维护 3 个账号。', mark:'红', color:'#C0392B'},
  {name:'WEIMO 未茉 · 门店系统', type:'客户交付', status:'已上线', role:'系统设计与开发', span:'2026.05 – 2026.08',
   line:'婚纱门店的档期、量体、试穿与跟进，替代了原来的三张 Excel。', mark:'未', color:'#8A6A4F'},
  {name:'Crazy Friday 业务工作台', type:'产品演示', status:'演示', role:'产品与实现', span:'2026.09 – 至今',
   line:'把线索、报价、交付、回款放在同一处，内部自用版本。', mark:'CF', color:'#0D6959'}
];

/* ---------------- 命令面板索引 ---------------- */
const CMD_ACTIONS = [
  {t:'新建任务', d:'回到工作空间输入框', icon:'plus', route:'index.html'},
  {t:'浏览 AI Store', d:'发现值得用的产品', icon:'store', route:'store.html'},
  {t:'查看榜单', d:'新品 / 访问 / 人气 / 收藏', icon:'medal', route:'rankings.html'},
  {t:'发布我的产品', d:'提交官网或应用入驻', icon:'upload', route:'submit.html'},
  {t:'开发者主页', d:'查看开发者与作品', icon:'users', route:'maker.html'},
  {t:'项目与文件', d:'全部成果与版本', icon:'folder', route:'module.html?m=projects'},
  {t:'积分与账单', d:'消耗与套餐', icon:'coins', route:'module.html?m=billing'}
];
