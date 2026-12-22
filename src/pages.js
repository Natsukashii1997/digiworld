// 页面注册表；导航、页头和搜索共用此顺序，编号按此顺序连续排（提示词、磁盘清理 12-17 加在末尾；工具集下的编号见 TOOLSET_CODES）。
// 常浩 2026-11-07（信息驾驶舱 v2.0，#74）：侧栏分「体系·只读」（世界总览、项目空间、Agent、规则）与
// 「我的素材·可写」（资产仓库、个人收藏、随手记、逆向工程）两组，设置沉底；自建 Skill 页还没设计，暂不进侧栏。
// Agent、规则两页的 group 记为「系统」只为兼容旧分组元数据（GROUPS / LAYERS 不再驱动侧栏）。
//
// 常浩 2026-12-17 改定位为「小工具合集」：「先从数码世界开始，只保留最新定位的结构，变成工具集的概念，
// 该藏起来的藏起来，该接进来的接进来。注意不要直接删除」。台面上只留随手记、个人收藏、提示词、磁盘清理和设置；
// 其余页面的代码、接口和数据都保留（以后可能迁往 Personal AI OS），只是不进导航、首页和搜索。
// 恢复办法：把 LAYOUT 改成 "cockpit"，导航、首页、搜索回到 12-17 之前的信息驾驶舱；
// 只想放回某一页，把它的 id 从 TOOLSET_HIDDEN 里删掉，再加进 TOOLSET_NAV。
export const LAYOUT = "toolset";
export const MATURITY = {ready: "可用", partial: "部分可用", draft: "草稿", planned: "规划中", pending: "待定"};
export const PAGES = [
  {
    "id": "home",
    "group": "今日",
    "code": "00",
    "label": "世界总览",
    "title": "世界总览",
    "eyebrow": "TODAY · BASE",
    "maturity": "ready",
    "lead": "资产、收藏与随手记录，常用内容从这里进入。"
  },
  {
    "id": "projects",
    "group": "目标",
    "code": "01",
    "label": "项目空间",
    "title": "项目空间",
    "eyebrow": "PROJECTS",
    "maturity": "ready",
    "lead": "挑一个存档接着干，或从库里开新档。",
    "stage": "识别 · 对齐 · 交接"
  },
  {
    "id": "agents",
    "group": "系统",
    "code": "02",
    "label": "Agent",
    "title": "Agent",
    "eyebrow": "AGENTS",
    "maturity": "ready",
    "lead": "4 个 Agent 的指令、模型、Skill 与运行状态。",
    "stage": "只读"
  },
  {
    "id": "rules",
    "group": "系统",
    "code": "03",
    "label": "规则",
    "title": "规则",
    "eyebrow": "RULES",
    "maturity": "ready",
    "lead": "偏好、落地、全局坑、机器守护、项目规则与冲突，分六层看。",
    "stage": "只读"
  },
  {
    "id": "assets",
    "group": "资产",
    "code": "04",
    "label": "资产仓库",
    "title": "资产仓库",
    "eyebrow": "ASSET LIBRARY",
    "maturity": "ready",
    "lead": "Prompt、Design、Skill 在这里收录与迭代；按分类找，复制后交给任意 Agent。",
    "stage": "收集 · 迭代 · 交付"
  },
  {
    "id": "learning",
    "group": "资产",
    "code": "05",
    "label": "个人收藏",
    "title": "个人收藏",
    "eyebrow": "COLLECTION",
    "maturity": "partial",
    "lead": "把刷到的好帖子摊在桌上，随手分组。",
    "stage": "收录 · 整理"
  },
  {
    "id": "notes",
    "group": "生活",
    "code": "06",
    "label": "随手记",
    "title": "随手记",
    "eyebrow": "QUICK NOTES",
    "maturity": "ready",
    "lead": "先把念头记下来；值得反复用的，炼入焚决。",
    "stage": "捕捉"
  },
  {
    "id": "references",
    "group": "资产",
    "code": "07",
    "label": "逆向工程",
    "title": "逆向工程",
    "eyebrow": "REVERSE ENGINEERING",
    "maturity": "ready",
    "lead": "投入一件好东西，拿到能直接交给 AI 复刻的任务包。",
    "stage": "投入 · 取证 · 复刻任务包"
  },
  {
    "id": "settings",
    "group": "系统",
    "code": "08",
    "label": "设置",
    "title": "设置",
    "eyebrow": "SETTINGS",
    "maturity": "partial",
    "lead": "所有设置与授权都在这里；开启前先预览。",
    "stage": "数据 · 模型"
  },
  {
    "id": "prompts",
    "group": "资产",
    "code": "09",
    "label": "提示词",
    "title": "提示词",
    "eyebrow": "PROMPTS",
    "maturity": "ready",
    "lead": "常用的 Prompt 收在这里，复制后交给任意 Agent。",
    "stage": "收集 · 迭代 · 复制",
    "partOf": "assets"
  },
  {
    "id": "diskslim",
    "group": "生活",
    "code": "10",
    "label": "磁盘清理",
    "title": "磁盘清理",
    "eyebrow": "DISK SLIM",
    "maturity": "ready",
    "lead": "看剩余空间，打开磁盘瘦身去清理。",
    "stage": "只读状态 · 入口"
  },
  // 常浩 2026-12-17 选定再纳入的五个新工具（#181）：侧栏先开位置、标「待定」，点进去是占位页；尚未立项、未开发。
  {
    "id": "inspiration",
    "group": "资产",
    "code": "11",
    "label": "设计灵感采集器",
    "title": "设计灵感采集器",
    "eyebrow": "DESIGN INSPIRATION",
    "maturity": "ready",
    "lead": "贴一个网址，拆出配色、字体和间距，存成 AI 能用的参考。",
    "stage": "公开网页 · 存进 Design 资产"
  },
  {
    "id": "clipboard",
    "group": "生活",
    "code": "12",
    "label": "超级剪贴板",
    "title": "超级剪贴板",
    "eyebrow": "CLIPBOARD",
    "maturity": "ready",
    "lead": "复制过的文字、图片、代码和链接都留着，随时搜出来再粘贴。",
    "stage": "桌面应用 · 只存本机"
  },
  {
    "id": "organizer",
    "group": "生活",
    "code": "13",
    "label": "AI 文件整理器",
    "title": "AI 文件整理器",
    "eyebrow": "FILE ORGANIZER",
    "maturity": "ready",
    "lead": "让 AI 看懂文件、给出改名和归档方案，确认后再动手。",
    "stage": "AI 出方案 · 确认后执行 · 可撤销"
  },
  {
    "id": "overlay",
    "group": "生活",
    "code": "14",
    "label": "万物悬浮窗",
    "title": "万物悬浮窗",
    "eyebrow": "FLOATING WINDOWS",
    "maturity": "ready",
    "lead": "把窗口、屏幕区域或图片悬浮在最上层，跨应用一直看得见。",
    "stage": "桌面应用 · 只显示画面"
  },
  {
    "id": "selection",
    "group": "生活",
    "code": "15",
    "label": "AI 划词助手",
    "title": "AI 划词助手",
    "eyebrow": "SELECTION ASSISTANT",
    "maturity": "ready",
    "lead": "选中文字点一下就翻译，输入框里的中文一键换成英文。",
    "stage": "桌面应用 · Apple 翻译（本机）"
  }
];
// 信息驾驶舱（2026-11-07 至 12-17）的侧栏；LAYOUT 为 "cockpit" 时使用。
export const NAV_COCKPIT = [
  {heading: "体系·只读", items: ["home", "projects", "agents", "rules"]},
  {heading: "我的素材·可写", items: ["assets", "learning", "notes", "references"]},
  {items: ["settings"], end: true},
];
// 小工具合集（12-17）：四个工具按常浩给的顺序，设置沉底；世界总览（首页）由左上角标志进入，不占导航。
// 2026-12-17 常浩选定再纳入五个新工具（#181）：另起一组「新工具·待定」，按常浩给的编号排；上面四个工具和设置不动。
// 2026-12-18 AI 划词助手立项并接入（#183、#185），不再待定；组名去掉「·待定」，还没立项的四个各自带「待定」标记。
// 2026-12-21 超级剪贴板接入（#195），待定的剩三个。
// 2026-12-22 万物悬浮窗、设计灵感采集器、AI 文件整理器一起接入（#199），没有待定的了；以后再加新工具仍先进 PENDING_TOOLS。
export const NEW_TOOLS = ["inspiration", "clipboard", "organizer", "overlay", "selection"];
export const PENDING_TOOLS = [];
export const TOOLSET_NAV = [
  {heading: "小工具", items: ["notes", "learning", "prompts", "diskslim"]},
  {heading: "新工具", items: NEW_TOOLS},
  {items: ["settings"], end: true},
];
// 隐藏的页面：不进导航、首页和搜索；直接输入地址（如 #projects）仍能打开，代码和接口照常。
// 资产仓库整页隐藏，其中的 Prompt 由「提示词」页单独呈现；Design、Skill、焚决、工作流、规则模板的数据都不动。
export const TOOLSET_HIDDEN = ["projects", "agents", "rules", "assets", "references"];
const COCKPIT_HIDDEN = ["prompts", "diskslim", ...NEW_TOOLS];
// 工具集下页头编号按台面上的顺序重排；隐藏页保留原编号。待定的五个新工具接在设置之后编 06–10，设置的 05 不变。
const TOOLSET_CODES = {home: "00", notes: "01", learning: "02", prompts: "03", diskslim: "04", settings: "05",
  inspiration: "06", clipboard: "07", organizer: "08", overlay: "09", selection: "10"};
