import React, { useEffect, useRef, useState } from "react";
import { Button, PageHeading } from "./components.jsx";
import { request, writeState } from "./api.js";
import { current, makeAsset } from "./store.js";
import { saveWorkspaceEdit } from "./workspace-refresh.js";
import { readDesignImage, uploadDesignImage } from "./design-images.js";
import { cancelJob, waitJob } from "./tool-job.js";
import { useHandoff } from "./handoff.js";
import "./new-tools.css";

// 设计灵感采集器（#199）：贴公开网址，量出配色、字体、间距和 DESIGN.md，存进现有的 Design 资产。
export const SOURCE = "设计灵感采集：";
export const inspirationsOf = state => (state?.assets || []).filter(asset => asset.type === "Design" && !asset.deletedAt && !asset.archived && String(current(asset).source || "").startsWith(SOURCE));

export function draftAsset(result, image) {
  const host = new URL(result.url).hostname.replace(/^www\./, "");
  return makeAsset({ type: "Design", title: (result.siteName || host).slice(0, 80), description: `${host} 的配色、字体和间距`,
    content: result.designMd, source: SOURCE + result.url, design: { kind: "prompt", image } });
}

const bytesOf = base64 => Uint8Array.from(atob(base64), c => c.charCodeAt(0));

function Thumb({ image, alt }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let made = "", live = true;
    readDesignImage(image).then(blob => { if (live) setUrl(made = URL.createObjectURL(blob)); }, () => {});
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [image]);
  return url ? <img className="nt-thumb" src={url} alt={alt} /> : <div className="nt-thumb" />;
}

export function InspirationResult({ result, saving, saved, onSave, onCopy }) {
  return <section className="nt-card" aria-labelledby="in-result">
    <h2 id="in-result" className="nt-h">{result.siteName || new URL(result.url).hostname}</h2>
    <p className="nt-line">{result.url}</p>
    <div className="nt-result">
      <img className="nt-shot" src={`data:image/jpeg;base64,${result.image}`} alt="网页首屏截图" />
      <div className="nt-facts">
        <div><h3>配色（点一下复制）</h3><ul className="nt-swatches">{result.colors.map(color => <li key={color.hex}><button type="button" onClick={() => onCopy(color.hex, color.hex)}><i style={{ background: color.hex }} aria-hidden="true" />{color.hex}</button></li>)}</ul></div>
        <div><h3>字体</h3>{result.fonts.map(font => <p key={font.family} className="nt-line">{font.family}<span className="nt-meta">{font.sizes.join("、")}</span></p>)}</div>
        <div><h3>常用间距</h3><p className="nt-line">{result.spacing.join("、") || "没量到"}</p></div>
        <div><h3>圆角</h3><p className="nt-line">{result.radius.join("、") || "没有圆角"}</p></div>
      </div>
    </div>
    <div className="nt-actions">
      <Button disabled={saving || saved} onClick={onSave}>{saved ? "已存进 Design 资产" : saving ? "正在保存…" : "存进 Design 资产"}</Button>
      <Button secondary onClick={() => onCopy(result.designMd, "DESIGN.md")}>复制 DESIGN.md</Button>
    </div>
    <details><summary className="nt-line">看 DESIGN.md 全文</summary><pre className="nt-md">{result.designMd}</pre></details>
  </section>;
}

