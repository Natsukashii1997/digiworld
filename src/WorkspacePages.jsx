import React from "react";
import {ReverseFlow} from './ReverseFlow.jsx';
import "./reverse-v14.css";
import "./settings-v14.css";

// 随手记（路线 v3 切片 1.4）：受限 Markdown 富文本，只存本应用；唯一去向是“炼入焚决”。
// 炼入对话框已移到 RefineDialog.jsx（阶段 2：收藏页也要用，避免把整套工作区页面带进收藏）。
export { RefineDialog } from "./RefineDialog.jsx";

export function References(props) {return <ReverseFlow {...props}/>;}

export { SettingsV16 as Settings } from "./SettingsV16.jsx";
