// 轮盘交给页面接着办的事（#232）：外壳先把内容放在 window.dwHandoff，再切到那一页；页面挂载时或收到 dw-handoff 时取走。
// 只取一次；超过 5 秒没人取就作废，免得页面有没保存的内容没切过去，之后再打开那一页时突然跑起来。
import { useEffect, useRef } from "react";

export function takeHandoff(page, view = window, now = Date.now()) {
  const given = view.dwHandoff;
  if (!given || given.page !== page) return null;
  view.dwHandoff = null;
  return now - given.at < 5000 ? given.detail || {} : null;
}

export function useHandoff(page, run) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    const take = () => { const detail = takeHandoff(page); if (detail) latest.current(detail); };
    take();
    window.addEventListener("dw-handoff", take);
    return () => window.removeEventListener("dw-handoff", take);
  }, [page]);
}
