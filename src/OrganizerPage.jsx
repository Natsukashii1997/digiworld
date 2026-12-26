import React, { useCallback, useEffect, useRef, useState } from "react";
import { Button, PageHeading } from "./components.jsx";
import { fmtTime } from "./cockpit-ui.jsx";
import { OpenDiskSlim } from "./DiskSlim.jsx";
import { request } from "./api.js";
import { cancelJob, waitJob } from "./tool-job.js";
import { useHandoff } from "./handoff.js";
import { EXECUTOR, groupItems, groupSteps, isActive, nameOf, skippedText, startItems, TAG_LOOK } from "./organizer-groups.js";
import "./new-tools.css";

// AI 文件整理器（#199）：选文件夹 → 看清会发出去什么 → AI 出方案 → 逐条确认 → 程序执行 → 可撤销。轮盘上点一下就整理到底（#258），这一页看结果；想先看方案再动的，也在这里。
// 「下载」长期管（#253）：照固定的分类表归，按组确认，打访达颜色标签；别的文件夹还是逐条看。
export { skippedText };
export const byText = by => by ? `${by.name} · ${by.access} · ${by.model}` : "";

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

export const Tags = ({ tags }) => tags?.length ? <span className="nt-tags">{tags.map(tag => <i key={tag} className={`nt-tag is-${TAG_LOOK[tag]?.[0]}`}>{TAG_LOOK[tag]?.[1] || tag}</i>)}</span> : null;

/** 「下载」发送前看的：哪些不用问 AI，哪些会发出去，哪些先不动。 */
export function DownloadsBrief({ scan, off, who, busy, toggle, toggleAll, examples = true, setExamples }) {
  const picked = scan.files.filter(file => !off.has(file.id)), shots = picked.filter(file => file.shot), clear = picked.filter(file => file.clear), sent = scan.files.filter(file => !file.shot && !file.clear);
  const asked = sent.filter(file => !off.has(file.id)), held = hold => scan.files.filter(file => file.hold === hold), recent = held("recent"), left = held("left");
  const more = (list, label) => list.length > 0 && <label className="nt-pick"><input type="checkbox" checked={list.every(file => !off.has(file.id))} disabled={busy} onChange={event => toggleAll(list.map(file => file.id), event.target.checked)} />{label}</label>;
  const unpicked = new Set(scan.files.filter(file => off.has(file.id)).map(file => file.name)), past = (scan.examples || []).filter(one => !unpicked.has(one.name));
  return <>
    <ul className="nt-facts-list">
      <li><strong>{asked.length}</strong> 个发给 {who} 归类：名字、大小、日期和开头最多 300 字（图片先在这台电脑上认出里面的字，图片不发）。分类表也一起发。</li>
      {shots.length > 0 && <li><strong>{shots.length}</strong> 个截屏直接进「截屏」文件夹，不发。</li>}
      {clear.length > 0 && <li><strong>{clear.length}</strong> 个是旧版或一模一样的，标灰留在「下载」，不发。</li>}
      {scan.waiting > 0 && <li>另有 {scan.waiting} 个以前标了灰的还没清，这次不看。</li>}
    </ul>
    {more(recent, `最近 7 天下载的 ${recent.length} 个也一起整理`)}
    {more(left, `上次留在原处的 ${left.length} 个再看一遍`)}
    {past.length > 0 && <label className="nt-pick"><input type="checkbox" checked={examples} disabled={busy} onChange={event => setExamples(event.target.checked)} />把你以前改过的 {past.length} 条归类当例子一起发（文件名和去处）</label>}
    {past.length > 0 && examples && <details className="nt-more"><summary>看是哪 {past.length} 条</summary><ul className="nt-steps">{past.map(one => <li key={one.name}>{one.name} → {one.folder}</li>)}</ul></details>}
    {sent.length > 0 && <details className="nt-more"><summary>看每个文件会发什么，不想发的去掉勾</summary><ScanList scan={{ files: sent }} off={off} busy={busy} toggle={toggle} /></details>}
  </>;
}

