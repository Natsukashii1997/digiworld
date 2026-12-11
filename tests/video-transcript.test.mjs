// 收藏页视频时间轴的时间格式（src/collection/app/lib/video-transcript.mjs）：页面上显示成 分:秒，满一小时显示 时:分:秒。
import test from "node:test";
import assert from "node:assert/strict";
import { formatMediaTime } from "../src/collection/app/lib/video-transcript.mjs";

test("媒体时间：不足一小时写成 分:秒，满一小时写成 时:分:秒，秒和分补零", () => {
  assert.equal(formatMediaTime(0), "0:00");
  assert.equal(formatMediaTime(9), "0:09");
  assert.equal(formatMediaTime(75.9), "1:15");
  assert.equal(formatMediaTime(3599), "59:59");
  assert.equal(formatMediaTime(3600), "1:00:00");
  assert.equal(formatMediaTime(3725), "1:02:05");
});

test("媒体时间：负数、空值和认不出的值都按 0 显示", () => {
  for (const value of [-5, null, undefined, "", "abc", NaN]) assert.equal(formatMediaTime(value), "0:00");
});
