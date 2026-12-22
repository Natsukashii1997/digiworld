import React from "react";
import { PageHeading } from "./components.jsx";
import "./pending-tool.css";

// 新工具立项前的占位页：侧栏先开位置，点进来只看构想和状态，没有任何功能。
// 2026-12-17 的五个新工具（#181）到 12-22（#199）都已接入，这里现在是空的；以后再加新工具先登记到这里和 pages.js 的 PENDING_TOOLS。
// split 写和现有工具的分工；refs 是调研起点，不代表选定的依赖；note 写已想到的边界。
export const PENDING_DETAIL = {};

export function PendingToolPage({ id, detail = PENDING_DETAIL[id] }) {
  return <>
    <PageHeading page={id} />
    <section className="pt-card" aria-labelledby="pt-status">
      <h2 id="pt-status" className="pt-status"><span className="pt-flag">待定</span>还没立项，也还没开发</h2>
      <p className="pt-line">已选定纳入数码世界，侧栏先占好位置。做什么、先做哪一版、参考哪个项目，都还没定。</p>
      {detail && <dl className="pt-list">
        <dt>和现有工具的分工</dt><dd>{detail.split}</dd>
        <dt>候选参考</dt><dd>{detail.refs}<span className="pt-muted">（未审源码、未装机试用，不代表选定）</span></dd>
        <dt>已想到的边界</dt><dd>{detail.note}</dd>
      </dl>}
    </section>
  </>;
}
