import React, { useMemo, useRef, useState } from "react";
import { Check } from "lucide-react";
import { request } from "./api.js";
import { byText, Tags } from "./OrganizerPage.jsx";
import { EXECUTOR, isActive } from "./organizer-groups.js";
import { GROUP_HINT, IDLE, applyFacts, createSorting, groupOf, placesOf, sendFacts, sentOf } from "./wheel-organizer.js";
import { askWheel } from "./wheel-native.js";

// 文件整理在轮盘上的详情卡（#256）：发之前能看清每个文件发什么，执行之前能逐个去掉、换去处。流程在 wheel-organizer.js。

export function useSorting(onSettled) {
  const [state, changed] = useState(IDLE), latest = useRef(onSettled);
  latest.current = onSettled;
  const sorting = useMemo(() => createSorting({ request, finder: () => askWheel("finder"), changed, settled: note => latest.current(note) }), []);
  return [state, sorting];
}

// 一行一个文件：左边勾要不要，点名字展开细看。只用鼠标点，键盘在第二圈上走。
function Row({ on, name, note, tags, open, onOpen, onToggle, label, children }) {
  return <li className={`tw-row${on ? "" : " is-off"}`}>
    {onToggle ? <button type="button" role="checkbox" aria-checked={on} aria-label={label} tabIndex={-1} className="tw-check" onClick={onToggle}>{on && <Check size={12} strokeWidth={3} aria-hidden="true" />}</button> : <span />}
    <div className="tw-row-body">
      <button type="button" className="tw-row-name" aria-expanded={open} tabIndex={-1} onClick={onOpen}>{name}</button>
      {note && <span className="tw-row-note">{note}</span>}
      <Tags tags={tags} />
      {open && children}
    </div>
  </li>;
}
const Chip = ({ on, children, onClick }) => <button type="button" className={`tw-chip${on ? " is-on" : ""}`} aria-pressed={on} tabIndex={-1} onClick={onClick}>{children}</button>;

function SendList({ sort, act, open, setOpen }) {
  const files = sentOf(sort.scan).toSorted((a, b) => !!a.hold - !!b.hold); // 先不动的排到后面
  return <ul className="tw-rows" aria-label="会发给 AI 的文件">{files.map(file => <Row key={file.id} on={!sort.off.has(file.id)} name={file.name} label={`把 ${file.name} 发给 AI`}
    open={open === file.id} onOpen={() => setOpen(file.id)} onToggle={() => act({ step: "file", id: file.id })}>
    <p className="tw-row-more">{file.excerpt || "只发文件名"}</p>
  </Row>)}</ul>;
}

function GroupList({ sort, act, group, open, setOpen }) {
  const places = placesOf(sort), base = item => item.from.split("/").pop();
  return <ul className="tw-rows" aria-label={group.title}>{group.items.map(item => {
    const active = isActive(item), moved = item.folder !== item.home, renamed = item.name !== base(item);
    return <Row key={item.id} on={active} name={base(item)} label={`执行 ${item.from} 这一条`} tags={item.tags}
      note={[moved && (item.folder ? `改放「${item.folder}」` : "留在原处"), renamed && `改名：${item.name}`, item.reason].filter(Boolean).join(" · ")}
      open={open === item.id} onOpen={() => setOpen(item.id)} onToggle={active || item.off ? () => act({ step: "pick", id: item.id }) : undefined}>
      {!item.filed && <div className="tw-chips" role="group" aria-label={`${item.from} 放到哪`}>
        {places.map(name => <Chip key={name} on={!item.off && item.folder === name} onClick={() => act({ step: "folder", id: item.id, folder: name })}>{name}</Chip>)}
        <Chip on={!item.off && !item.folder} onClick={() => act({ step: "folder", id: item.id, folder: "" })}>留在原处</Chip>
        {item.advised !== base(item) && <Chip on={!renamed} onClick={() => act({ step: "name", id: item.id })}>不改名</Chip>}
      </div>}
    </Row>;
  })}</ul>;
}

/** item.list：send 是要发的清单，apply 是执行前的合计，其余是方案里的一组。手多半就在卡片上，点末行等于点第二圈那一格。 */
export function SortCard({ item, sort, executor, armed, act, onRun }) {
  const [open, set] = useState(""), setOpen = id => set(prev => prev === id ? "" : id), who = EXECUTOR[executor] || "AI";
  const group = item.list === "send" || item.list === "apply" ? null : groupOf(sort, item.list);
  const facts = item.list === "send" ? sendFacts(sort, who) : item.list === "apply" ? applyFacts(sort, who) : [];
  const on = group?.items.filter(isActive).length, folder = sort.scan.folder.split("/").pop();
  return <>
    <h2 className="tw-card-title">{group ? group.title : item.label}</h2>
    <p className="tw-card-meta">{group ? [on < group.items.length && (on || item.run) ? `要动 ${on} / ${group.items.length} 个` : `${group.items.length} 个`, GROUP_HINT[group.kind]].filter(Boolean).join(" · ")
      : item.list === "apply" ? sort.plan.by ? `方案来自 ${byText(sort.plan.by)}` : "这次没问 AI" : folder === "Downloads" ? "「下载」" : `「${folder}」`}</p>
    {facts.length > 0 && <ul className="tw-facts">{facts.map(text => <li key={text}>{text}</li>)}</ul>}
    {item.list === "send" && sentOf(sort.scan).length > 0 && <SendList sort={sort} act={act} open={open} setOpen={setOpen} />}
    {group && <GroupList sort={sort} act={act} group={group} open={open} setOpen={setOpen} />}
    {armed && <p className="tw-card-warn" role="alert">再点一次就动文件，点别处取消。</p>}
    {item.run ? <button type="button" className="tw-card-foot tw-do" tabIndex={-1} onClick={onRun}><Check size={15} strokeWidth={2.4} aria-hidden="true" /><span>{armed ? item.confirm : item.hint}</span></button> : <p className="tw-card-foot"><span>{item.hint}</span></p>}
  </>;
}
