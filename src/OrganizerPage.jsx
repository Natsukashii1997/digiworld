import React, { useCallback, useEffect, useRef, useState } from "react";
import { Button, PageHeading } from "./components.jsx";
import { fmtTime } from "./cockpit-ui.jsx";
import { request } from "./api.js";
import { cancelJob, waitJob } from "./tool-job.js";
import { useHandoff } from "./handoff.js";
import "./new-tools.css";

// AI 文件整理器（#199）：选文件夹 → 看清会发出去什么 → AI 出方案 → 逐条确认 → 程序执行 → 可撤销。
export const EXECUTOR = { claude: "Claude", codex: "Codex" };
const SKIPPED = [["hidden", "隐藏文件"], ["secret", "密钥或密码类文件"], ["unfinished", "没下载完的文件"], ["special", "快捷方式等特殊文件"], ["over", "超出一次 200 个上限的文件"]];
export const skippedText = skipped => SKIPPED.filter(([key]) => skipped[key]).map(([key, label]) => `${label} ${skipped[key]} 个`).join("，");
export const byText = by => by ? `${by.name} · ${by.access} · ${by.model}` : "";
const where = (folder, name) => folder ? `${folder} / ${name}` : name;

export function ScanList({ scan, off, toggle, busy }) {
  return <div className="nt-scroll"><table className="nt-table">
    <thead><tr><th className="nt-check"><span className="sr-only">发送</span></th><th>文件名</th><th>会发出去的开头文字</th></tr></thead>
    <tbody>{scan.files.map(file => <tr key={file.id} className={off.has(file.id) ? "is-off" : ""}>
      <td className="nt-check"><input type="checkbox" checked={!off.has(file.id)} disabled={busy} onChange={() => toggle(file.id)} aria-label={`把 ${file.name} 发给 AI`} /></td>
      <td>{file.name}</td><td>{file.excerpt || "只发文件名"}</td>
    </tr>)}</tbody>
  </table></div>;
}

export function PlanTable({ items, edit, busy }) {
  const changing = items.filter(item => item.changed), staying = items.length - changing.length;
  return <>
    {changing.length ? <div className="nt-scroll"><table className="nt-table">
      <thead><tr><th className="nt-check"><span className="sr-only">执行</span></th><th>原来的名字</th><th className="nt-folder">放进文件夹</th><th>新名字</th><th>为什么</th></tr></thead>
      <tbody>{changing.map(item => <tr key={item.id} className={item.off ? "is-off" : ""}>
        <td className="nt-check"><input type="checkbox" checked={!item.off} disabled={busy} onChange={() => edit(item.id, { off: !item.off })} aria-label={`执行 ${item.from} 这一条`} /></td>
        <td>{item.from}</td>
        <td><input className="nt-input" value={item.folder} disabled={busy || item.off} placeholder="留在原处" aria-label={`${item.from} 放进的文件夹`} onChange={e => edit(item.id, { folder: e.target.value })} /></td>
        <td><input className="nt-input" value={item.name} disabled={busy || item.off} aria-label={`${item.from} 的新名字`} onChange={e => edit(item.id, { name: e.target.value })} /></td>
        <td>{item.reason}</td>
      </tr>)}</tbody>
    </table></div> : <p className="nt-line">AI 觉得都不用动。</p>}
    {staying > 0 && changing.length > 0 && <p className="nt-line">另外 {staying} 个保持不动。</p>}
  </>;
}

export function RunRow({ run, busy, onUndo }) {
  const still = run.steps.filter(step => step.state === "skipped").length;
  return <li className="nt-row">
    <span>
      <span className="nt-name">{run.folder}</span>
      <span className="nt-meta">{fmtTime(run.at)} · {run.undoneAt ? "已撤销" : `动了 ${run.moved} 个文件`}{still > 0 && ` · ${still} 个没动`}{run.unsure > 0 && ` · ${run.unsure} 个结果不明，点撤销会再找一次`} · 方案来自 {byText(run.by)}</span>
      <details><summary className="nt-meta">看明细</summary><ul className="nt-steps">{run.steps.map((step, i) => <li key={i}>{step.from} → {where(step.folder, step.name)}{step.state === "undone" && "（已放回）"}{step.error && `（${step.error}）`}</li>)}</ul></details>
    </span>
    <span className="nt-tools">{run.canUndo && <Button secondary disabled={busy} onClick={() => onUndo(run.id)}>撤销</Button>}</span>
  </li>;
}

