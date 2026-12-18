import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Copy, Languages, Link, RefreshCw, SquareArrowRight, Volume2 } from "lucide-react";
import { request } from "./api.js";
import { Button, PageHeading, SourceReadError } from "./components.jsx";
import { fmtTime } from "./cockpit-ui.jsx";
import { latestOnly } from "./DiskSlim.jsx";
import "./selection-assistant.css";

// AI 划词助手（#185，PRD docs/product/2026-12-18-AI划词助手-PRD.md，常浩 12-18 定稿）。
// 划词、截图翻译由开源应用 Easydict 完成；数码世界只看它装没装、给用法速查、权限入口和「试一下」，不调用 AI、不经手翻译文字。
// 交互不用快捷键（常浩：「我不要快捷键，我就是划词，划到了就点击按钮可以翻译」），速查里只写怎么点。
// 替换按钮（上游 EZReplaceTextButton，图标 arrow.forward.square，悬停提示「使用译文替换」）紧挨在链接图标右边，
// 右侧还可能跟 Markdown 切换、添加到 Anki；划词时 Easydict 识别到当前是输入框才显示（上游 QueryService 的 showReplaceButton = isSelectedTextEditable）。
// 设置项名称取自 Easydict 2.30.0 的中文界面文案；上游代码里只有「隐藏主窗口」且「点击才查询」同时成立时，鼠标划过图标才不查。
export const STEPS = [
  { id: "read", title: "看不懂的外文", how: ["选中文字", "旁边浮出 Easydict 小图标", "点一下，弹出中文"] },
  { id: "reply", title: "中文要发成英文", how: ["在输入框里选中自己写的中文", "点浮出的图标", "在想用的译文下方，点链接图标右边的方框右箭头，原地替换成英文"] },
  { id: "shot", title: "选不中的字（图片、视频画面、禁止复制的网页）", how: ["点屏幕顶部菜单栏的 Easydict 图标", "选「截图翻译」", "框住那块区域，弹出中文"] },
];
export const CLICK_ONLY = ["关掉「启用主窗口」", "打开「点击划词查询图标时才查询（需隐藏主窗口）」"];

