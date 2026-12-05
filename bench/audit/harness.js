// s4 copy of r11's harness.js: marks are found by data-mark (today) or, when an SVG has none, by element id (the
// spike writes one id per mark; a text's owner is the id before its last "."); forceFont sets the face under test
// with !important (the spike's SVG names its own embedded face, not --ed-font); contrast also lists every text under
// 4.5:1 and every line under 3:1 (under4_5Items, under3Items). Everything else is r11's.
// Page-side measures for inline SVGs. Loaded by /h (served by measure.ts); the driver calls
// window.setup(spec) then window.measureAll(). Everything is read from the live DOM in CSS px.
"use strict";

const parse = (s) => {
  if (!s || s === "none" || s.startsWith("url(")) return null;
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
};
const hex = (c) => "#" + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const over = (top, a, bottom) => ({ r: top.r * a + bottom.r * (1 - a), g: top.g * a + bottom.g * (1 - a), b: top.b * a + bottom.b * (1 - a), a: 1 });
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
const wcag = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
// APCA-W3 0.0.98G-4g (the constants published with apca-w3 0.1.9)
const apcaY = (c) => 0.2126729 * (c.r / 255) ** 2.4 + 0.7151522 * (c.g / 255) ** 2.4 + 0.072175 * (c.b / 255) ** 2.4;
const apca = (txt, bg) => {
  let t = apcaY(txt), b = apcaY(bg);
  t = t > 0.022 ? t : t + (0.022 - t) ** 1.414;
  b = b > 0.022 ? b : b + (0.022 - b) ** 1.414;
  if (Math.abs(b - t) < 0.0005) return 0;
  let out;
  if (b > t) { const s = (b ** 0.56 - t ** 0.57) * 1.14; out = s < 0.1 ? 0 : s - 0.027; }
  else { const s = (b ** 0.65 - t ** 0.62) * 1.14; out = s > -0.1 ? 0 : s + 0.027; }
  return out * 100;
};
const oklch = (c) => {
  const r = lin(c.r), g = lin(c.g), b = lin(c.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  let h = (Math.atan2(B, A) * 180) / Math.PI; if (h < 0) h += 360;
  return { L, C: Math.hypot(A, B), h };
};
const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
const r2 = (x) => (x == null ? null : Math.round(x * 100) / 100);

let SPEC = null;

window.setup = async (spec) => {
  SPEC = spec;
  document.body.style.background = spec.pageBg;
  if (spec.edFont) document.documentElement.style.setProperty("--ed-font", spec.edFont);
  if (spec.edFont && spec.forceFont) { const st = document.createElement("style"); st.textContent = `#root svg text{font-family:${spec.edFont} !important}`; document.head.appendChild(st); }
  if (spec.font === "geist") {
    const st = document.createElement("style");
    st.textContent = `@font-face{font-family:"Geist";src:url(/fonts/geist-latin.woff2) format("woff2");font-weight:100 900;font-display:block}
@font-face{font-family:"Geist Mono";src:url(/fonts/geist-mono-latin.woff2) format("woff2");font-weight:100 900;font-display:block}`;
    document.head.appendChild(st);
    await Promise.all([document.fonts.load('400 16px "Geist"'), document.fonts.load('600 16px "Geist"'), document.fonts.load('400 16px "Geist Mono"')]);
  }
  const root = document.getElementById("root");
  root.innerHTML = "";
  const cache = {};
  for (const c of spec.containers) {
    const url = `/draw/${c.variant}/${spec.name}.svg`;
    cache[url] ??= await (await fetch(url)).text();
    const div = document.createElement("div");
    div.className = "c " + (c.mode === "fit" ? "fit" : "nat");
    div.style.width = c.width + "px";
    div.dataset.key = c.key;
    div.innerHTML = c.mode === "img" ? `<img src="${url}" style="display:block">` : cache[url];
    if (c.mode === "img") await div.querySelector("img").decode();
    root.appendChild(div);
  }
  await document.fonts.ready;
  const probe = document.createElement("canvas").getContext("2d");
  probe.font = '16px "Geist", monospace'; const a = probe.measureText("Hamburgefonstiv 0123").width;
  probe.font = "16px monospace"; const b = probe.measureText("Hamburgefonstiv 0123").width;
  return { geistActive: Math.abs(a - b) > 0.5, fontsStatus: document.fonts.status };
};

const visible = (el, svg) => {
  let a = 1;
  for (let e = el; e && e !== svg.parentNode; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.display === "none" || cs.visibility === "hidden") return 0;
    a *= parseFloat(cs.opacity);
  }
  return a;
};

