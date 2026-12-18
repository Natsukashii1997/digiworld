import React from "react";
import { PageHeading } from "./components.jsx";
import "./pending-tool.css";

// 待定的五个新工具（常浩 2026-12-17 选定纳入，#181）：侧栏先开位置，点进来只看构想和状态，没有任何功能。
// 「分工」写和现有工具的边界；「候选参考」只是调研起点，没审过源码、没装机试过，不代表选定的依赖。
export const PENDING_DETAIL = {
  inspiration: {
    split: "个人收藏存有价值的内容；这里存设计，并拆出配色、字体、布局等设计语言。",
    refs: "Eagle（采集与图片管理）、Color Thief（配色提取）、VisBug（样式检查，仓库已归档）",
    note: "开工前先盘点资产仓库里已有的 Design 类型和逆向工程能做什么，能接着用的不另起一套。",
  },
  clipboard: {
    split: "随手记是主动记下的想法，提示词管长期复用的 Prompt；剪贴板只自动留复制历史，好内容一键转存过去。",
    refs: "Maccy（轻量、键盘操作）、PasteBar（分类与片段管理）、Paste（浏览体验）",
    note: "默认只存在本机，要能排除密码管理器等应用、设保留期限、暂停记录。",
  },
  organizer: {
    split: "磁盘清理处理没用的文件；这里整理有用的文件。",
    refs: "Hazel（目录监控与规则）、organize（开源规则引擎，MIT）",
    note: "AI 只出方案，执行交给确定的程序；第一版只碰你选定的目录，不删除、不覆盖，不碰 Git 项目和系统目录。",
  },
  overlay: {
    split: "随手记管笔记内容；这里只管窗口怎么显示。",
    refs: "BetterTouchTool（体验标杆）、AnyPiP、Glance、Apple ScreenCaptureKit",
    note: "悬浮显示和在悬浮窗里直接操作是两回事，先把实时镜像和一键回原应用做稳。",
  },
  // 2026-12-18 已立项（#183，PRD 定稿）：引擎已选定，只是还没实施，所以不用「还没立项」那套通用文案。
  selection: {
    decided: {
      status: "已立项，PRD 已定稿，尚未实施",
      line: "2026-12-18 立项：用开源应用 Easydict 原版做划词翻译和截图翻译，选中文字点浮出的按钮就译，不用快捷键；数码世界只做状态、用法速查和 AI 接入登记。",
      refLabel: "选定的引擎",
      refNote: "（PRD：docs/product/2026-12-18-AI划词助手-PRD.md）",
    },
    split: "超级剪贴板管复制历史；这里只处理眼下选中的文字。",
    refs: "Easydict（开源，GPL-3.0）",
    note: "只做翻译：划词点按钮翻译、选中自己写的中文点「替换」换成英文、选不中的字截图翻译；不做剪贴板翻译。",
  },
};

export function PendingToolPage({ id }) {
  const detail = PENDING_DETAIL[id];
  const decided = detail?.decided;
  return <>
    <PageHeading page={id} />
    <section className="pt-card" aria-labelledby="pt-status">
      <h2 id="pt-status" className="pt-status"><span className="pt-flag">待定</span>{decided ? decided.status : "还没立项，也还没开发"}</h2>
      <p className="pt-line">{decided ? decided.line : "2026-12-17 已选定纳入数码世界，侧栏先占好位置。做什么、先做哪一版、参考哪个项目，都还没定。"}</p>
      {detail && <dl className="pt-list">
        <dt>和现有工具的分工</dt><dd>{detail.split}</dd>
        <dt>{decided ? decided.refLabel : "候选参考"}</dt><dd>{detail.refs}<span className="pt-muted">{decided ? decided.refNote : "（未审源码、未装机试用，不代表选定）"}</span></dd>
        <dt>已想到的边界</dt><dd>{detail.note}</dd>
      </dl>}
    </section>
  </>;
}
