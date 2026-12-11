import { flyData } from './data-flight.js';
// 生活区：AI HOT（路线 v3 切片 5.3）与学习成长（切片 5.4），以及世界总览“今日热点”卡和设置里的两个面板。
// AI HOT 的内容来自 aihot.news 公开接口，服务端已按白名单清洗；这里仍只把它当文本渲染，链接只在 http/https 时生成。
import React, { useCallback, useEffect, useState } from "react";
import { request } from "./api.js";
import "./news-v14.css";
import "./aihot-v16.css";
import { Button } from "./components.jsx";

export function useAiHot() {
  const [data, setData] = useState(null),
    [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setData(await request("/aihot"));
      setError("");
    } catch (e) {
      setError(e.message || "读取失败");
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  return { data, error, setData, reload: load };
}

// 封面配色只由完整书名决定，筛选或排序不会换色。

// 设置：AI HOT 网络访问开关与拉取间隔（保存在数据目录，不进主库）。
export function AiHotSettings({ notify, onChanged }) {
  const { data, error, setData } = useAiHot();
  const [draft, setDraft] = useState(null);
  const value = draft || data?.settings;
  return (
    <section className="settings-panel" aria-labelledby="aihot-settings-title">
      <div className="section-head">
        <div>
          <h2 id="aihot-settings-title">AI HOT 网络访问</h2>
          <p>
            开启后按间隔访问 aihot.news 的公开只读接口（精选、热点、最新日报），缓存在本机数据目录。关闭后不再发出任何请求，页面只显示已有缓存。
          </p>
        </div>
      </div>
      {error && <p className="aihot-error">读取设置失败：{error}</p>}
      {value && (
        <form
          className="settings-form"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              setData(
                await request("/aihot/settings", {
                  enabled: value.enabled,
                  intervalHours: value.intervalHours,
                }),
              );
              setDraft(null);
              notify("已保存 AI HOT 设置"); flyData();
              onChanged?.();
            } catch (err) {
              notify(err.message || "保存失败", "error");
            }
          }}
        >
          <div className="settings-switch-row">
            <span>允许访问 aihot.news 公开接口</span>
            <button type="button" className="settings-switch" aria-label="允许访问 aihot.news 公开接口" aria-pressed={value.enabled} onClick={()=>setDraft({...value,enabled:!value.enabled})}>
              <span aria-hidden="true">{value.enabled ? "开" : "关"}</span>
            </button>
          </div>
          <label>
            拉取间隔
            <select
              value={value.intervalHours}
              onChange={(e) => setDraft({ ...value, intervalHours: Number(e.target.value) })}
            >
              {[1, 2, 3, 6, 12, 24].map((h) => (
                <option key={h} value={h}>
                  每 {h} 小时
                </option>
              ))}
            </select>
          </label>
          <Button secondary type="submit">
            保存 AI HOT 设置
          </Button>
        </form>
      )}
    </section>
  );
}

// 设置：学习成长书架文件夹（只读索引的范围）。只能经专用接口添加或移除，服务端校验路径。