export function InspirationPage({ state, adoptState, notify, navigate }) {
  const [url, setUrl] = useState(""), [job, setJob] = useState(null), [result, setResult] = useState(null), [error, setError] = useState("");
  const [saving, setSaving] = useState(false), [saved, setSaved] = useState(false);
  const live = useRef(true), draft = useRef(null);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const saves = inspirationsOf(state);
  const copy = async (text, what) => {
    try { await navigator.clipboard.writeText(text); notify(`已复制 ${what}`); } catch { setError("没复制上，请重试。"); }
  };
  const collect = async target => {
    if (job || saving) return; // 正在保存上一份时不换结果，免得存的是 A、显示成 B 已保存
    setError(""); setResult(null); setSaved(false); draft.current = null;
    try {
      const started = await request("/inspiration", { url: target });
      if (!live.current) return;
      setJob(started);
      const done = await waitJob("inspiration", started, { alive: () => live.current });
      if (done) setResult(done);
    } catch (problem) { if (live.current) setError(problem.message); }
    finally { if (live.current) setJob(null); }
  };
  // 工具轮盘里点「采集网址」带过来的（#232）：填上就开始
  useHandoff("inspiration", detail => {
    if (typeof detail.url !== "string") return;
    setUrl(detail.url);
    if (job || saving) setError("上一个还没弄完，新网址先填好了，等它结束再点「采集」。"); else void collect(detail.url);
  });
  const save = async () => {
    if (saving || job) return;
    setSaving(true); setError("");
    try {
      // 结果不明时重试沿用同一份草稿编号，不会存两份
      draft.current ||= draftAsset(result, await uploadDesignImage(new Blob([bytesOf(result.image)], { type: "image/jpeg" })));
      const asset = draft.current, before = await request("/workspace");
      adoptState(before.assets.some(one => one.id === asset.id) ? before
        : await saveWorkspaceEdit(before, { ...before, assets: [asset, ...before.assets] }, () => request("/workspace"), writeState));
      if (live.current) setSaved(true);
    } catch (problem) { if (live.current) setError(problem.message || "没存上，请重试。"); }
    finally { if (live.current) setSaving(false); }
  };
  return <>
    <PageHeading page="inspiration" />
    <section className="nt-card" aria-labelledby="in-new">
      <h2 id="in-new" className="nt-h">采集一个网页</h2>
      <form className="nt-form" onSubmit={event => { event.preventDefault(); void collect(url); }}>
        <input className="nt-input" type="text" inputMode="url" autoCorrect="off" autoCapitalize="off" spellCheck={false} aria-label="网址" placeholder="贴一个公开网址，比如 https://linear.app" value={url} onChange={e => setUrl(e.target.value)} />
        <Button type="submit" disabled={!!job || saving || !url.trim()}>{job ? "正在采集…" : "采集"}</Button>
        {job && <Button secondary type="button" onClick={() => void cancelJob("inspiration", job.id).catch(() => {})}>取消</Button>}
      </form>
      {job && <p className="nt-line" role="status">正在打开网页并量配色、字体和间距，一般二十秒左右。</p>}
      {error && <p className="nt-alert" role="alert">{error}</p>}
      <p className="nt-note">只看公开网页，不支持要登录的。采集时不点页面上的任何按钮，Cookie 弹窗只是藏起来，不替你点同意。字体、图片的版权归原网站，拿来当参考，不要整站照搬。</p>
    </section>
    {result && <InspirationResult result={result} saving={saving} saved={saved} onSave={save} onCopy={copy} />}
    <section className="nt-card" aria-labelledby="in-saved">
      <h2 id="in-saved" className="nt-h">采集过的</h2>
      {saves.length ? <ul className="nt-saved">{saves.map(asset => {
        const version = current(asset), link = version.source.slice(SOURCE.length);
        return <li key={asset.id}>
          {version.design?.image && <Thumb image={version.design.image} alt={`${version.title}的首屏截图`} />}
          <span><span className="nt-name">{version.title}</span><span className="nt-meta">{link}</span></span>
          <span className="nt-tools"><button type="button" className="nt-tool" onClick={() => copy(version.content, "DESIGN.md")}>复制 DESIGN.md</button></span>
        </li>;
      })}</ul> : <p className="nt-line">还没有。采集后点「存进 Design 资产」，就会出现在这里。</p>}
      {saves.length > 0 && <div className="nt-actions"><button type="button" className="nt-tool" onClick={() => navigate("assets")}>改名、分版本或删除，去资产仓库</button></div>}
    </section>
  </>;
}