function measureOne(div, deep) {
  const svg = div.querySelector("svg");
  const vb = svg.viewBox.baseVal;
  const sr = svg.getBoundingClientRect();
  const all = [...svg.querySelectorAll("*")];
  const order = new Map(all.map((e, i) => [e, i]));
  const scaleOf = (el) => { const m = el.getScreenCTM(); return Math.hypot(m.a, m.b); };
  const pageBg = parse(SPEC.pageBgRgb);
  const texts = [...svg.querySelectorAll("text")].filter((t) => t.textContent.trim() && visible(t, svg) > 0.05);
  const sizes = texts.map((t) => parseFloat(getComputedStyle(t).fontSize) * scaleOf(t));
  const out = {
    key: div.dataset.key, width: parseFloat(div.style.width), natural: { w: r2(vb.width), h: r2(vb.height) },
    rendered: { w: r2(sr.width), h: r2(sr.height) }, scale: r2(sr.width / vb.width), scrollWidth: div.scrollWidth,
    clientWidth: div.clientWidth, texts: texts.length,
    size: { min: r2(Math.min(...sizes)), median: r2(median(sizes)), max: r2(Math.max(...sizes)),
      under11: sizes.filter((s) => s < 11).length, under9: sizes.filter((s) => s < 9).length },
    ellipsis: texts.filter((t) => t.textContent.includes("…")).length,
  };
  if (!deep) return out;

  // filled shapes in paint order, for owners and backgrounds
  const shapeSel = "rect,path,circle,ellipse,polygon";
  const shapes = [...svg.querySelectorAll(shapeSel)].map((el) => {
    const cs = getComputedStyle(el);
    const f = parse(cs.fill);
    const a = f ? f.a * parseFloat(cs.fillOpacity) * visible(el, svg) : 0;
    return { el, i: order.get(el), f, a, r: el.getBoundingClientRect() };
  }).filter((s) => s.f && s.a > 0.02);
  const bgAt = (x, y, before, skip) => {
    let col = pageBg;
    for (const s of shapes) {
      if (s.i >= before) break;
      if (s.el === skip) continue;
      if (x < s.r.left || x > s.r.right || y < s.r.top || y > s.r.bottom) continue;
      const p = new DOMPoint(x, y).matrixTransform(s.el.getScreenCTM().inverse());
      if (s.el.isPointInFill(p)) col = over(s.f, s.a, col);
    }
    return col;
  };

  // marks by id, and each mark's filled shapes (not inside text)
  const marks = new Map();
  for (const g of svg.querySelectorAll("[data-mark]")) if (!marks.has(g.dataset.mark)) marks.set(g.dataset.mark, g);
  const byId = marks.size === 0;
  if (byId) for (const e of svg.querySelectorAll("[id]")) if (!e.id.includes(":") && !marks.has(e.id)) marks.set(e.id, e);
  const SEP = byId ? "." : ":";
  const keyOf = (el) => (byId ? (marks.has(el.id) ? el.id : undefined) : el.closest("[data-mark]")?.dataset.mark);
  const markEl = (el) => (byId ? (marks.has(el.id) ? el : null) : el.closest("[data-mark]"));
  const filledOf = (g) => shapes.filter((s) => g.contains(s.el));
  const ownerOf = (t) => {
    const g = markEl(t);
    if (!g) return null;
    if (filledOf(g).length) return g;
    const parts = keyOf(g).split(SEP);
    for (let k = parts.length - 1; k >= 1; k--) {
      const pg = marks.get(parts.slice(0, k).join(SEP));
      if (pg && filledOf(pg).length) return pg;
    }
    return null;
  };

  const rects = texts.map((t) => t.getBoundingClientRect());
  // text overflowing the shape it sits in (horizontal, and vertical beyond a 20% inset of the line box)
  const overflow = [];
  texts.forEach((t, i) => {
    const r = rects[i]; const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    const g = ownerOf(t); if (!g) return;
    const fs = filledOf(g);
    const inside = fs.some((s) => { const p = new DOMPoint(cx, cy).matrixTransform(s.el.getScreenCTM().inverse()); return s.el.isPointInFill(p); });
    if (!inside) return;
    const L = Math.min(...fs.map((s) => s.r.left)), R = Math.max(...fs.map((s) => s.r.right));
    const T = Math.min(...fs.map((s) => s.r.top)), B = Math.max(...fs.map((s) => s.r.bottom));
    const ox = Math.max(0, L - r.left, r.right - R);
    const inset = r.height * 0.2;
    const oy = Math.max(0, T - (r.top + inset), r.bottom - inset - B);
    if (ox > 1 || oy > 1) overflow.push({ id: keyOf(t), owner: keyOf(g), text: t.textContent.trim().slice(0, 60), ox: r2(ox), oy: r2(oy), textW: r2(r.width), boxW: r2(R - L) });
  });
  out.overflow = { count: overflow.length, maxX: r2(Math.max(0, ...overflow.map((o) => o.ox))), items: overflow.sort((a, b) => b.ox - a.ox).slice(0, 12) };

  // labels overlapping labels (line boxes inset 20% vertically)
  const ins = rects.map((r) => ({ l: r.left, r: r.right, t: r.top + r.height * 0.2, b: r.bottom - r.height * 0.2 }));
  // rotated words are left out: their axis-aligned boxes overlap where their glyphs don't
  const rotated = texts.map((t) => { const m = t.getScreenCTM(); return Math.abs(m.b) > 0.01 || Math.abs(m.c) > 0.01; });
  const pairs = [];
  for (let i = 0; i < ins.length; i++) for (let j = i + 1; j < ins.length; j++) {
    if (rotated[i] || rotated[j]) continue;
    const a = ins[i], b = ins[j];
    const w = Math.min(a.r, b.r) - Math.max(a.l, b.l), h = Math.min(a.b, b.b) - Math.max(a.t, b.t);
    if (w <= 0 || h <= 0) continue;
    const area = w * h, small = Math.min((a.r - a.l) * (a.b - a.t), (b.r - b.l) * (b.b - b.t));
    if (area > 2 && area > 0.03 * small) pairs.push({ a: texts[i].textContent.trim().slice(0, 40), b: texts[j].textContent.trim().slice(0, 40), area: r2(area), share: r2(area / small) });
  }
  out.overlap = { rotated: rotated.filter(Boolean).length, count: pairs.length, items: pairs.sort((x, y) => y.share - x.share).slice(0, 12) };

  // marks cut off by the SVG's own box
  const clipped = [];
  for (const [id, g] of marks) {
    const r = g.getBoundingClientRect(); if (!r.width && !r.height) continue;
    const o = Math.max(sr.left - r.left, r.right - sr.right, sr.top - r.top, r.bottom - sr.bottom);
    if (o > 1) clipped.push({ id: id.slice(0, 70), by: r2(o) });
  }
  out.clipped = { count: clipped.length, items: clipped.sort((a, b) => b.by - a.by).slice(0, 12) };

  // contrast: text on what lies under its centre; pure strokes on what lies under their midpoint
  const tc = texts.map((t, i) => {
    const r = rects[i]; const cs = getComputedStyle(t); const f = parse(cs.fill);
    if (!f) return null;
    const bg = bgAt((r.left + r.right) / 2, (r.top + r.bottom) / 2, order.get(t));
    const fg = over(f, f.a * parseFloat(cs.fillOpacity) * visible(t, svg), bg);
    return { id: keyOf(t)?.slice(0, 60), text: t.textContent.trim().slice(0, 40), fg: hex(fg), bg: hex(bg), w: r2(wcag(fg, bg)), lc: r2(Math.abs(apca(fg, bg))), px: r2(parseFloat(cs.fontSize) * scaleOf(t)), weight: cs.fontWeight };
  }).filter(Boolean);
  const strokes = [...svg.querySelectorAll("path,line,polyline,rect,circle,ellipse,polygon")].map((el) => {
    const cs = getComputedStyle(el); const s = parse(cs.stroke); const sw = parseFloat(cs.strokeWidth);
    if (!s || !(sw > 0)) return null;
    const vis = visible(el, svg); if (vis < 0.02) return null;
    const f = parse(cs.fill); const filled = f && f.a * parseFloat(cs.fillOpacity) > 0.02;
    let x, y;
    try { const len = el.getTotalLength(); const p = el.getPointAtLength(len / 2).matrixTransform(el.getScreenCTM()); x = p.x; y = p.y; }
    catch { const r = el.getBoundingClientRect(); x = r.left; y = r.top; }
    // A boundary drawn on its own after its shape (a slice's rim, a curve's outline over its area: a mark of the shape's
    // own, `<shape>.rim`) runs along the shape's outline; it is judged against the colour it separates, what lies under
    // the shape there, as a stroke on its own shape is judged against the page (s4-plan-7).
    const key = byId ? undefined : el.closest("[data-mark]")?.dataset.mark;
    const owner = key?.replace(/[.#][^./#]*$/, "");
    const bounds = filled || key === undefined ? undefined : shapes.find((s) => {
      if (s.i >= order.get(el) || s.el === el || markEl(s.el)?.dataset.mark !== owner) return false;
      const p = new DOMPoint(x, y).matrixTransform(s.el.getScreenCTM().inverse());
      return s.el.isPointInStroke(p);
    });
    const bg = filled ? pageBg : bgAt(x, y, order.get(el), bounds?.el);
    const fg = over(s, s.a * parseFloat(cs.strokeOpacity) * vis, bg);
    return { cls: byId ? keyOf(el) : el.closest("[data-mark]")?.getAttribute("class")?.replace("ed-m ", "").split(" ")[0], fg: hex(fg), bg: hex(bg), w: r2(wcag(fg, bg)), lc: r2(Math.abs(apca(fg, bg))), sw: r2(sw), eff: r2(sw * scaleOf(el)), filled: !!filled, boundary: bounds !== undefined };
  }).filter(Boolean);
  const lines = strokes.filter((s) => !s.filled), borders = strokes.filter((s) => s.filled);
  const stat = (xs, k) => ({ min: r2(Math.min(...xs.map((x) => x[k]))), median: r2(median(xs.map((x) => x[k]))) });
  out.contrast = {
    text: { n: tc.length, wcag: stat(tc, "w"), apca: stat(tc, "lc"), under4_5: tc.filter((x) => x.w < 4.5).length, underLc60: tc.filter((x) => x.lc < 60).length, underLc45: tc.filter((x) => x.lc < 45).length, worst: [...tc].sort((a, b) => a.w - b.w).slice(0, 6), under4_5Items: tc.filter((x) => x.w < 4.5).map((x) => ({ id: x.id, w: x.w, fg: x.fg, bg: x.bg })) },
    lines: { n: lines.length, wcag: stat(lines, "w"), apca: stat(lines, "lc"), under3: lines.filter((x) => x.w < 3).length, underLc30: lines.filter((x) => x.lc < 30).length, underLc15: lines.filter((x) => x.lc < 15).length, worst: [...lines].sort((a, b) => a.w - b.w).slice(0, 4), under3Items: lines.filter((x) => x.w < 3).map((x) => ({ cls: x.cls, w: x.w, fg: x.fg, bg: x.bg, boundary: x.boundary })) },
    borders: { n: borders.length, wcag: stat(borders, "w"), under3: borders.filter((x) => x.w < 3).length, underLc15: borders.filter((x) => x.lc < 15).length },
  };
  // colours: every painted fill and stroke, and text fills
  const cols = new Map();
  for (const el of svg.querySelectorAll("path,line,polyline,rect,circle,ellipse,polygon,text")) {
    if (visible(el, svg) < 0.02) continue;
    const cs = getComputedStyle(el);
    for (const v of [cs.fill, cs.stroke]) { const c = parse(v); if (c && c.a > 0.02) { const k = hex(c) + (c.a < 1 ? "/" + c.a : ""); cols.set(k, (cols.get(k) || 0) + 1); } }
  }
  const chroma = [...cols.keys()].map((k) => { const h = k.slice(0, 7); const c = { r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) }; return { k, ...oklch(c) }; });
  const chromatic = chroma.filter((c) => c.C > 0.04);
  out.colours = { distinct: cols.size, chromatic: chromatic.length, greys: chroma.length - chromatic.length, hueBins30: new Set(chromatic.map((c) => Math.round(c.h / 30) % 12)).size, top: [...cols.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10) };
  const sws = {}; for (const s of strokes) sws[s.sw] = (sws[s.sw] || 0) + 1;
  out.strokeWidths = { authored: sws, minEff: r2(Math.min(...strokes.map((s) => s.eff))), maxEff: r2(Math.max(...strokes.map((s) => s.eff))) };
  const fw = {}; for (const t of texts) { const k = getComputedStyle(t).fontSize + "/" + getComputedStyle(t).fontWeight; fw[k] = (fw[k] || 0) + 1; }
  out.textStyles = fw;
  if (SPEC.edFont) {
    // each label's advance width in the face under test against Geist, by canvas measureText at its size and weight
    const cv = document.createElement("canvas").getContext("2d");
    const ratios = texts.map((t) => { const cs = getComputedStyle(t); const f = `${cs.fontWeight} ${cs.fontSize} `;
      cv.font = f + SPEC.edFont; const a = cv.measureText(t.textContent.trim()).width; cv.font = f + '"Geist"'; const b = cv.measureText(t.textContent.trim()).width; return a / b; });
    out.widthRatio = { median: r2(median(ratios)), max: r2(Math.max(...ratios)), min: r2(Math.min(...ratios)) };
  }
  return out;
}

window.measureAll = () => [...document.querySelectorAll("#root > .c")].map((div) => measureOne(div, SPEC.deep.includes(div.dataset.key)));

// Share of the drawing's own box left empty: rasterise the SVG at natural size (longest side at most 2000 px)
// and count transparent pixels (the drawings paint no page background).
window.emptyShare = async (key) => {
  const svg = document.querySelector(`#root > .c[data-key="${key}"] svg`);
  const vb = svg.viewBox.baseVal;
  const k = Math.min(1, 2000 / Math.max(vb.width, vb.height));
  const w = Math.round(vb.width * k), h = Math.round(vb.height * k);
  const clone = svg.cloneNode(true); clone.setAttribute("width", w); clone.setAttribute("height", h); clone.removeAttribute("style");
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml" }));
  const img = new Image(); img.src = url; await img.decode();
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d"); ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data; let empty = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 8) empty++;
  return r2(empty / (w * h));
};
