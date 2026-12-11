import { Reading, ReadReveal } from './ScanMotion.jsx';
import React from "react";
import { Button, Badge } from "./components.jsx";
import { current } from "./store.js";
import "./agent-config.css";
import "./rule-install.css";

const when = (v) => (v ? new Date(v).toLocaleString("zh-CN") : "");
const versionLabel = (asset, id) => {
  const n = asset ? asset.versions.findIndex((x) => x.id === id) + 1 : 0;
  return n ? `v${n}.0` : "其他版本";
};

// 项目详情里的“已装入的规则模板”：只读汇总，版本名取自对应规则资产（D-R7）。
export function ProjectRules({ project, state, installs, refresh }) {
  const loadError = installs?.error || "";
  const loading = !loadError && !installs?.loaded;
  const rows = (installs?.items || []).filter((i) => i.projectId === project.id);
  const assetOf = (id) => state.assets.find((a) => a.id === id);
  return (
    <section className="config-panel rule-install project-rules" aria-label="已装入的规则模板">
      <div className="config-heading">
        <h3>规则模板</h3>
        <Badge tone="muted">只读 · 来自本机写入记录</Badge>
      </div>
      <ReadReveal pending={loading} ready={!loadError}/>
      {loading ? (
        <p className="rule-empty" role="status"><Reading label="正在读取装入记录"/></p>
      ) : loadError ? (
        <div className="inline-error rule-load-error" role="alert">
          <span>装入记录读取失败：{loadError}。这不代表项目没有装入规则。</span>
          {refresh && (
            <Button secondary onClick={refresh}>
              重新读取装入记录
            </Button>
          )}
        </div>
      ) : rows.length === 0 ? (
        <p className="rule-empty">这个项目还没有通过工作台装入规则模板。</p>
      ) : (
        <ul className="rule-installed">
          {rows.map((i) => {
            const asset = assetOf(i.assetId || i.pending?.assetId);
            const latest = asset && current(asset).id;
            return (
              <li key={`${i.root}:${i.file}`}>
                <span className="rule-installed-main">
                  <strong>{asset ? current(asset).title : "已删除的规则"}</strong>
                  <small>
                    {i.file} · {i.versionId ? versionLabel(asset, i.versionId) : "尚无已完成的写入"}
                    {i.completedAt ? ` · ${when(i.completedAt)}` : ""}
                    {i.pending ? ` · ${versionLabel(asset, i.pending.versionId)} 的写入未确认完成` : ""}
                  </small>
                </span>
                {i.versionId && latest && i.versionId !== latest && <Badge>可升级</Badge>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
