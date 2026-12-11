// 日历页（生活区，路线 v3 5.2）：周视图 + 今天；在时间轴上拖出规划块并写一句话，写入 macOS“工作台”日历；
// 其他日历的会议只读；夜巡 v2 计划窗口只读展示；旁边是“工作台”提醒事项列表的 todo。
// 权威在 macOS 日历与提醒事项：每次写入后以服务端回读结果为准，冲突时提示并显示回读内容。
// 所有写入都来自用户点击；首次使用先说明需要的权限，点击后才申请。
import React, { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { request } from "./api.js";
import { Button } from "./components.jsx";
import "./calendar.css";
import "./calendar-v14.css";
import "./calendar-v16.css";

const ACCESS_LABEL = {
  authorized: "已授权",
  notDetermined: "尚未授权",
  denied: "已拒绝",
  restricted: "受系统限制",
  writeOnly: "只有写入权限",
};

export function Permission({ access, onGranted, notify, secondary = false }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const askable = access.calendar === "notDetermined" || access.reminders === "notDetermined";
  return (
    <div className="cal-permission">
      <ShieldCheck size={22} aria-hidden="true" />
      <div>
        <h2>首次使用需要授权</h2>
        <p>
          工作台需要读写 macOS 日历与提醒事项：只在“工作台”日历和“工作台”提醒事项列表中新建和修改（不存在时自动新建）；“工作台”规划块可经二次确认删除，其他日历只读显示，提醒事项不提供删除。
        </p>
        <p className="cal-muted">
          日历：{ACCESS_LABEL[access.calendar] || access.calendar} · 提醒事项：
          {ACCESS_LABEL[access.reminders] || access.reminders}
          {askable
            ? "。点击后系统会弹出授权对话框。"
            : "。请到“系统设置 → 隐私与安全性 → 日历 / 提醒事项”中允许工作台，再点刷新。"}
        </p>
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        {askable && (
          <Button
            secondary={secondary}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                const result = await request("/calendar/access", {});
                if (result.access.calendar === "authorized") notify("已获得日历权限");
                onGranted();
              } catch (e) {
                setError(e.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "正在申请…" : "授权日历与提醒事项"}
          </Button>
        )}
      </div>
    </div>
  );
}