/** 「下载」的方案：按去处分组，整组勾，点开能改单个。 */
export function PlanGroups({ items, folders, edit, busy }) {
  return <div className="nt-groups">
    <datalist id="or-folders">{folders.map(name => <option key={name} value={name} />)}</datalist>
    {groupItems(items).map(group => {
      const on = group.items.filter(item => !item.off).length, fixed = group.kind === "none", ids = group.items.map(item => item.id);
      return <div key={group.key} className="nt-group">
        {fixed ? <span /> : <input type="checkbox" checked={on === group.items.length} ref={node => { if (node) node.indeterminate = on > 0 && on < group.items.length; }} disabled={busy} onChange={() => edit(ids, { off: on === group.items.length })} aria-label={`整组执行：${group.title}`} />}
        <details>
          <summary><span className="nt-group-name">{group.title}</span><span className="nt-meta">{on < group.items.length && !fixed ? `勾了 ${on} / ${group.items.length} 个` : `${group.items.length} 个`}{group.hint && ` · ${group.hint}`}</span></summary>
          <div className="nt-scroll"><table className="nt-table">
            <thead><tr>{!fixed && <th className="nt-check"><span className="sr-only">执行</span></th>}<th>文件</th><th className="nt-folder">放进文件夹</th><th>名字</th><th className="nt-why">为什么</th></tr></thead>
            <tbody>{group.items.map(item => <tr key={item.id} className={item.off ? "is-off" : ""}>
              {!fixed && <td className="nt-check"><input type="checkbox" checked={!item.off} disabled={busy} onChange={() => edit([item.id], { off: !item.off })} aria-label={`执行 ${item.from} 这一条`} /></td>}
              <td>{item.from}<Tags tags={item.tags} /></td>
              <td>{item.filed ? item.folder || (item.from.includes("/") ? "挪回「下载」" : "留在原处") : <input className="nt-input" list="or-folders" value={item.folder} disabled={busy || item.off} placeholder={item.clear ? "标灰，留在原处" : "留在原处"} aria-label={`${item.from} 放进的文件夹`} onChange={event => edit([item.id], { folder: event.target.value })} />}</td>
              <td>{item.filed ? item.name : <input className="nt-input" value={item.name} disabled={busy || item.off} aria-label={`${item.from} 的新名字`} onChange={event => edit([item.id], { name: event.target.value })} />}</td>
              <td>{item.reason}{item.note && item.note !== item.reason && <span className="nt-meta">{item.note}</span>}</td>
            </tr>)}</tbody>
          </table></div>
        </details>
      </div>;
    })}
  </div>;
}

/** 分类表：长期照着它归。文件夹改名在访达里改，这里会跟着变。 */
export function FolderTable({ table, busy, onSave }) {
  const [draft, setDraft] = useState(null), rows = draft || table, set = next => setDraft(next);
  const change = (i, patch) => set(rows.map((row, at) => at === i ? { ...row, ...patch } : row));
  return <form className="nt-stack" onSubmit={event => { event.preventDefault(); void onSave(rows.map(({ name, holds }) => ({ name, holds }))).then(ok => { if (ok) setDraft(null); }); }}>
    {rows.length ? <table className="nt-table">
      <thead><tr><th className="nt-folder">文件夹</th><th>放什么（写给 AI 看的）</th><th className="nt-act"><span className="sr-only">去掉</span></th></tr></thead>
      <tbody>{rows.map((row, i) => <tr key={i}>
        <td>{row.fresh ? <input className="nt-input" value={row.name} disabled={busy} placeholder="新分类的名字" aria-label="新分类的名字" onChange={event => change(i, { name: event.target.value })} /> : row.name}</td>
        <td>{row.name === "截屏" && !row.fresh ? "按名字认，直接放进来，不问 AI" : <input className="nt-input" value={row.holds} maxLength={120} disabled={busy} placeholder="例如：合同、发票、收据" aria-label={`${row.name || "新分类"}放什么`} onChange={event => change(i, { holds: event.target.value })} />}</td>
        <td className="nt-act"><button type="button" className="nt-tool" disabled={busy} onClick={() => set(rows.filter((_, at) => at !== i))} aria-label={`从分类表去掉${row.name || "这一行"}`}>去掉</button></td>
      </tr>)}</tbody>
    </table> : <p className="nt-line">还没有分类。可以自己加，也可以直接开始整理，AI 会先建议几类，勾上的才新建。</p>}
    <div className="nt-actions">
      <Button type="button" secondary disabled={busy || rows.length >= 40} onClick={() => set([...rows, { name: "", holds: "", fresh: true }])}>加一类</Button>
      {draft && <><Button type="submit" disabled={busy}>保存分类表</Button><button type="button" className="nt-tool" disabled={busy} onClick={() => setDraft(null)}>不改了</button></>}
    </div>
    <p className="nt-note">去掉一类只是以后不再往里放，文件夹和里面的文件都不动。想给文件夹改名，在访达里改，这里会跟着变。</p>
  </form>;
}

