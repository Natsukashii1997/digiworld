// 路线 v3 5.2 日历与 todo（服务端，只读）：平台检测、助手输出解析、权限、读一周日程与提醒事项、规划块核对。
// 建、改、删规划块和 todo 已下线（回 410），服务端实现与对应用例随 #170 删除。
// EventKit 本身在云端（Linux）无法验证，这里用桩助手（tests/calendar-fixture.mjs）只替换子进程输出。
import test from "node:test";
import assert from "node:assert/strict";
import {
  detectPlatform,
  parseHelperOutput,
  createCalendarHelper,
  createCalendar,
  HELPER_SCRIPT,
} from "../server/calendar.mjs";
import { createStubHelper } from "./calendar-fixture.mjs";
import { existsSync, readFileSync } from "node:fs";

const at = (h, m = 0, d = 30) => new Date(Date.UTC(2026, 8, d, h, m)).toISOString();
const service = (stub, platform = "darwin") =>
  createCalendar({ helper: createCalendarHelper({ platform, run: stub.run }) });

test("平台检测：非 macOS 如实返回不可用，不调用助手", async () => {
  assert.equal(detectPlatform("darwin").supported, true);
  const linux = detectPlatform("linux");
  assert.equal(linux.supported, false);
  assert.match(linux.reason, /macOS/);
  const stub = createStubHelper();
  const cal = service(stub, "linux");
  const status = await cal.status();
  assert.equal(status.available, false);
  assert.match(status.reason, /macOS/);
  const week = await cal.week({ from: at(0), to: at(0, 0, 31) });
  assert.equal(week.available, false);
  const todos = await cal.todos();
  assert.equal(todos.available, false);
  await assert.rejects(
    cal.checkBlock({ id: "ev-1" }),
    (e) => e.status === 503 && /不可用/.test(e.message),
  );
  assert.equal(stub.calls.length, 0);
});

test("助手输出解析：只接受约定形状，异常输出一律拒绝", () => {
  const event = {
    id: "ev-1",
    calendar: "工作台",
    workbench: true,
    title: "写方案",
    start: at(9),
    end: at(10),
    allDay: false,
    modified: at(8),
  };
  const ok = parseHelperOutput(JSON.stringify({ ok: true, access: { calendar: "authorized", reminders: "denied" }, events: [event] }) + "\n");
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.events, [event]);
  assert.equal(ok.access.reminders, "denied");
  const longNotes = parseHelperOutput(JSON.stringify({ ok: true, events: [{ ...event, notesOverflow: true }] }));
  assert.equal(longNotes.events[0].notesOverflow, true);
  const todo = { id: "rm-1", title: "交报告", completed: false, due: null, modified: at(8) };
  assert.deepEqual(parseHelperOutput(JSON.stringify({ ok: true, reminders: [todo], list: "工作台" })).reminders, [todo]);
  const conflict = parseHelperOutput(JSON.stringify({ ok: false, error: "conflict", message: "已被修改", current: event }));
  assert.equal(conflict.error, "conflict");
  assert.deepEqual(conflict.current, event);
  // 助手可能先打印系统警告，最后一行才是结果。
  assert.equal(parseHelperOutput(`warning: something\n${JSON.stringify({ ok: true, access: { calendar: "authorized", reminders: "authorized" } })}\n`).ok, true);
  for (const bad of [
    "",
    "not json",
    "[]",
    JSON.stringify({ ok: "yes" }),
    JSON.stringify({ ok: true, access: { calendar: "maybe", reminders: "authorized" } }),
    JSON.stringify({ ok: true, events: [{ ...event, start: "明天" }] }),
    JSON.stringify({ ok: true, events: [{ ...event, title: 42 }] }),
    JSON.stringify({ ok: true, events: [{ ...event, title: "x".repeat(2001) }] }),
    JSON.stringify({ ok: true, events: "none" }),
    JSON.stringify({ ok: true, reminders: [{ ...todo, completed: "no" }] }),
    JSON.stringify({ ok: true, deleted: true }),
    JSON.stringify({ ok: true, found: true }),
    JSON.stringify({ ok: false, error: "boom" }),
  ])
    assert.throws(() => parseHelperOutput(bad), /助手输出/, bad);
});