export const toolset = (layout = LAYOUT) => layout === "toolset";
export const NAV = toolset() ? TOOLSET_NAV : NAV_COCKPIT;
export const HIDDEN_PAGES = toolset() ? TOOLSET_HIDDEN : COCKPIT_HIDDEN;
export const isHidden = id => HIDDEN_PAGES.includes(id);
// 页面元数据按当前布局给出：工具集下编号按台面顺序。首页名称、版式不变（常浩 12-17：「首页基本不改……不要改我的首页形式」）。
export function page(id, layout = LAYOUT) {
  const base = PAGES.find(p => p.id === id);
  if (!base || !toolset(layout)) return base;
  return {...base, code: TOOLSET_CODES[id] || base.code};
}
// 台面上能被导航与搜索「跳转」找到的页面（含首页）。
export const visiblePages = (layout = LAYOUT) =>
  PAGES.filter(p => !(toolset(layout) ? TOOLSET_HIDDEN : COCKPIT_HIDDEN).includes(p.id)).map(p => page(p.id, layout))
    .sort((a, b) => a.code.localeCompare(b.code));
export const GROUPS = ["今日", "资产", "目标", "生活", "系统"];
// 焚决仍属于资产仓库；撤下的独立页面与未知地址一律回世界总览。
// 工具集下资产仓库隐藏：焚决旧链接改落到「提示词」页（卷详情抽屉照常打开）。
export function resolveRoute(id, layout = LAYOUT) {
 if (id === "scrolls") return toolset(layout) ? {route:"prompts",anchor:null} : {route:"assets",anchor:null,filter:"Prompt"}; // #93 焚决页签已去掉，旧链接落到 Prompt
 return {route:PAGES.find(p => p.id === id)?.id || "home",anchor:null};
}
export const LAYERS = [
 {id:"资产",zone:"work",en:"ASSETS",question:"我有什么",pages:["assets","learning","references","inspiration"]},
 {id:"目标",zone:"work",en:"TARGETS",question:"在哪里继续",pages:["projects"]},
 {id:"生活",zone:"life",en:"LIFE",question:"随手记录",pages:["notes","diskslim","clipboard","organizer","overlay","selection"]},
];
