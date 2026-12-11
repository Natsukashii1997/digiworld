import React, { useState } from "react";
import { Button } from "./components.jsx";
import "./knowledge.css";

export function KnowledgeForm({
  mode,
  source,
  busy,
  pending,
  error,
  onSubmit,
  onRefresh,
  onCancel,
}) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState("obsidian");
  const [root, setRoot] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const submit =
    mode === "connect"
      ? "确认连接"
      : mode === "remove"
        ? "确认断开"
        : "确认重新连接";
  return (
    <form
      className="asset-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (confirmed)
          onSubmit(
            mode === "connect" ? { name, kind, root } : { sourceId: source.id },
          );
      }}
    >
      {mode === "connect" ? (
        <>
          <label>
            来源名称
            <input
              required
              maxLength={100}
              value={name}
              disabled={!!busy || pending}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label>
            来源类型
            <select
              value={kind}
              disabled={!!busy || pending}
              onChange={(event) => setKind(event.target.value)}
            >
              <option value="obsidian">Obsidian</option>
              <option value="markdown">Markdown 目录</option>
            </select>
          </label>
          <label>
            目录绝对路径
            <input
              required
              value={root}
              disabled={!!busy || pending}
              placeholder="/Users/你的用户名/指定知识目录"
              onChange={(event) => setRoot(event.target.value)}
            />
          </label>
          <p className="detail-footnote">
            只保存来源指针。连接后由你扫描文件；不复制正文、不读取聊天或凭据。
          </p>
        </>
      ) : (
        <>
          <strong>{source.name}</strong>
          <code className="knowledge-path">{source.root}</code>
          <p className="detail-footnote">
            {mode === "remove"
              ? "仅移除工作台连接，源文件不删除、不修改。"
              : "确认当前路径下的目录仍是你允许读取的知识源。旧扫描将失效。"}
          </p>
        </>
      )}
      <label className="knowledge-confirm">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={!!busy || pending}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        <span>
          {mode === "remove"
            ? "我确认仅断开连接，不删除源文件"
            : "我确认仅只读访问此目录"}
        </span>
      </label>
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      {pending && <p role="status">操作结果待核对，请先刷新连接核对。</p>}
      <div className="heading-actions">
        <Button type="button" secondary disabled={!!busy} onClick={onCancel}>
          取消
        </Button>
        {pending ? (
          <Button type="button" disabled={!!busy} onClick={onRefresh}>
            刷新连接核对
          </Button>
        ) : (
          <Button type="submit" disabled={!!busy || !confirmed}>
            {busy ? "处理中…" : submit}
          </Button>
        )}
      </div>
    </form>
  );
}