test("系统日历已有超长备注不拖垮整周读取", async () => {
  const original = "长备注".repeat(1000);
  const stub = createStubHelper({ events: [{ id: "long", calendar: "工作台", workbench: true,
    title: "原计划", start: at(9), end: at(10), allDay: false, modified: at(8), notes: original }] });
  const cal = service(stub);
  const week = await cal.week({ from: at(0), to: at(0, 0, 31) });
  assert.equal(week.events[0].notesOverflow, true);
  assert.equal(week.events[0].notes, undefined);
  assert.equal(stub.store.events[0].notes, original);
});

test("未授权：读取返回需要授权，规划块核对被拒绝；申请权限只在显式调用时发生", async () => {
  const stub = createStubHelper({ calendar: "notDetermined", reminders: "denied" });
  const cal = service(stub);
  const status = await cal.status();
  assert.equal(status.available, true);
  assert.deepEqual(status.access, { calendar: "notDetermined", reminders: "denied" });
  const week = await cal.week({ from: at(0), to: at(0, 0, 31) });
  assert.equal(week.events, null);
  assert.match(week.reason, /未授权|需要授权/);
  const todos = await cal.todos();
  assert.equal(todos.reminders, null);
  assert.match(todos.reason, /未授权/);
  await assert.rejects(cal.checkBlock({ id: "ev-1" }), (e) => e.status === 409 && e.operationNotStarted === true);
  assert.equal(stub.calls.some((c) => c.command === "lookup-event"), false);
  assert.equal(stub.writes().length, 0);
  assert.equal(stub.calls.some((c) => c.command === "request-access"), false);
  const granted = await cal.requestAccess();
  assert.equal(granted.access.calendar, "authorized");
  assert.equal(stub.calls.filter((c) => c.command === "request-access").length, 1);
});

test("系统拒绝完全访问时申请权限不能虚报成功", async () => {
  const helper = createCalendarHelper({ platform: "darwin", run: async command => ({ stdout: JSON.stringify(
    command === "request-access"
      ? { ok: false, error: "failed", message: "日历授权未完成：系统没有授予完全访问", access: { calendar: "notDetermined", reminders: "authorized" } }
      : { ok: true, access: { calendar: "notDetermined", reminders: "authorized" } },
  ) + "\n" }) });
  await assert.rejects(createCalendar({ helper }).requestAccess(), error =>
    error.status === 409 && /日历授权未完成/.test(error.message));
});

test("规划块核对：按 id 查在不在，只读不写；查询结果不明时报未知", async () => {
  const block = { id: "b1", calendar: "工作台", workbench: true, title: "写方案", start: at(9), end: at(10), allDay: false, modified: at(8) };
  const stub = createStubHelper({ events: [block] });
  const cal = service(stub);
  assert.deepEqual(await cal.checkBlock({ id: "b1" }), { state: "present", block });
  assert.deepEqual(await cal.checkBlock({ id: "gone" }), { state: "absent", block: null });
  for (const bad of [{}, { id: "" }, { id: 1 }, { id: "x".repeat(513) }])
    await assert.rejects(cal.checkBlock(bad), (e) => e.status === 400 && /条目标识/.test(e.message), JSON.stringify(bad));
  assert.equal(stub.writes().length, 0);
  const broken = createCalendar({ helper: createCalendarHelper({ platform: "darwin", run: async (command) => {
    if (command === "lookup-event") throw Object.assign(new Error("timeout"), { killed: true });
    return stub.run(command);
  } }) });
  await assert.rejects(broken.checkBlock({ id: "b1" }), (e) => e.status === 503 && /无法核对规划块/.test(e.message));
  const vague = createCalendar({ helper: createCalendarHelper({ platform: "darwin", run: async (command) =>
    command === "lookup-event" ? { stdout: JSON.stringify({ ok: false, error: "failed", message: "合成" }) } : stub.run(command) }) });
  await assert.rejects(vague.checkBlock({ id: "b1" }), (e) => e.status === 503 && /核对结果未知/.test(e.message));
});