export function RunRow({ run, busy, onUndo, open = false }) {
  const still = run.steps.filter(step => step.state === "skipped").length, base = step => step.from.split("/").pop();
  return <li className="nt-row" id={`or-run-${run.id}`}>
    <span>
      <span className="nt-name">{run.folder}</span>
      <span className="nt-meta">{fmtTime(run.at)} · {run.undoneAt ? "已撤销" : `动了 ${run.moved} 个文件`}{still > 0 && ` · ${still} 个没动`}{!run.undoneAt && run.cleared > 0 && `，其中 ${run.cleared} 个标了灰`}{run.unsure > 0 && ` · ${run.unsure} 个结果不明，点撤销会再找一次`}{run.by && ` · 方案来自 ${byText(run.by)}`}</span>
      <details open={open}><summary className="nt-meta">看明细</summary>
        <div className="nt-places">{groupSteps(run).map(group => <details key={group.key} className="nt-place"><summary><span className="nt-group-name">{group.title}</span><span className="nt-meta">{group.steps.length} 个</span></summary>
          <ul className="nt-steps">{group.steps.map((step, i) => <li key={i}>{step.from}{(step.to || step.name !== base(step)) && ` → ${step.name}`}{step.tags && `（${step.tags.map(tag => TAG_LOOK[tag]?.[1] || tag).join("、")}）`}{step.error && `（${step.error}）`}</li>)}</ul>
        </details>)}</div>
        {!run.undoneAt && run.over > 0 && <p className="nt-line">一次最多看 200 个，还有 {run.over} 个没看，再整理一次接着来。</p>}
        {!run.undoneAt && (run.recent > 0 || run.earlier > 0) && <p className="nt-line">{[run.recent > 0 && `最近 7 天下载的 ${run.recent} 个没动，满 7 天后再整理`, run.earlier > 0 && `以前就留在原处的 ${run.earlier} 个没再问`].filter(Boolean).join("；")}。要现在动它们，在上面读「下载」后勾上。</p>}
      </details>
    </span>
    <span className="nt-tools">{run.canUndo && <Button secondary disabled={busy} onClick={() => onUndo(run.id)}>撤销</Button>}</span>
  </li>;
}