export function OrganizerPage({ navigate }) {
  const [status, setStatus] = useState(null), [folder, setFolder] = useState(""), [scan, setScan] = useState(null), [off, setOff] = useState(new Set());
  const [plan, setPlan] = useState(null), [busy, setBusy] = useState(""), [job, setJob] = useState(null), [note, setNote] = useState(null);
  const live = useRef(true);
  const load = useCallback(async () => {
    try { const value = await request("/organizer"); if (live.current) setStatus(value); }
    catch (error) { if (live.current) setNote({ tone: "error", text: error.message }); }
  }, []);
  useEffect(() => { live.current = true; void load(); return () => { live.current = false; }; }, [load]);
  const run = async (name, work) => {
    if (busy) return;
    setBusy(name); setNote(null);
    try { await work(); } catch (error) { if (live.current) setNote({ tone: "error", text: error.message }); }
    finally { if (live.current) { setBusy(""); setJob(null); } }
  };
  const read = async path => {
    setPlan(null); setScan(null);
    const value = await request("/organizer/scan", { folder: path });
    if (live.current) { setFolder(value.folder); setOff(new Set()); setScan(value); }
  };
  const choose = () => run("choose", async () => {
    const picked = await waitJob("organizer", await request("/organizer/choose", {}), { alive: () => live.current });
    if (picked?.folder) await read(picked.folder);
  });
  // 工具轮盘带着文件夹过来的（#240）：读好清单，停在「会发给 AI 的内容」等人点头
  useHandoff("organizer", detail => { if (typeof detail.folder === "string") void run("scan", () => read(detail.folder)); });
  const chosen = scan ? scan.files.filter(file => !off.has(file.id)) : [];
  const ask = () => run("plan", async () => {
    // 带上页面写明的执行方：别处换过就先停下，更新这一页，让人看清楚再点
    const started = await request("/organizer/plan", { scan: scan.id, executor: status?.executor, files: chosen.map(file => file.id) }).catch(async error => { await load(); throw error; });
    if (live.current) setJob(started);
    const value = await waitJob("organizer", started, { alive: () => live.current });
    if (value) setPlan(value);
  });
  const active = plan ? plan.items.filter(item => item.changed && !item.off) : [];
  const apply = () => run("apply", async () => {
    const done = await request("/organizer/apply", { plan: plan.id, items: active.map(({ id, folder: into, name }) => ({ id, folder: into.trim(), name: name.trim() })) });
    if (!live.current) return;
    const failed = done.steps.length - done.moved - done.unsure;
    setPlan(null); setScan(null);
    setNote({ tone: "success", text: `整理好了 ${done.moved} 个文件${failed ? `，${failed} 个没动，原因看下面的明细` : ""}${done.unsure ? `，${done.unsure} 个结果不明` : ""}。不满意可以在「整理记录」里撤销。` });
    await load();
  });
  const undo = id => run("undo", async () => {
    const done = await request("/organizer/undo", { run: id });
    if (live.current) setNote({ tone: "success", text: done.canUndo ? `放回了 ${done.undone} 个，还有 ${done.moved + done.unsure} 个放不回去，原因看明细。` : `已撤销，${done.undone} 个文件回到原名原位。` });
    await load();
  });
  const who = EXECUTOR[status?.executor] || "AI";
  return <>
    <PageHeading page="organizer" />
    <section className="nt-card" aria-labelledby="or-pick">
      <h2 id="or-pick" className="nt-h">选一个文件夹</h2>
      {status && !status.available && <p className="nt-alert" role="status">这个环境没有打开文件整理，请用正式的数码世界。</p>}
      <form className="nt-form" onSubmit={event => { event.preventDefault(); void run("scan", () => read(folder.trim())); }}>
        <input className="nt-input" type="text" autoCorrect="off" autoCapitalize="off" spellCheck={false} aria-label="文件夹路径" placeholder="点「选文件夹」，或粘贴文件夹路径" value={folder} disabled={!!busy} onChange={e => { setFolder(e.target.value); setScan(null); setPlan(null); }} />
        <Button type="button" disabled={!!busy || !status?.available} onClick={choose}>{busy === "choose" ? "等你在窗口里选…" : "选文件夹"}</Button>
        <Button secondary type="submit" disabled={!!busy || !status?.available || !folder.trim()}>{busy === "scan" ? "正在读取…" : "读取"}</Button>
      </form>
      {note && <p className="nt-alert" role={note.tone === "error" ? "alert" : "status"}>{note.text}</p>}
      <p className="nt-note">只整理这一层的文件，不进子文件夹。Git 项目、系统目录、隐藏文件和密钥类文件不碰也不发。不删除、不覆盖，每次都能撤销。</p>
    </section>
    {scan && !plan && <section className="nt-card" aria-labelledby="or-send">
      <h2 id="or-send" className="nt-h">会发给 {who} 的内容</h2>
      {scan.files.length ? <>
        <p className="nt-line">文件夹：<strong>{scan.folder}</strong></p>
        <p className="nt-line">{chosen.length} 个文件的名字、大小、日期和下面这些开头文字会发给 {who}，还有这个文件夹的名字「{scan.folder.split("/").pop()}」{scan.folders.length > 0 && `和子文件夹的名字：${scan.folders.slice(0, 100).join("、")}`}。不想发的文件去掉勾。{skippedText(scan.skipped) && `已跳过：${skippedText(scan.skipped)}。`}</p>
        <ScanList scan={scan} off={off} busy={!!busy} toggle={id => setOff(prev => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next; })} />
        <div className="nt-actions">
          <Button disabled={!!busy || !chosen.length} onClick={ask}>{busy === "plan" ? `${who} 正在看…` : `让 ${who} 出方案`}</Button>
          {job && <Button secondary onClick={() => void cancelJob("organizer", job.id).catch(() => {})}>取消</Button>}
          <button type="button" className="nt-tool" onClick={() => navigate("settings")}>换成 {status?.executor === "claude" ? "Codex" : "Claude"}，去设置 → AI 接入</button>
        </div>
      </> : <p className="nt-line">这一层没有可以整理的文件。{skippedText(scan.skipped) && `已跳过：${skippedText(scan.skipped)}。`}</p>}
    </section>}
    {plan && <section className="nt-card" aria-labelledby="or-plan">
      <h2 id="or-plan" className="nt-h">方案</h2>
      <p className="nt-line">文件夹：<strong>{plan.folder}</strong></p>
      <p className="nt-line">来自 {byText(plan.by)} · {fmtTime(plan.by.at)}。名字和文件夹都能改，不要的去掉勾；点「执行」之前不动任何文件。</p>
      <PlanTable items={plan.items} busy={!!busy} edit={(id, patch) => setPlan(prev => ({ ...prev, items: prev.items.map(item => item.id === id ? { ...item, ...patch } : item) }))} />
      <div className="nt-actions">
        <Button disabled={!!busy || !active.length} onClick={apply}>{busy === "apply" ? "正在整理…" : `执行 ${active.length} 条`}</Button>
        <Button secondary disabled={!!busy} onClick={() => setPlan(null)}>不要这份，回到文件清单</Button>
      </div>
    </section>}
    <section className="nt-card" aria-labelledby="or-runs">
      <h2 id="or-runs" className="nt-h">整理记录</h2>
      {status?.runs?.length ? <ul className="nt-list">{status.runs.map(one => <RunRow key={one.id} run={one} busy={!!busy} onUndo={undo} />)}</ul> : <p className="nt-line">{status ? "还没整理过。" : "正在读取…"}</p>}
    </section>
  </>;
}
