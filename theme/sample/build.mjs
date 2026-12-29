// Writes the sample pages: start.html, the same in dark, text.html (a plain text page) and 404.html. For the eyes and the accessibility check.
//   node sample/build.mjs [<more css, for a comparison>] [<folder>]
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { logos } from "../logo.mjs";
import { chart, figures, guides, NAME, news, questions } from "./content.mjs";

const here = import.meta.dirname;
// React and Vite are those of the charts: two copies of React cannot draw one chart. Run `npm ci` in charts/ first.
const charts = createRequire(`${here}/../../charts/package.json`);
const { createElement: h } = charts("react");
const { renderToStaticMarkup } = charts("react-dom/server");
const { createServer } = await import(charts.resolve("vite"));
const [extra, folder = here] = process.argv.slice(2);
const more = extra ? readFileSync(extra, "utf8") : "";
const vite = await createServer({
  root: `${here}/../../charts`,
  server: { middlewareMode: true, ws: false },
  appType: "custom",
  logLevel: "error",
});
const { Chart, Legend, legendItems } = await vite.ssrLoadModule("/src/index.ts");
const drawn = (width) => renderToStaticMarkup(h(Chart, { ...chart, width }));
const chartCss = readFileSync(`${here}/../../charts/src/chart.css`, "utf8");
const legend = renderToStaticMarkup(h(Legend, { items: legendItems(chart) }));
const wide = drawn(712);
const narrow = drawn(340);
await vite.close();

const files = logos(NAME);
const data = (svg) => `data:image/svg+xml,${encodeURIComponent(svg)}`;
const brand = (theme) =>
  `<a class="w-brand" href="start.html" aria-label="${NAME}, start page">${extra ? "" : `<img src="${data(files[theme === "dark" ? "logo-on-dark.svg" : "logo.svg"])}" alt="" height="40">`}${extra ? `<i class="s-own" aria-hidden="true"></i>${NAME}` : ""}</a>`;
const menu = (more = []) =>
  `<ul class="w-nav">${["Readings", "Guides", "News", "Questions", ...more].map((t) => `<li><a href="start.html#${t.toLowerCase()}">${t}</a></li>`).join("")}</ul>`;

const page = (title, main, { theme = "" } = {}) => `<!doctype html>
<html lang="en"${theme && ` data-theme="${theme}"`}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="icon" href="${data(files["icon.svg"])}">
<link rel="stylesheet" href="../theme.css">
<style>
${chartCss}
.s-narrow { display: none; }
@media (max-width: 767px) { .s-wide { display: none; } .s-narrow { display: block; } }
${more}
</style>
</head>
<body>
<a class="w-skip" href="#main">Skip to the content</a>
<header class="w-header"><div class="w-wrap">
  ${brand(theme)}
  <nav class="w-header__wide" aria-label="Main">${menu()}</nav>
  <div class="w-header__end">
    <a class="w-button w-button--second w-header__wide" href="start.html#contact">Write to us</a>
    <details class="w-menu"><summary class="w-button w-button--second">Menu</summary><nav aria-label="Menu">${menu(["Contact"])}</nav></details>
  </div>
</div></header>
<main id="main" tabindex="-1">
${main}
</main>
<footer class="w-footer"><div class="w-wrap w-stack">
  <p>${NAME}, Harbour Street 1. Sample page of the shared theme: name, people and figures are invented.</p>
  <ul class="w-links">${["Terms of use", "Privacy", "Accessibility", "Report an error"].map((t) => `<li><a href="text.html">${t}</a></li>`).join("")}</ul>
</div></footer>
</body>
</html>
`;

