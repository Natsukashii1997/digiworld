import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { diskSlimReading, readDiskSlim, STALE_SECONDS } from "../server/disk-slim.mjs";

// 磁盘清理（小工具合集，2026-12-17）：只读磁盘瘦身的状态文件，判读与驿窗 disk_slim/mod.rs 一致。
const FILE = '{"availableBytes":30965669888,"level":"critical","panelOpen":true,"totalBytes":494332366848,"updatedAt":"2026-11-06T06:25:18Z","version":1}';
const at = text => Date.parse(text);

test("新鲜的状态给出剩余空间、等级和面板开合", () => {
  const r = diskSlimReading({ installed: true, text: FILE, now: at("2026-11-06T06:30:00Z") });
  assert.equal(r.state, "fresh");
  assert.equal(r.availableBytes, 30965669888);
  assert.equal(r.totalBytes, 494332366848);
  assert.equal(r.level, "critical");
  assert.equal(r.panelOpen, true);
  assert.equal(r.updatedAt, "2026-11-06T06:25:18.000Z");
});

test("超过 1 小时没更新算过期，不报等级；时钟慢 1 分钟以内照常读", () => {
  const stale = diskSlimReading({ installed: true, text: FILE, now: at("2026-11-06T06:25:18Z") + STALE_SECONDS * 1000 });
  assert.equal(stale.state, "stale");
  assert.equal(stale.level, null);
  assert.equal(stale.panelOpen, false);
  assert.equal(diskSlimReading({ installed: true, text: FILE, now: at("2026-11-06T06:24:50Z") }).state, "fresh");
  assert.equal(diskSlimReading({ installed: true, text: FILE, now: at("2026-11-06T06:00:00Z") }).state, "stale");
});

test("缺文件、坏文件、未知等级、负数都如实标出，不冒充正常", () => {
  const now = at("2026-11-06T06:30:00Z");
  assert.equal(diskSlimReading({ installed: true, text: null, now }).state, "missing");
  assert.equal(diskSlimReading({ installed: true, text: "{half", now }).state, "unreadable");
  assert.equal(diskSlimReading({ installed: true, text: FILE.replace("critical", "dire"), now }).state, "unreadable");
  assert.equal(diskSlimReading({ installed: true, text: FILE.replace("30965669888", "-1"), now }).state, "unreadable");
  const old = diskSlimReading({ installed: true, text: '{"availableBytes":5,"level":"low","updatedAt":"2026-11-06T06:25:18Z"}', now });
  assert.equal(old.state, "fresh");
  assert.equal(old.panelOpen, false);
  assert.equal(old.totalBytes, null);
});

test("按 home 读状态文件与安装位置；没配置 home 时不读本机", async () => {
  const home = await mkdtemp(join(tmpdir(), "disk-slim-"));
  try {
    const none = await readDiskSlim({ home, systemApps: join(home, "System"), now: at("2026-11-06T06:30:00Z") });
    assert.equal(none.installed, false);
    assert.equal(none.state, "missing");
    await mkdir(join(home, "Library/Application Support/disk-slim"), { recursive: true });
    await writeFile(join(home, "Library/Application Support/disk-slim/status.json"), FILE);
    await mkdir(join(home, "Applications/DiskSlim.app"), { recursive: true });
    const fresh = await readDiskSlim({ home, systemApps: join(home, "System"), now: at("2026-11-06T06:30:00Z") });
    assert.equal(fresh.installed, true);
    assert.equal(fresh.state, "fresh");
    assert.equal(fresh.at, "2026-11-06T06:30:00.000Z");
    const off = await readDiskSlim({ now: at("2026-11-06T06:30:00Z") });
    assert.equal(off.source, "未配置");
    assert.equal(off.state, "missing");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("可用比总量还大算读不懂；文件在但读不出来报读不了，不报没有文件", async () => {
  const now = at("2026-11-06T06:30:00Z");
  assert.equal(diskSlimReading({ installed: true, text: FILE.replace("494332366848", "30000000000"), now }).state, "unreadable");
  assert.equal(diskSlimReading({ installed: true, text: null, now, readFailed: true }).state, "unreadable");
  const home = await mkdtemp(join(tmpdir(), "disk-slim-"));
  const file = join(home, "Library/Application Support/disk-slim/status.json");
  try {
    await mkdir(join(home, "Library/Application Support/disk-slim"), { recursive: true });
    await writeFile(file, FILE);
    await chmod(file, 0o000);
    const denied = await readDiskSlim({ home, systemApps: join(home, "System"), now });
    // 以 root 跑时权限挡不住，读到的就是正常文件。
    assert.equal(denied.state, process.getuid?.() === 0 ? "fresh" : "unreadable");
  } finally {
    await chmod(file, 0o600).catch(() => {});
    await rm(home, { recursive: true, force: true });
  }
});
