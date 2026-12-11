import React, { useEffect, useState } from "react";
import { Button } from "./components.jsx";
import "./knowledge-v16.css";

export function SourcePolicy({ source, busy, blocked, onSave }) {
  const remote = source.kind === "feishu";
  const [sharing, setSharing] = useState(source.agentSharing === true),
    [excluded, setExcluded] = useState(
      (source.excludedFolders || []).join("\n"),
    ),
    [confirmed, setConfirmed] = useState(false);
  useEffect(() => {
    setSharing(source.agentSharing === true);
    setExcluded((source.excludedFolders || []).join("\n"));
    setConfirmed(false);
  }, [source.id, source.generation]);
  return (
    <form
      className="kh-policy"
      onSubmit={(e) => {
        e.preventDefault();
        if (confirmed)
          onSave({
            sourceId: source.id,
            agentSharing: sharing,
            excludedFolders: excluded
              ? excluded.split("\n").filter((v) => v.length > 0)
              : [],
          });
      }}
    >
      <h3>Agent 只读范围</h3>
      <p>
        {remote
          ? "默认关闭。仅开放已核验的这个 Wiki 节点及其子树中的可读 Docx；个人说明单独授权。若需缩小范围，请断开后登记更具体的节点。"
          : "默认关闭。个人说明单独授权；排除范围也约束本人检索，并保护重叠来源。范围变更会关闭相关重叠来源的旧授权。"}
      </p>
      {remote && <p className="detail-footnote">开放后，同机可连接本机知识 MCP 的其他进程也可能读取此源；请按这个访问范围决定是否开放。</p>}
      <label className="confirm-line">
        <input
          type="checkbox"
          checked={sharing}
          disabled={busy || blocked}
          onChange={(e) => {
            setSharing(e.target.checked);
            setConfirmed(false);
          }}
        />
        开放知识给 Agent
      </label>
      {!remote && <label>
        排除文件夹（每行一个相对目录）
        <textarea
          aria-label="排除文件夹（每行一个相对目录）"
          rows={4}
          value={excluded}
          disabled={busy || blocked}
          onChange={(e) => {
            setExcluded(e.target.value);
            setConfirmed(false);
          }}
          placeholder="例如：排除资料"
        />
      </label>}
      <label className="confirm-line">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={busy || blocked}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        我已核对知识开放与排除范围
      </label>
      <Button disabled={!confirmed || busy || blocked}>保存知识范围</Button>
    </form>
  );
}

