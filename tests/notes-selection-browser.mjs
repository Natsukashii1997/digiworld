// 随手记里选中一段字，页面重绘后选区还在，「炼入焚决」只炼选中的部分（#242）。
// 重新聚焦窗口会重新读取数据，一定会重绘；勾选待办、别处改了同一条也会重绘。
// 选中的内容没变，选区要留住；选中的内容变了，选区要清掉，不能混进没选过的文字，也不能悄悄少一段。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { seed } from "../src/store.js";

const app = await fixture(), browser = await chromium.launch(), errors = [], failed = [];
const PICK = "第二行选中", at = "2026-10-20T00:00:00Z";
const NOTES = [
  { id: "plain", at, text: "第一行不选\n第二行选中\n第三行不选" },
  { id: "ink", at, text: "[第一行]{red}不选\n第二行选中\n第三行不选" },
  { id: "rich", at, format: "md1", text: "第一行不选\n第二行选中\n第三行不选", rich: { version: 1, lines: ["第一行不选", "第二行选中", "第三行不选"].map((text, i) => ({ id: `line-${i}`, kind: "p", runs: [{ text, ...(i === 1 ? { bold: true } : {}) }] })) } },
  { id: "todo", at, format: "md1", type: "todo", text: "- [ ] 第一行不选\n- [ ] 第二行选中\n- [ ] 第三行不选" },
];
// 选区跨到上一行行尾时浏览器会多带一个换行；产品取字也去首尾空白。
const picked = (page) => page.evaluate(() => getSelection().toString().trim());
const write = async (id, text) => {
  const stored = await app.repository.read();
  await app.repository.write({ ...stored, notes: stored.notes.map((n) => (n.id !== id ? n : { ...n, text, ...(n.rich ? { rich: { ...n.rich, lines: text.split("\n").map((t, i) => ({ ...n.rich.lines[i], runs: [{ ...n.rich.lines[i].runs[0], text: t }] })) } } : {}) })) });
};
async function open(hash, id, viewport) {
  const state = seed();
  state.notes = structuredClone(NOTES);
  const stored = await app.repository.read();
  await app.repository.write(stored ? { ...stored, notes: state.notes } : state, stored ? undefined : { initialize: true });
  const page = await browser.newPage({ viewport, reducedMotion: "reduce" });
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${app.url}/${hash}`);
  const card = page.locator(`[data-note-id="${id}"]`);
  await card.locator("[data-note-text]").nth(2).waitFor();
  await page.waitForLoadState("networkidle");
  return { page, card };
}
// 用鼠标从行尾拖到行首，和真人操作一样。待办的勾选点击区（44×28，DECIDED 2026-11-20）盖住行首一小截字，从行首起拖会按在勾选框上。
async function drag(page, card) {
  const line = card.locator("[data-note-text]").nth(1);
  await line.scrollIntoViewIfNeeded();
  const box = await line.evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); const b = r.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; });
  await page.mouse.move(box.x + box.w - 1, box.y + box.h / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 1, box.y + box.h / 2, { steps: 6 });
  await page.mouse.up();
  assert.equal(await picked(page), PICK, "先选中第二行");
}
// 跨行拖选：从第 from 行正中拖到第 to 行末尾。
async function dragAcross(page, card, from, to) {
  const at = (index, part) => card.locator("[data-note-text]").nth(index).evaluate((el, p) => { const r = document.createRange(); r.selectNodeContents(el); const b = r.getBoundingClientRect(); return [b.x + b.width * p, b.y + b.height / 2]; }, part);
  await card.locator("[data-note-text]").nth(from).scrollIntoViewIfNeeded();
  const a = await at(from, 0.5), b = await at(to, 1);
  await page.mouse.move(...a);
  await page.mouse.down();
  await page.mouse.move(b[0] - 1, b[1], { steps: 8 });
  await page.mouse.up();
  const text = await picked(page);
  assert.ok(text.includes("第二行选中") && !text.startsWith("第一行"), `跨行选中了「${text}」`);
  return text;
}
async function refocus(page, path) {
  const read = page.waitForResponse((r) => new URL(r.url()).pathname === path && r.request().method() === "GET");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await (await read).finished();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.waitForTimeout(300);
}
async function refined(page, card) {
  await card.getByRole("button", { name: /^炼入焚决/ }).click();
  return page.getByRole("dialog", { name: "炼入焚决" }).innerText();
}
async function check(name, run) {
  try { await run(); console.log(`PASS ${name}`); }
  catch (e) { failed.push(name); console.log(`FAIL ${name}：${String(e.message).replace(/\s+/g, " ").slice(0, 200)}`); }
}
const onlyPicked = (text) => { assert.match(text, /第二行选中/); assert.doesNotMatch(text, /第一行|第三行/, "只炼入选中的部分"); };
const DESK = { width: 1440, height: 1000 };
try {
  for (const { id } of NOTES) await check(`${id}：切回窗口重新读取后，选区还在，只炼入选中的一行`, async () => {
    const { page, card } = await open("#notes", id, DESK);
    try { await drag(page, card); await refocus(page, "/api/workspace"); assert.equal(await picked(page), PICK, "重绘后选区还在"); onlyPicked(await refined(page, card)); } finally { await page.close(); }
  });
  await check("待办：选中后别处勾了另一行，选区还在", async () => {
    const { page, card } = await open("#notes", "todo", DESK);
    try {
      await drag(page, card);
      await write("todo", NOTES.find((n) => n.id === "todo").text.replace("- [ ] 第三行", "- [x] 第三行"));
      await refocus(page, "/api/workspace");
      assert.equal(await card.getByRole("checkbox", { name: "第三行不选" }).isChecked(), true, "页面已换成新内容");
      assert.equal(await picked(page), PICK); onlyPicked(await refined(page, card));
    } finally { await page.close(); }
  });
  await check("选中后别处改了另一行，选区还在", async () => {
    const { page, card } = await open("#notes", "plain", DESK);
    try {
      await drag(page, card);
      await write("plain", "第一行不选\n第二行选中\n第三行在别处改过");
      await refocus(page, "/api/workspace");
      await card.getByText("第三行在别处改过", { exact: true }).waitFor();
      assert.equal(await picked(page), PICK); onlyPicked(await refined(page, card));
    } finally { await page.close(); }
  });
  await check("选中后别处在上面插了一行，选区不会套到别的文字上", async () => {
    const { page, card } = await open("#notes", "plain", DESK);
    try {
      await drag(page, card);
      await write("plain", "新插进来的行\n第一行不选\n第二行选中\n第三行不选");
      await refocus(page, "/api/workspace");
      await card.getByText("新插进来的行", { exact: true }).waitFor();
      assert.ok(["", PICK].includes(await picked(page)), `选区变成了「${await picked(page)}」`);
    } finally { await page.close(); }
  });
  const LINES = ["第一行不选", "第二行选中", "第三行不选"], changed = (index, text) => LINES.map((line, i) => (i === index ? text : line)).join("\n");
  for (const [name, to, next, shown] of [
    ["首行被换掉", 1, changed(0, "别处写的新内容"), "别处写的新内容"],
    ["首行末尾加了字", 1, changed(0, "第一行不选，别处加的"), "第一行不选，别处加的"],
    ["中间行被换掉", 2, changed(1, "别处写的新内容"), "别处写的新内容"],
    ["末行被换掉", 1, changed(1, "别处写的新内容"), "别处写的新内容"],
  ]) for (const id of ["plain", "rich"]) for (const [hash, path, viewport] of [["#notes", "/api/workspace", DESK], ["#/float", "/api/notes", { width: 368, height: 700 }]])
    await check(`${id} ${hash}：跨行选中后别处改了（${name}），选区清掉`, async () => {
      const { page, card } = await open(hash, id, viewport);
      try {
        await dragAcross(page, card, 0, to);
        await write(id, next);
        await refocus(page, path);
        await card.getByText(shown, { exact: true }).waitFor();
        assert.equal(await picked(page), "", "选中的内容变了，选区要清掉");
      } finally { await page.close(); }
    });
  for (const id of ["plain", "rich"]) await check(`${id}：跨行选中后内容没变，选区还在，按选中的炼入`, async () => {
    const { page, card } = await open("#notes", id, DESK);
    try {
      const text = await dragAcross(page, card, 0, 1);
      await refocus(page, "/api/workspace");
      assert.equal(await picked(page), text);
      const shown = await refined(page, card);
      assert.match(shown, /把选中的文字/); assert.doesNotMatch(shown, /第一行|第三行/);
    } finally { await page.close(); }
  });
  await check("悬浮便签：切回窗口重新读取后选区还在", async () => {
    const { page, card } = await open("#/float", "plain", { width: 368, height: 700 });
    try {
      await drag(page, card);
      await refocus(page, "/api/notes");
      assert.equal(await picked(page), PICK); assert.equal(await page.getByRole("textbox", { name: "随手记内容" }).count(), 0, "选字不会进入编辑");
    } finally { await page.close(); }
  });
} finally { await browser.close(); await app.close(); }
assert.deepEqual(errors, [], "没有页面错误");
assert.deepEqual(failed, [], "选区核对");
