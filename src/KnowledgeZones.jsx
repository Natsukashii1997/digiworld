import { motionOrigin } from './scan-motion.js';
import { flyData } from './data-flight.js';
import { Reading, ReadReveal } from './ScanMotion.jsx';
// 知识仓库三区视图与个人说明（路线 v3 切片 3.2 / 3.3；产品定义 v1.2 §4.4；D30、D32）。
// 三区只是按文件夹规则划分的视图：统计只读元数据，不移动、不改写任何 Vault 文件。
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { Badge, Button } from "./components.jsx";
import { request } from "./api.js";
import { DEFAULT_ZONE_RULES, profileFolders, pendingReconfirmFor } from "./knowledge-zones.js";
import "./knowledge-zones.css";

const DEFAULT_MCP_URL = "http://127.0.0.1:5179/mcp";
export const zonesConfig = (state) =>
  state.knowledgeZones || { rules: DEFAULT_ZONE_RULES, sourceId: null, profileSharing: false };
export function vaultOf(state) {
  const sources = (state.connections?.knowledgeSources || []).filter((s) => s.kind !== "feishu");
  const { sourceId } = zonesConfig(state);
  if (sourceId) return sources.find((s) => s.id === sourceId) || null;
  return sources.find((s) => s.kind === "obsidian") || sources[0] || null;
}

// 读取最近一次三区统计摘要与 MCP 服务地址（只在服务内存里，重启后需重新统计）。
export function useZoneSummary() {
  const [summary, setSummary] = useState({ latest: null, mcp: null, loaded: false });
  const sequence = useRef(0);
  // A newer explicit refresh or stats update retires the initial in-flight load.
  const updateSummary = useCallback((value) => {
    sequence.current++;
    setSummary(value);
  }, []);
  useEffect(() => {
    let alive = true;
    const ticket = ++sequence.current;
    request("/knowledge/zones/summary", {})
      .then((value) => alive && ticket === sequence.current && setSummary({ ...value, loaded: true }))
      .catch((error) => alive && ticket === sequence.current && setSummary({ latest: null, mcp: null, loaded: true, loadError: error.message }));
    return () => { alive = false; };
  }, []);
  return [summary, updateSummary];
}

export function mcpExamples(url) {
  return [
    {
      agent: "Codex",
      where: "~/.codex/config.toml",
      text: `[mcp_servers.workbench-profile]\nurl = "${url}"`,
    },
    {
      agent: "Claude Code",
      where: "终端",
      text: `claude mcp add --transport http workbench-profile ${url}`,
    },
    {
      agent: "Hermes",
      where: "~/.hermes/config.yaml",
      text: `mcp_servers:\n  workbench-profile:\n    url: "${url}"`,
    },
  ];
}
// onReconfirm：调用方能打开重新确认表单时传入，参数是待确认的知识源。
export function ProfilePanel({ state, config, vault, mcp, adoptState, notify, navigate, blocked, onReconfirm }) {
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const folders = profileFolders(config.rules);
  const pending = (state.profileProposals || []).filter((p) => p.status === "pending").length;
  const url = mcp?.url || DEFAULT_MCP_URL;
  // 与服务端同一判定：重叠目录待重新确认时，开启会被拒绝，所以先不让勾选和点击。
  const reconfirm = config.profileSharing ? [] : pendingReconfirmFor(state, vault);
  async function toggle(enabled) {
    const from=motionOrigin();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await request("/knowledge/profile/sharing", {
        enabled,
        confirmed: true,
        expectedRevision: state.revision,
      });
      adoptState(next);
      flyData(from);
      setAgreed(false);
      notify(enabled ? "已允许本机 Agent 通过 MCP 读取个人说明" : "已关闭 MCP 读取个人说明");
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="profile-panel" aria-labelledby="k-profile-title">
      <header className="zones-heading">
        <div>
          <h3 id="k-profile-title">个人说明</h3>
          <p>
            权威来源：{vault ? `“${vault.name}”中的 ` : "Vault 中的 "}
            {folders.length ? folders.map((f) => `“${f}”`).join("、") : "（规则里没有个人说明区）"}
            文件夹。Agent 通过本机 MCP 服务读取；它们只能提交修改建议，进入待处理，由你采纳或拒绝。
          </p>
        </div>
        <Badge tone={config.profileSharing ? "success" : "muted"}>
          {config.profileSharing ? "MCP 读取已开启" : "未开启"}
        </Badge>
      </header>
      <dl className="profile-facts">
        <div>
          <dt>MCP 地址</dt>
          <dd>
            <ReadReveal pending={!mcp} ready={!!mcp?.url&&!mcp?.error}/>
            {mcp?.url ? (
              <code className="mcp-url">{mcp.url}</code>
            ) : (
              <span>{mcp?.error || <Reading mini label="读取MCP状态"/>}</span>
            )}
          </dd>
        </div>
        <div>
          <dt>工具</dt>
          <dd>read_profile（读取，单篇与总量有字数上限）· propose_profile_change（提交修改建议）</dd>
        </div>
        <div>
          <dt>待处理建议</dt>
          <dd className="profile-pending">
            <span>{pending} 条</span>
            {navigate && (
              <button type="button" className="plan-link" onClick={() => navigate("inbox")}>
                <span>去待处理</span>
                <ArrowUpRight size={15} />
              </button>
            )}
          </dd>
        </div>
      </dl>
      {config.profileSharing ? (
        <Button secondary disabled={busy || blocked} onClick={() => toggle(false)}>
          {busy ? "处理中…" : "关闭 MCP 读取"}
        </Button>
      ) : (
        <>
          {reconfirm.length > 0 && (
            <div className="profile-reconfirm" role="status">
              <p>
                {reconfirm.map((s) => `「${s.name}」`).join("、")}目录身份已变化，需先重新确认目录，才能开启个人说明 MCP。
              </p>
              {onReconfirm && (
                <Button secondary onClick={() => onReconfirm(reconfirm[0])}>去重新确认</Button>
              )}
            </div>
          )}
          <div className="profile-share">
            <label className="knowledge-confirm">
              <input
                type="checkbox"
                checked={agreed && !reconfirm.length}
                disabled={reconfirm.length > 0}
                onChange={(e) => setAgreed(e.target.checked)}
              />
              我确认允许本机 Agent 通过 MCP 读取“个人上下文”正文
            </label>
            <Button disabled={!agreed || busy || blocked || !vault || reconfirm.length > 0} onClick={() => toggle(true)}>
              {busy ? "处理中…" : "开启 MCP 读取"}
            </Button>
          </div>
        </>
      )}
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <section className="mcp-examples" aria-labelledby="k-mcp-examples">
        <h4 id="k-mcp-examples">接入配置示例</h4>
        <p className="zones-note">
          以下只是示例文字，工作台不会自动修改任何 Agent 配置。各 Agent 对 HTTP MCP 的支持与配置写法以其当前版本为准，需本机验证。
          {!mcp?.url && ` MCP 服务当前未启动，示例使用默认地址 ${DEFAULT_MCP_URL}。`}
        </p>
        <div className="mcp-example-grid">
          {mcpExamples(url).map((item) => (
            <article key={item.agent} className="mcp-example" aria-labelledby={`mcp-${item.agent.replace(/\s/g, "")}`}>
              <h5 id={`mcp-${item.agent.replace(/\s/g, "")}`}>{item.agent}</h5>
              <small>{item.where}</small>
              <pre tabIndex={0}>{item.text}</pre>
            </article>
          ))}
        </div>
      </section>
    </section>
  );
}