export function OrganizerPage({ navigate }) {
  const [status, setStatus] = useState(null), [folder, setFolder] = useState(""), [scan, setScan] = useState(null), [off, setOff] = useState(new Set());
  const [plan, setPlan] = useState(null), [busy, setBusy] = useState(""), [job, setJob] = useState(null), [note, setNote] = useState(null), [progress, setProgress] = useState(""), [examples, setExamples] = useState(true), [shown, setShown] = useState("");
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
    finally { if (live.current) { setBusy(""); setJob(null); setProgress(""); } }
  };
  // 慢的动作先拿编号再等，等的时候能取消、看得到做到哪了
  const wait = async started => { if (live.current) setJob(started); const value = await waitJob("organizer", started, { alive: () => live.current, onProgress: setProgress }); if (live.current) { setJob(null); setProgress(""); } return value; };
  // 动文件的停不下来，只看进度
  const follow = started => waitJob("organizer", started, { alive: () => live.current, onProgress: setProgress });
  const read = async path => {
    setPlan(null); setScan(null);
    const started = await request("/organizer/scan", { folder: path }), value = started.state ? await wait(started) : started;
    // 刚下载的、上次留在原处的先不动，要的话一勾就加进来
    if (value && live.current) { if (!value.managed) setFolder(value.folder); setOff(new Set(value.files.filter(file => file.hold).map(file => file.id))); setScan(value); }
  };
  const choose = () => run("choose", async () => {
    const picked = await waitJob("organizer", await request("/organizer/choose", {}), { alive: () => live.current });
    if (picked?.folder) await read(picked.folder);
  });
  // 轮盘上整理完，点提示或「看整理结果」过来（#258）：打开那一次的明细
  useHandoff("organizer", detail => { if (detail.run) { setShown(detail.run); void load(); } });
  const arrived = Boolean(shown) && Boolean(status?.runs?.some(one => one.id === shown));
  useEffect(() => { if (arrived) document.getElementById(`or-run-${shown}`)?.scrollIntoView({ block: "start" }); }, [arrived, shown]);
  const chosen = scan ? scan.files.filter(file => !off.has(file.id)) : [];
  const ask = () => run("plan", async () => {
    // 带上页面写明的执行方：别处换过就先停下，更新这一页，让人看清楚再点
    const started = await request("/organizer/plan", { scan: scan.id, executor: status?.executor, files: chosen.map(file => file.id), ...(scan.managed && { examples }) }).catch(async error => { await load(); throw error; });
    const value = await wait(started);
    if (value) setPlan(value.managed ? { ...value, items: startItems(value.items) } : value);
  });
  const active = plan ? plan.items.filter(item => plan.managed ? isActive(item) : item.changed && !item.off) : [];
  const edit = (ids, patch) => setPlan(prev => ({ ...prev, items: prev.items.map(item => ids.includes(item.id) ? { ...item, ...patch } : item) }));
  const apply = () => run("apply", async () => {
    const done = await follow(await request("/organizer/apply", { plan: plan.id, later: true, items: active.map(item => ({ id: item.id, folder: item.folder.trim(), name: plan.managed ? nameOf(item) : item.name.trim() })) }));
    if (!live.current) return;
    const failed = done.steps.length - done.moved - done.unsure;
    setPlan(null); setScan(null);
    setNote({ tone: "success", clean: done.cleared > 0, text: `整理好了 ${done.moved} 个文件${done.cleared ? `，其中 ${done.cleared} 个标了灰，还在「下载」里等你清` : ""}${failed ? `，${failed} 个没动，原因看下面的明细` : ""}${done.unsure ? `，${done.unsure} 个结果不明` : ""}。不满意可以在「整理记录」里撤销。${done.warning || ""}` });
    await load();
  });
  const undo = id => run("undo", async () => {
    const done = await follow(await request("/organizer/undo", { run: id, later: true }));
    if (live.current) setNote({ tone: "success", text: done.canUndo ? `放回了 ${done.undone} 个，还有 ${done.moved + done.unsure} 个放不回去，原因看明细。` : `已撤销，${done.undone} 个文件回到原名原位。${done.warning || ""}` });
    await load();
  });
  const saveTable = async folders => {
    let saved = false;
    await run("table", async () => { const { table } = await request("/organizer/table", { folders }); if (live.current) setStatus(prev => ({ ...prev, table })); saved = true; });
    return saved;
  };
  const toggle = id => setOff(prev => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next; });
  const toggleAll = (ids, on) => setOff(prev => { const next = new Set(prev); for (const id of ids) if (on) next.delete(id); else next.add(id); return next; });
  const cancel = job && <Button secondary onClick={() => void cancelJob("organizer", job.id).catch(() => {})}>取消</Button>;
  const who = EXECUTOR[status?.executor] || "AI", ready = Boolean(status?.available), pending = status?.pending;
  return <>
    <PageHeading page="organizer" />
    <section className="nt-card" aria-labelledby="or-downloads">
      <h2 id="or-downloads" className="nt-h">整理「下载」</h2>
      {status && !ready && <p className="nt-alert" role="status">这个环境没有打开文件整理，请用正式的数码世界。</p>}
      {status?.problem && <p className="nt-alert" role="alert">{status.problem}</p>}
      {ready && <p className="nt-line">{pending == null ? "现在数不出攒了多少，可以直接开始。" : pending > 0 ? <>攒了 <strong>{pending}</strong> 个放了 7 天以上、还没整理的文件。</> : "没有攒下要整理的，最近 7 天下载的先不动。"}</p>}
      <div className="nt-actions">
        <Button type="button" disabled={!!busy || !ready} onClick={() => run("scan", () => read(status.downloads))}>{busy === "scan" ? "正在读取…" : "开始整理"}</Button>
        {busy === "scan" && cancel}
        {busy === "scan" && progress && <span className="nt-line" role="status">{progress}</span>}
      </div>
      {note && <p className="nt-alert" role={note.tone === "error" ? "alert" : "status"}>{note.text}</p>}
      {note?.clean && <div className="nt-actions"><OpenDiskSlim /></div>}
      <details className="nt-more"><summary>整理别的文件夹</summary>
        <form className="nt-form" onSubmit={event => { event.preventDefault(); void run("scan", () => read(folder.trim())); }}>
          <input className="nt-input" type="text" autoCorrect="off" autoCapitalize="off" spellCheck={false} aria-label="文件夹路径" placeholder="点「选文件夹」，或粘贴文件夹路径" value={folder} disabled={!!busy} onChange={e => { setFolder(e.target.value); setScan(null); setPlan(null); }} />
          <Button type="button" secondary disabled={!!busy || !ready} onClick={choose}>{busy === "choose" ? "等你在窗口里选…" : "选文件夹"}</Button>
          <Button secondary type="submit" disabled={!!busy || !ready || !folder.trim()}>读取</Button>
        </form>
      </details>
      <p className="nt-note">只整理最外面一层的文件。Git 项目、系统目录、隐藏文件和密钥类文件不碰也不发。不删除、不覆盖，每次都能撤销。</p>
    </section>
    {scan && !plan && <section className="nt-card" aria-labelledby="or-send">
      <h2 id="or-send" className="nt-h">会发给 {who} 的内容</h2>
      {scan.managed && (scan.files.length || scan.filed) ? <>
        <DownloadsBrief scan={scan} off={off} who={who} busy={!!busy} toggle={toggle} toggleAll={toggleAll} examples={examples} setExamples={setExamples} />
        {skippedText(scan.skipped) && <p className="nt-line">已跳过：{skippedText(scan.skipped)}。</p>}
        <div className="nt-actions">
          <Button disabled={!!busy || !chosen.length && !scan.filed} onClick={ask}>{busy === "plan" ? "正在出方案…" : `让 ${who} 出方案`}</Button>
          {busy === "plan" ? <>{cancel}{progress && <span className="nt-line" role="status">{progress}</span>}</> : <button type="button" className="nt-tool" onClick={() => navigate("settings")}>换成 {status?.executor === "claude" ? "Codex" : "Claude"}，去设置 → AI 接入</button>}
        </div>
      </> : scan.files.length ? <>
        <p className="nt-line">文件夹：<strong>{scan.folder}</strong></p>
        <p className="nt-line">{chosen.length} 个文件的名字、大小、日期和下面这些开头文字会发给 {who}，还有这个文件夹的名字「{scan.folder.split("/").pop()}」{scan.folders.length > 0 && `和子文件夹的名字：${scan.folders.slice(0, 100).join("、")}`}。不想发的文件去掉勾。{skippedText(scan.skipped) && `已跳过：${skippedText(scan.skipped)}。`}</p>
        <ScanList scan={scan} off={off} busy={!!busy} toggle={toggle} />
        <div className="nt-actions">
          <Button disabled={!!busy || !chosen.length} onClick={ask}>{busy === "plan" ? `${who} 正在看…` : `让 ${who} 出方案`}</Button>
          {cancel}
          <button type="button" className="nt-tool" onClick={() => navigate("settings")}>换成 {status?.executor === "claude" ? "Codex" : "Claude"}，去设置 → AI 接入</button>
        </div>
      </> : <p className="nt-line">这一层没有可以整理的文件。{skippedText(scan.skipped) && `已跳过：${skippedText(scan.skipped)}。`}</p>}
    </section>}
    {plan && <section className="nt-card" aria-labelledby="or-plan">
      <h2 id="or-plan" className="nt-h">方案</h2>
      {!plan.managed && <p className="nt-line">文件夹：<strong>{plan.folder}</strong></p>}
      <p className="nt-line">{plan.by ? `来自 ${byText(plan.by)} · ${fmtTime(plan.by.at)}。` : "这次不用问 AI。"}{plan.managed && "点开一组能看里面的文件。"}名字和文件夹都能改，不要的去掉勾；点「执行」之前不动任何文件。</p>
      {plan.lost > 0 && <p className="nt-alert" role="status">{plan.lost} 个文件 {who} 没答上来，这次先不动，下次整理会再问。</p>}
      {plan.managed ? <PlanGroups items={plan.items} folders={plan.folders} busy={!!busy} edit={edit} /> : <PlanTable items={plan.items} busy={!!busy} edit={(id, patch) => edit([id], patch)} />}
      <div className="nt-actions">
        <Button disabled={!!busy || !active.length} onClick={apply}>{busy === "apply" ? "正在整理…" : `执行 ${active.length} 条`}</Button>
        <Button secondary disabled={!!busy} onClick={() => setPlan(null)}>不要这份，回到文件清单</Button>
        {busy === "apply" && progress && <span className="nt-line" role="status">{progress}</span>}
      </div>
    </section>}
    {status?.table && !scan && !plan && <section className="nt-card" aria-labelledby="or-table">
      <h2 id="or-table" className="nt-h">分类表</h2>
      <FolderTable table={status.table} busy={!!busy} onSave={saveTable} />
    </section>}
    <section className="nt-card" aria-labelledby="or-runs">
      <h2 id="or-runs" className="nt-h">整理记录</h2>
      {busy === "undo" && progress && <p className="nt-line" role="status">{progress}</p>}
      {status?.runs?.length ? <ul className="nt-list">{status.runs.map(one => <RunRow key={one.id} run={one} busy={!!busy} onUndo={undo} open={one.id === shown} />)}</ul> : <p className="nt-line">{status ? "还没整理过。" : "正在读取…"}</p>}
    </section>
  </>;
}