const start = `
<section class="w-section"><div class="w-wrap w-row w-row--main">
  <div class="w-stack">
    <h1 class="w-hero">How warm is the harbour, and how clear?</h1>
    <p class="w-lead">Volunteers measure the water at four piers, twice a day. Here is every reading since 2009, free to use.</p>
    <p class="w-actions"><a class="w-button" href="#readings">See the readings</a><a class="w-button w-button--second" href="#contact">Join a pier</a></p>
  </div>
  <div class="w-stack">
    <h2>Next on the piers</h2>
    <ul class="w-list">
      <li><strong>3 January</strong> · New year's reading<br><span class="w-quiet">East pier, 9:00</span></li>
      <li><strong>10 January</strong> · First steps for new volunteers<br><span class="w-quiet">Boathouse, 11:00</span></li>
    </ul>
  </div>
</div></section>
<section class="w-section w-section--soft" id="readings"><div class="w-wrap w-stack w-stack--wide">
  <div class="w-stack"><h2>The harbour now</h2>
  <div class="w-row w-row--3 w-row--pairs">${figures.map(([a, b, c]) => `<div class="w-card"><p class="w-quiet">${a}</p><p class="w-figure">${b}</p><p class="w-quiet">${c}</p></div>`).join("")}</div></div>
  <div class="w-row w-row--main"><figure class="w-card w-card--box">
    <figcaption><h3>Warmer than the open sea from March to September</h3><p class="w-quiet">Water temperature in 2026, average of the month, °C</p></figcaption>
    <div class="zc-legend">${legend}</div>
    <div class="s-wide">${wide}</div><div class="s-narrow">${narrow}</div>
    <p class="w-quiet">Source: ${NAME}, invented figures</p>
  </figure>
  <div class="w-stack"><h3>How we measure</h3><dl class="w-facts"><div><dt>Where</dt><dd>Four piers and one buoy</dd></div><div><dt>When</dt><dd>Every day at 7:00 and 19:00</dd></div><div><dt>How deep</dt><dd>One metre under the surface</dd></div></dl>
  <a class="w-more" href="text.html">The method in full</a></div></div>
</div></section>
<section class="w-section" id="guides"><div class="w-wrap w-stack w-stack--wide">
  <h2>What you can do with it</h2>
  <div class="w-row w-row--3">${guides.map(([a, b, c]) => `<div class="w-card"><h3>${a}</h3><p>${b}</p><a class="w-more" href="text.html">${c}</a></div>`).join("")}</div>
</div></section>
<section class="w-section" id="news"><div class="w-wrap w-row w-row--main">
  <div class="w-stack"><h2>News</h2>
  <ul class="w-list w-list--dated">${news.map(([d, b, t, s]) => `<li><span class="w-quiet">${d}</span><div><p class="w-news"><strong>${b}</strong> ${t}</p><p class="w-quiet">${s}</p></div></li>`).join("")}</ul>
  <p><a class="w-more" href="text.html">All news</a></p></div>
  <div class="w-stack" id="questions"><h2>Questions</h2><div>${questions.map(([q, a]) => `<details class="w-open"><summary>${q}</summary><p>${a}</p></details>`).join("")}</div></div>
</div></section>
<section class="w-section w-section--tint" id="contact"><div class="w-wrap w-stack">
  <h2>An hour a month is enough</h2>
  <p class="w-lead">Pick a pier and a morning. We lend you the thermometer and show you how it works.</p>
  <p class="w-actions"><a class="w-button" href="mailto:hello@example.org">hello@example.org</a></p>
</div></section>`;

const text = `
<section class="w-section"><div class="w-wrap"><div class="w-prose">
  <h1>Terms of use</h1>
  <p class="w-lead">You may use every reading, also for paid work, when you name the source.</p>
  <h2>What you may do</h2>
  <p>Copy the tables, draw your own charts and publish both. A link to <a href="start.html">the start page</a> is enough as a source.</p>
  <h2>Which file holds what</h2>
  <div class="w-scroll" tabindex="0" role="region" aria-label="Files"><table class="w-table"><thead><tr><th scope="col">File</th><th scope="col">Since</th><th scope="col" class="w-number">Readings</th></tr></thead>
  <tbody><tr><th scope="row">Temperature</th><td>2009</td><td class="w-number">24,310</td></tr><tr><th scope="row">Clear water</th><td>2014</td><td class="w-number">9,872</td></tr></tbody></table></div>
  <h2>Ask for a file</h2>
  <p class="w-note">A file that is not here yet can take a week.</p>
  <label class="w-field">Your e-mail<input type="email" autocomplete="email"></label>
  <p class="w-actions"><a class="w-button" href="start.html">Send</a></p>
</div></div></section>
<section class="w-section w-section--deep" data-theme="dark"><div class="w-wrap w-stack"><h2>Nothing found?</h2><p class="w-lead">Ask us, somebody reads every message.</p><p class="w-actions"><a class="w-button" href="start.html">Start page</a><a class="w-button w-button--second" href="start.html#news">News</a></p></div></section>`;

const missing = `
<section class="w-section"><div class="w-wrap w-stack">
  <h1>This page does not exist</h1>
  <p class="w-lead">The address is wrong, or the page has moved.</p>
  <p class="w-actions"><a class="w-button" href="start.html">Go to the start page</a></p>
</div></section>`;

writeFileSync(`${folder}/start.html`, page(`${NAME}: how warm is the harbour?`, start));
writeFileSync(`${folder}/start-dark.html`, page(`${NAME}, dark`, start, { theme: "dark" }));
writeFileSync(`${folder}/text.html`, page(`Terms of use, ${NAME}`, text));
writeFileSync(`${folder}/404.html`, page(`Page not found, ${NAME}`, missing));
console.log(`4 pages in ${folder}`);
