import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";
export async function settle(p) {
  await p.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (a) =>
          a.playState !== "running" ||
          a.effect?.getComputedTiming().iterations === Infinity,
      ),
  );
}
// registered：已登记的小尺寸控件，[选择器, 宽, 高]；命中的按登记值核对，其余仍要至少 44px。
export async function geometry(p, route, label, registered = []) {
  assert.deepEqual(
    await p.evaluate((selector) => {
      const root = document.querySelector(selector),
        bad = [];
      if (document.documentElement.scrollWidth > innerWidth)
        bad.push("整页横向越界");
      // 标签栏、旧存档条等只排一行、放不下就在自己的轨道里横滑，轨道里的内容不算越界。
      for (const e of [root, ...root.querySelectorAll("*")]) {
        if (e.closest("svg,.sr-only") || !e.checkVisibility({ checkOpacity: true })) continue;
        const r = e.getBoundingClientRect(),
          s = getComputedStyle(e);
        if (!r.width && !r.height) continue;
        const name = e.tagName + "." + [...e.classList].join(".");
        if (!e.closest(".page-agents.v16 .cast") && !e.parentElement?.closest(".projects-v16 .pj-slots,.projects-v16 .pj-lscroll") && !e.parentElement?.closest(".filter-tabs-row") && !e.parentElement?.closest(".settings-v16 .st-nav,.sp-v16 .sp-dirs[tabindex='0'][role='region']") && (r.left < -0.5 || r.right > innerWidth + 0.5))
          bad.push(name + " 边界 " + r.left + ".." + r.right);
        if (
          ["hidden", "clip"].includes(s.overflowX) &&
          e.scrollWidth > e.clientWidth + 1
        )
          bad.push(name + " 横向裁切");
        if (
          ["hidden", "clip"].includes(s.overflowY) &&
          e.scrollHeight > e.clientHeight + 1
        )
          bad.push(name + " 纵向裁切");
      }
      return bad;
    }, route),
    [],
    label,
  );
  // 一次量完全部可见控件；逐个往返在控件多、机器忙时很慢。
  const small = await p.locator(route).locator("button,a,input,select,textarea,summary").evaluateAll((controls, registered) => controls.flatMap((e) => {
    const own = e.getBoundingClientRect();
    if (!own.width || !own.height || !e.checkVisibility({ visibilityProperty: true })) return [];
    const box = ["checkbox", "radio", "file"].includes(e.getAttribute("type")) ? e.closest("label")?.getBoundingClientRect() : own;
    const [, minWidth, minHeight] = registered.find(([selector]) => e.matches(selector)) || [null, 44, 44];
    return box && box.width >= minWidth && box.height >= minHeight ? [] : [{ name: e.getAttribute("aria-label") || e.textContent.trim(), width: box?.width, height: box?.height, minWidth, minHeight }];
  }), registered);
  assert.deepEqual(small, [], label + " 控件小于 44px 或登记尺寸");
}
export async function axe(p, label) {
  await settle(p);
  const results=await new AxeBuilder({ page: p })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  // Axe聚合会打开空白页；明确恢复被测页供后续截图和键盘操作。
  await p.bringToFront();
  assert.deepEqual(
    results.violations.map(
      (v) => label + " " + v.id + " " + v.nodes.map((n) => n.target).join(" "),
    ),
    [],
  );
}

export async function motion(p, selector, verifyGeometry = geometry) {
 await p.emulateMedia({reducedMotion:"no-preference"});
 await p.waitForFunction(()=>document.getAnimations().some(a=>a.playState==="running"));
 await p.emulateMedia({reducedMotion:"reduce"});
 await p.waitForFunction(()=>document.getAnimations().every(a=>a.playState!=="running"));
 const snapshot=()=>p.locator("main svg").evaluateAll(es=>es.map(e=>e.outerHTML).join(""));
 // 切回页面会重新读数据，读数到了 SVG 数字本来就会变，那不是动画。先等 300 毫秒没有请求再取样；
 // 取样期间又有请求进出就重取，没有请求却变了就是动画没停，直接失败。
 let traffic=0;const count=()=>{traffic++;};for(const event of ["request","requestfinished","requestfailed"])p.on(event,count);
 try{
  for(let i=0;;i++){
   for(let j=0;j<20;j++){const seen=traffic;await p.waitForTimeout(300);if(traffic===seen)break;}
   const seen=traffic,before=await snapshot();await p.waitForTimeout(200);const after=await snapshot();
   if(after===before)break;
   if(traffic===seen||i>=5)assert.equal(after,before,"reduce SVG稳定");
  }
 }finally{for(const event of ["request","requestfinished","requestfailed"])p.off(event,count);}
 await verifyGeometry(p,selector,"运行中reduce");
}
