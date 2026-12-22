import React from "react";
import { Button } from "./components.jsx";

// 设置 →「AI 接入」抽屉（issue 185、190）：逐项列在用的 AI 功能；内容与 server/ai-access.mjs、AGENTS.md「AI 接入」一致。
// 读取失败时留在抽屉里显示原因和「重新读取」，不变成空抽屉。
export const AI_FIELDS = [["谁来做", "executor"], ["在哪切换", "where"], ["怎么接", "access"], ["读什么", "reads"], ["写到哪", "writes"], ["留痕", "trail"]];

export function AiAccessPanel({ ai, onRetry, onOpen, onSwitch, switching = false, switchError = "" }) {
  if (!ai) return <p className="st-panel" role="status">正在读取 AI 接入登记…</p>;
  if (ai.error) return <div className="st-panel" role="alert">
    <p>AI 接入登记读取失败：{ai.error}</p>
    <Button secondary onClick={onRetry}>重新读取</Button>
  </div>;
  const features = ai.features || [];
  const live = features.filter((f) => f.decision !== "已下线");
  return <div className="st-panel">
    {ai.defaultExecutor && <fieldset className="st-group st-ai-switch" disabled={switching}>
      <legend>在线 AI 由谁来做</legend>
      {ai.defaultExecutor.options.map(id => { const one = (ai.executors || []).find(e => e.id === id); return <label key={id}>
        <input type="radio" name="ai-executor" checked={ai.defaultExecutor.value === id} onChange={() => onSwitch?.(id)} />{one?.name || id}<span>{one?.state}</span>
      </label>; })}
      <p>用的是这台电脑上登录好的订阅。选中的那家不能用时会直接说明，不会自动换另一家。</p>
      {switchError && <p role="alert">{switchError}</p>}
    </fieldset>}
    <p>下面是在用的 AI 功能：谁来做、在哪里切换、读什么、写到哪。</p>
    {live.map((f) => <div key={f.id} className="st-group st-ai" aria-label={f.name}>
      <div className="st-ai-head"><b>{f.name}</b><span>{f.decision} · {f.state}</span></div>
      <dl className="st-ai-list">
        {AI_FIELDS.map(([label, key]) => <React.Fragment key={key}>
          <dt>{label}</dt><dd>{key === "where" ? f.where || f.follows : f[key]}{key === "executor" && f.supports && <small>{f.supports}</small>}</dd>
        </React.Fragment>)}
      </dl>
    </div>)}
    <p>另有 {features.length - live.length} 项功能已下线（#111），清单留作追溯，见项目 AGENTS.md「AI 接入」。</p>
    {onOpen && <Button secondary onClick={onOpen}>打开 AI 划词助手</Button>}
  </div>;
}