test("助手失败：读取如实报不可用，规划块核对在发出查询前就停下", async () => {
  let fail = null;
  const stub = createStubHelper();
  const helper = createCalendarHelper({
    platform: "darwin",
    run: async (command, input) => {
      if (fail) throw fail;
      return stub.run(command, input);
    },
  });
  const cal = createCalendar({ helper });
  fail = Object.assign(new Error("spawn swift ENOENT"), { code: "ENOENT" });
  const status = await cal.status();
  assert.equal(status.available, false);
  assert.match(status.reason, /助手/);
  fail = Object.assign(new Error("timeout"), { killed: true, signal: "SIGTERM" });
  // 核对前的状态检查就失败：查询没有发出，如实报不可用。
  await assert.rejects(
    cal.checkBlock({ id: "ev-1" }),
    (e) => e.status === 503 && /不可用/.test(e.message) && e.operationNotStarted === true,
  );
  assert.equal(stub.calls.some((c) => c.command === "lookup-event"), false);
  fail = null;
  const garbled = createCalendar({
    helper: createCalendarHelper({ platform: "darwin", run: async () => ({ stdout: "{broken" }) }),
  });
  assert.equal((await garbled.status()).available, false);
});

test("本机小助手脚本存在，使用 EventKit，含服务端用到的只读命令", () => {
  assert.ok(existsSync(HELPER_SCRIPT), HELPER_SCRIPT);
  const source = readFileSync(HELPER_SCRIPT, "utf8");
  assert.match(source, /import EventKit/);
  // 服务端只调这几条只读命令；小助手里的建、改、删命令没有随 #170 改动（已装的小助手照旧），服务端不再调用。
  for (const command of ["status", "request-access", "events", "lookup-event", "reminders"])
    assert.match(source, new RegExp(`"${command}"`), command);
  assert.match(source, /"工作台"/);
  assert.match(source, /需本机验证/);
});

test("日历页纯函数：周一为周起点、夜巡窗口分段、重叠并排、拖动取整", async () => {
  const { startOfWeek, ymd, nightSegments, eventsOfDay, snap, localIso, fromLocalInput, toLocalInput } = await import("../src/calendar.js");
  assert.equal(ymd(startOfWeek(new Date(2026, 8, 30))), "2026-09-28", "周三 → 周一");
  assert.equal(ymd(startOfWeek(new Date(2026, 9, 4))), "2026-09-28", "周日仍属本周");
  assert.deepEqual(nightSegments({ start: "23:00", end: "07:00" }), [[0, 420], [1380, 1440]]);
  assert.deepEqual(nightSegments({ start: "01:00", end: "05:00" }), [[60, 300]]);
  assert.equal(snap(10 * 60 + 5), 600);
  assert.equal(snap(10 * 60 + 8), 615);
  const day = new Date(2026, 8, 30);
  const ev = (id, h1, h2, extra = {}) => ({ id, title: id, start: new Date(2026, 8, 30, h1).toISOString(), end: new Date(2026, 8, 30, h2).toISOString(), allDay: false, ...extra });
  const { timed, allDay } = eventsOfDay(
    [ev("a", 9, 11), ev("b", 10, 12), ev("c", 13, 14), ev("d", 0, 23, { allDay: true }), { ...ev("x", 22, 23), end: new Date(2026, 9, 1, 2).toISOString() }],
    day,
  );
  assert.deepEqual(allDay.map((e) => e.id), ["d"]);
  const by = Object.fromEntries(timed.map((t) => [t.event.id, t]));
  assert.deepEqual([by.a.column, by.b.column, by.c.column], [0, 1, 0]);
  assert.deepEqual([by.a.columns, by.c.columns], [2, 1]);
  assert.equal(by.x.bottom, 1440, "跨天事件裁到当天");
  assert.equal(localIso("2026-09-30", "10:00"), new Date(2026, 8, 30, 10).toISOString());
  assert.equal(fromLocalInput(toLocalInput(new Date(2026, 8, 30, 8, 30).toISOString())), new Date(2026, 8, 30, 8, 30).toISOString());
});
