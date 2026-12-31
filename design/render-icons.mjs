// アイコンの SVG と PNG を作り直す（デザインは design/icon.mjs）。
//   NODE_PATH=$(npm root -g) node design/render-icons.mjs   ※ Playwright（Chromium）を使う
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { iconSvg } from "./icon.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const root = new URL("..", import.meta.url);
const out = (p) => new URL(p, root);

writeFileSync(out("src/app/icon.svg"), iconSvg("rounded"));

const browser = await chromium.launch();
const page = await browser.newPage();
async function png(kind, size, path) {
  await page.setViewportSize({ width: size, height: size });
  const svg = iconSvg(kind).replace('width="512" height="512"', `width="${size}" height="${size}"`);
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  await page.locator("svg").screenshot({ path: out(path).pathname, omitBackground: kind === "rounded" });
  console.log(path);
}
await png("square", 180, "src/app/apple-icon.png"); // iPhone は角を自分で丸めるので、端まで塗る
await png("rounded", 192, "public/icons/icon-192.png");
await png("rounded", 512, "public/icons/icon-512.png");
await png("square", 512, "public/icons/maskable-512.png");
await browser.close();