// 示意图：只画位置关系，不仿 Easydict 的界面和图标。
function Figure({ id }) {
  if (id === "read") return <figure className="sa-fig" aria-label="示意：选中文字后旁边浮出小图标">
    <p className="sa-fig-text">The quick <mark>brown fox jumps</mark><span className="sa-fig-pop"><Languages size={12} aria-hidden="true" /></span> over</p>
    <figcaption>选中后浮出的小图标</figcaption>
  </figure>;
  if (id === "reply") return <figure className="sa-fig" aria-label="示意：译文下方链接图标右边的使用译文替换图标">
    <div className="sa-fig-win">
      <span className="sa-fig-src">今晚七点开会</span>
      <span className="sa-fig-out">The meeting is at 7 pm tonight.</span>
      <span className="sa-fig-row">
        <span className="sa-fig-dim"><Volume2 size={12} aria-hidden="true" /></span>
        <span className="sa-fig-dim"><Copy size={12} aria-hidden="true" /></span>
        <span className="sa-fig-dim"><Link size={12} aria-hidden="true" /></span>
        <span className="sa-fig-btn" title="使用译文替换"><SquareArrowRight size={12} aria-hidden="true" /></span>
      </span>
    </div>
    <figcaption>链接图标右边的方框右箭头；划词时识别到输入框才出现</figcaption>
  </figure>;
  return <figure className="sa-fig" aria-label="示意：菜单栏 Easydict 图标里的截图翻译">
    <div className="sa-fig-bar"><span className="sa-fig-pop on"><Languages size={12} aria-hidden="true" /></span><span className="sa-fig-dim">Wi-Fi</span><span className="sa-fig-dim">12:00</span></div>
    <ul className="sa-fig-menu"><li>输入翻译</li><li className="on">截图翻译</li><li>划词翻译</li></ul>
    <figcaption>屏幕右上角菜单栏</figcaption>
  </figure>;
}
// macOS 系统设置的公开链接：辅助功能管划词取字和「使用译文替换」，屏幕录制管截图翻译。
export const PERMISSIONS = [
  { id: "ax", name: "辅助功能", use: "划词取字、「使用译文替换」写回输入框", href: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility" },
  { id: "screen", name: "屏幕录制", use: "截图翻译", href: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture" },
];
const RELEASES = "https://github.com/tisfeng/Easydict/releases";

export function statusLine(data) {
  if (!data) return "";
  if (data.state === "unconfigured") return "本服务没有配置读取本机应用，看不到 Easydict 的状态。";
  if (data.state === "unknown") return `无法核实 ${data.path || "Easydict.app"} 是不是 Easydict（读不到身份或没有权限），先当作状态未知。`;
  if (!data.installed) return "这台电脑上还没装 Easydict（应用程序或个人应用程序文件夹里都没有）。";
  const version = data.version ? `Easydict ${data.version}` : "Easydict（版本号读不到）";
  const running = data.running === true ? "正在运行" : data.running === false ? "没在运行，划词前先打开它" : "运行状态读不到";
  return `${version} · ${running}`;
}

function useSelection() {
  const [read, setRead] = useState({ data: null, error: "", busy: true });
  const live = useRef(true);
  const order = useRef(null);
  if (!order.current) order.current = latestOnly();
  const load = useCallback(async () => {
    const token = order.current.begin();
    const current = () => live.current && order.current.isLatest(token);
    setRead(prev => ({ ...prev, busy: true }));
    try {
      const data = await request("/selection-assistant");
      if (current()) setRead({ data, error: "", busy: false });
    } catch (error) {
      if (current()) setRead(prev => ({ ...prev, error: error.message || "读取失败", busy: false }));
    }
  }, []);
  useEffect(() => {
    live.current = true;
    void load();
    // 装完回到这一页（窗口回到前台）时再读一次，不定时轮询。
    const onFocus = () => { if (document.visibilityState === "visible") void load(); };
    window.addEventListener("focus", onFocus);
    return () => { live.current = false; window.removeEventListener("focus", onFocus); };
  }, [load]);
  return { ...read, reload: load };
}

export function SelectionView({ read }) {
  const { data, error } = read;
  const ok = data?.installed === true;
  return <>
    <section className={"sa-card" + (ok ? " ok" : " unknown")} aria-labelledby="sa-status-title">
      <h2 id="sa-status-title" className="sa-h">Easydict</h2>
      <SourceReadError title="Easydict 状态" error={error} retained={!!data} onRetry={read.reload} />
      {!data && !error && <p className="sa-meta" role="status">正在读取 Easydict 状态…</p>}
      {data && <p className="sa-status" role="status">{statusLine(data)}</p>}
      {data && ok && <div className="sa-actions">
        <a className="button" href={data.tryUrl} rel="noopener">试一下 <ArrowUpRight size={14} aria-hidden="true" /></a>
        <span className="sa-meta">让 Easydict 弹窗翻译「Hello world」，弹出来就是通的。</span>
      </div>}
      {data && !ok && (data.state === "missing" || data.state === "unknown") && <div className="sa-install">
        <p className="sa-meta">在终端里装（Homebrew），或到 GitHub 下载安装包：</p>
        <code className="sa-cmd mono">{data.install}</code>
        <a className="sa-link" href={RELEASES} target="_blank" rel="noopener noreferrer">Easydict 发布页 <ArrowUpRight size={14} aria-hidden="true" /></a>
      </div>}
      {data && <p className="sa-meta">读取于 <time className="mono" dateTime={data.at}>{fmtTime(data.at)}</time></p>}
    </section>
    <section className="sa-card" aria-labelledby="sa-how-title">
      <h2 id="sa-how-title" className="sa-h">怎么用</h2>
      <ol className="sa-steps">
        {STEPS.map(step => <li key={step.id}>
          <div className="sa-step-text">
            <b>{step.title}</b>
            <span className="sa-how">{step.how.map((part, i) => <React.Fragment key={i}>{i > 0 && <i aria-hidden="true">→</i>}<span>{part}</span></React.Fragment>)}</span>
          </div>
          <Figure id={step.id} />
        </li>)}
      </ol>
      <p className="sa-note">划词时，Easydict 识别到当前是输入框，才会显示替换图标。网页输入框也可以试；普通网页正文和只读聊天记录通常不能原地替换。鼠标停在图标上会显示「使用译文替换」。</p>
      <p className="sa-note">不用记快捷键。要「点一下才查、鼠标划过不查」，在 Easydict 设置里{CLICK_ONLY.join("，再")}；只开后一项不够，主窗口开着时划过图标照样会查。</p>
    </section>
    <section className="sa-card" aria-labelledby="sa-perm-title">
      <h2 id="sa-perm-title" className="sa-h">系统权限</h2>
      <ul className="sa-perms">
        {PERMISSIONS.map(p => <li key={p.id}>
          <b>{p.name}</b><span>{p.use}</span>
          <a className="sa-link" href={p.href} rel="noopener">打开系统设置 <ArrowUpRight size={14} aria-hidden="true" /></a>
        </li>)}
      </ul>
      <p className="sa-note">数码世界读不到别的应用有没有拿到权限。划词或截图突然不灵（常见于重装、升级之后），在这两处把 Easydict 关掉再打开。</p>
    </section>
    <section className="sa-card" aria-labelledby="sa-ai-title">
      <h2 id="sa-ai-title" className="sa-h">谁在翻译</h2>
      <ul className="sa-facts">
        <li>翻译由 Easydict 里启用的服务完成，在 Easydict「设置 → 服务」切换，结果卡片上写着是哪家译的。DeepL、Google、Bing 等在线服务和本机 Claude Code、Codex 命令行会把文字发出去；Apple 翻译要 macOS 15 以上、打开离线选项并下好语言包，才在本机完成。</li>
        <li>截图识字默认用本机的 Apple Vision；在 Easydict「设置 → 截图」开了有道回退且本机识字失败触发回退时，或换成支持图片的在线模型时，截图会发出去。</li>
        <li>Easydict 默认在自己的日志目录留最近 10 张诊断截图，和「历史记录」开关无关；截过敏感内容可以去那里清掉。</li>
        <li>数码世界只读 Easydict 装没装、版本、在不在运行，不经手、不保存翻译文字和截图。</li>
      </ul>
    </section>
  </>;
}

export function SelectionAssistantPage() {
  const read = useSelection();
  return <>
    <PageHeading page="selection" action={
      <Button secondary disabled={read.busy} onClick={read.reload}><RefreshCw size={16} />{read.busy ? "正在读取…" : "重新读取"}</Button>
    } />
    <SelectionView read={read} />
  </>;
}
