import { chromium } from "@playwright/test";
const token = (process.env.TOKEN || "").trim();
const browser = await chromium.launch({ channel: "msedge" });
const ctx = await browser.newContext({
  extraHTTPHeaders: { ApiKey: token },
  viewport: { width: 1400, height: 900 },
});
const page = await ctx.newPage();
await page.goto("http://stash.local:9998/scenes", {
  waitUntil: "domcontentloaded",
  timeout: 60000,
});
await page.waitForTimeout(6000);
console.log(
  "more-menu:",
  await page.locator("#more-menu").count(),
  "list-operations:",
  await page.locator(".list-operations").count()
);
const html = await page.evaluate(
  () =>
    document.querySelector(".list-operations")?.outerHTML.slice(0, 500) ??
    "none"
);
console.log(html);
const btn = page.locator(".list-operations .dropdown-toggle").first();
await btn.click({ force: true });
await page.waitForTimeout(600);
const info = await page.evaluate(() => {
  const menu =
    document.querySelector(".list-operations .dropdown-menu.show") ||
    document.querySelector(".dropdown-menu.show");
  if (!menu) return null;
  const cs = getComputedStyle(menu);
  return {
    menuClass: menu.className,
    menu: {
      bg: cs.backgroundColor,
      color: cs.color,
      padding: cs.padding,
      width: cs.width,
    },
    items: [...menu.querySelectorAll(".dropdown-item")]
      .slice(0, 8)
      .map((el) => {
        const s = getComputedStyle(el);
        return {
          cls: el.className,
          text: (el.textContent || "").trim().slice(0, 20),
          bg: s.backgroundColor,
          color: s.color,
          padding: s.padding,
          margin: s.margin,
          display: s.display,
          height: s.height,
          fontSize: s.fontSize,
        };
      }),
  };
});
console.log(JSON.stringify(info, null, 2));
await page.screenshot({
  path: "C:/Users/user/AppData/Local/Temp/native-menu.png",
});
await browser.close();
