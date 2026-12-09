/**
 * Effect UI views for scenes and boards: the `effect-diagram/ui` entry. Effect 4.2.0 ships Effect UI inside `effect`,
 * so the views live in the one package (DECISIONS 1).
 *
 * - `DiagramView` draws a scene as keyed SVG elements, so a new frame patches only the marks that changed; server
 *   rendering ships no script for a page that only shows diagrams, responsive ones included.
 * - `BoardView` mounts a `Board` session: pointer and key events go to `Board.input`, hit-testing is `Scene.hit`
 *   with 24 px press plates (no hit bands), a `ResizeObserver` feeds `Board.resize`, the palette is CSS custom
 *   properties.
 * - `Figure` is a static diagram that re-forms when its box resizes, animating between forms.
 *
 * The views paint inline (`fill:var(--ed-accent,#3764cd)`, both schemes through `light-dark()` for `auto` and
 * `attribute`), not with classes in a `style` element: happy-dom fails to hydrate one inside an `svg` (s1 F7; Chrome
 * 158 hydrates it). Gradients, patterns, filters and clips sit in the view's own `<defs>`, each id (`ed-fx-…`) a
 * hash of what it draws with its colours resolved, so views on one page share a definition only where they draw the
 * same, and a dark view never takes a light one's. A live session rides in the props through `Schema.declare`, never serialized, and the Model is
 * a change counter, the view's zoom and how far a build has played: hydration ships no scene. One element takes one
 * mount, so one mount on the board's box takes the pointer, the wheel, a pinch and the box's size.
 *
 * @stability experimental
 * @since 1.0.0
 */
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Queue from "effect/Queue"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { Command, Component, Mount, Subscription, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import type * as Board from "../Board.ts"
import * as Diagram from "../Diagram.ts"
import * as Digest from "../Digest.ts"
import { pressedAt, type Viewed, viewOf } from "../internal/board/board.ts"
import { mainMarks } from "../internal/drag/memory.ts"
import { num, safeHref } from "../internal/scene/svg.ts"
import {
  containerRules,
  describeMark,
  ident,
  picturePaint,
  placeholderPaint,
  safeCssValue
} from "../internal/scene/svg.ts"
import { safeText, stack } from "../internal/scene/svg.ts"
import type { DescribedMark } from "../internal/scene/svg.ts"
import {
  clipNode,
  drawnBy,
  effectsOf,
  fillNode,
  fillOf,
  filterNode,
  strokeOf,
  styledMark,
  writeNode
} from "../internal/scene/svgDefs.ts"
import type { Colour, DefNode } from "../internal/scene/svgDefs.ts"
import type * as Look from "../Look.ts"
import * as Motion from "../Motion.ts"
import type * as Png from "../Png.ts"
import * as Scene from "../Scene.ts"
import * as Text from "../Text.ts"

const HIDDEN = "position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap"
const ATTR_DARK_CSS = `[data-theme="dark"] .ed-root,.ed-root[data-theme="dark"]{color-scheme:dark}`
const FADED = 0.2

const memo = <K, V>(map: { get(k: K): V | undefined; set(k: K, v: V): unknown }, key: K, make: () => V): V => {
  let v = map.get(key)
  if (v === undefined) map.set(key, v = make())
  return v
}

const objIds = /*#__PURE__*/ new WeakMap<object, number>()
let nextObjId = 1
const objectId = (o: object): number => memo(objIds, o, () => nextObjId++)

const idOf = (key: string) => key.slice(key.indexOf("/") + 1)
const baseId = (key: string) => idOf(key).replace(/#\d+$/, "")
const titleOf = (scene: Scene.Scene, label?: string) => safeText(label ?? (scene.title || scene.type))
const attrThemeStyle = <Msg>(h: Html.H<Msg>, scheme: Look.Scheme | undefined) =>
  scheme === "attribute" ? h.el("style").children(ATTR_DARK_CSS) : undefined

interface Paints {
  readonly palette: Scene.Scene["palette"]
  readonly scheme: Look.Scheme
  /** The scene's gradients, patterns and effects. */
  readonly defs?: Scene.Defs | undefined
  /** What the view defines, by id, for its `<defs>`. */
  readonly defined?: Map<string, DefNode> | undefined
  /** Each gradient's and pattern's `url()`, by the name a fill gives it. */
  readonly fills?: ReadonlyMap<string, string> | undefined
}

/** A token through its variable, the scheme's safe colour the fallback; `auto`/`attribute` use `light-dark()`. */
const colour = (p: Paints, token: string, s: Scene.Swatch): string => {
  const light = safeCssValue(s.light) ? s.light : undefined
  const rawDark = s.dark ?? s.light
  const dark = safeCssValue(rawDark) ? rawDark : light
  const fallback = p.scheme === "light"
    ? light
    : p.scheme === "dark"
    ? dark
    : light !== undefined && dark !== undefined
    ? `light-dark(${light},${dark})`
    : light ?? dark
  return fallback === undefined ? `var(--ed-${ident(token)})` : `var(--ed-${ident(token)},${fallback})`
}

const paletteOf = (p: Paints, k: string | undefined) =>
  k !== undefined && Object.hasOwn(p.palette, k) ? p.palette[k] : undefined

const safePaint = (v: string | undefined, allowNone = false): string | undefined =>
  v !== undefined && ((allowNone && v === "none") || safeCssValue(v)) ? v : undefined

/**
 * A fill as painted: a token inline through its swatch, else an attribute, the `url()` of a gradient or a pattern it
 * names (a name the defs hold shadows a token) or a safe literal.
 */
const fillPaint = (p: Paints, f: string | undefined) => {
  const named = f === undefined ? undefined : p.fills?.get(f)
  if (named !== undefined) return { swatch: undefined, attr: named }
  const swatch = paletteOf(p, f)
  return { swatch, attr: swatch ? undefined : safePaint(f, true) }
}

/** A mark's paint: tokens inline, safe literals as attributes, matching `Svg.ts` validation (#17). */
const paintOf = (p: Paints, m: Scene.Mark, fill: string | undefined, fade: number) => {
  const { dash, fill: mf, opacity: mo = 1, stroke: ms, strokeWidth = 1 } = m.paint ?? {}
  const [f, s] = [mf ?? fill, ms === "none" ? undefined : ms]
  const [{ swatch: fs, attr: fillAttr }, ss, safeStroke] = [fillPaint(p, f), paletteOf(p, s), safePaint(s)]
  const css = [fs && f && `fill:${colour(p, f, fs)}`, ss && s && `stroke:${colour(p, s, ss)}`].filter(Boolean).join(";")
  const opacity = mo * fade
  return {
    style: css || undefined,
    fill: fillAttr,
    stroke: ss ? undefined : safeStroke,
    "stroke-width": (ss ?? safeStroke) !== undefined ? num(strokeWidth) : undefined,
    "stroke-dasharray": dash?.map(num).join(" ") || undefined,
    opacity: opacity === 1 ? undefined : num(opacity),
    transform: m.transform && matrix(m.transform)
  }
}

const matrix = (t: Scene.Matrix) => `matrix(${t.map(num).join(" ")})`

/** A definition's colour inline, as a mark's: a token through its variable, a safe literal as it is. */
const colourStyle = (p: Paints, c: Colour): string | undefined => {
  if (c.value === "none") return `${c.property}:none`
  // A tile painted with a gradient or a pattern could name its own: it takes no paint.
  if ((c.property === "fill" || c.property === "stroke") && fillOf(p.defs, c.value) !== undefined) return undefined
  const s = paletteOf(p, c.value)
  const v = s === undefined ? safePaint(c.value) : colour(p, c.value, s)
  return v === undefined ? undefined : `${c.property}:${v}`
}

/**
 * A definition the view writes once in its `<defs>`: its id. Ids on a page are shared by every view on it, so each
 * is a hash of what it draws, its colours resolved: two views share one only where it draws the same.
 */
const defineIn = (p: Paints, n: DefNode): string => {
  const id = `ed-fx-${
    Digest.ofLong(writeNode(n, (c) => {
      const style = colourStyle(p, c)
      return style === undefined ? "" : ` style="${style}"`
    }))
  }`
  p.defined?.set(id, n)
  return id
}

/** A scene's paints: its palette in a scheme, and each gradient and pattern defined, by the name a fill gives it. */
const paintsOf = (scene: Scene.Scene, scheme: Look.Scheme): Paints => {
  const p: Paints = { palette: scene.palette, scheme, defs: scene.defs, defined: new Map() }
  const fills = scene.defs?.fills
  if (fills === undefined) return p
  return {
    ...p,
    fills: new Map(Object.entries(fills).map(([name, def]) => [name, `url(#${defineIn(p, fillNode(def))})`]))
  }
}

/** A definition as an element, its colours inline. */
const defElement = <Msg>(h: Html.H<Msg>, p: Paints, n: DefNode, id?: string): View.ContainerBuilder<Msg> =>
  h.el(n.tag).attrs({ ...n.attrs, ...n.refs, id, style: n.colour === undefined ? undefined : colourStyle(p, n.colour) })
    .children((n.children ?? []).map((c) => defElement(h, p, c)))

/** What is drawn, inside its filter and its blend when it takes either. */
const wrapIn = <Msg>(
  h: Html.H<Msg>,
  p: Paints,
  inner: View.Content<Msg>,
  filter: DefNode | undefined,
  blend: Scene.BlendMode | undefined
) =>
  filter === undefined && (blend === undefined || blend === "normal") ? undefined : h.g.attrs({
    filter: filter === undefined ? undefined : `url(#${defineIn(p, filter)})`,
    style: blend === undefined || blend === "normal" ? undefined : `mix-blend-mode:${blend}`
  }).children(inner)

/**
 * A mark cut to its clip, with its effects and blend, as `Svg.ts` draws it: the clip inside its map, the effects and
 * the blend outside it; none when it takes none of them. `el` is the mark, drawn without its map when it is cut.
 */
const styledOf = <Msg>(h: Html.H<Msg>, p: Paints, m: Scene.Mark, el: View.Content<Msg>) => {
  const clipped = m.clip === undefined ? undefined : h.g.attrs({
    transform: m.transform && matrix(m.transform),
    "clip-path": `url(#${defineIn(p, clipNode(m.clip))})`
  }).children(el)
  const effects = effectsOf(p.defs, m.paint?.effect)
  const filter = effects.length === 0 ? undefined : filterNode(effects, Scene.bounds([m]), strokeOf(m))
  return wrapIn(h, p, clipped ?? el, filter, m.paint?.blend) ?? clipped
}

/** How the live board marks a part: faded by a pin, draggable, or in a presenter state. */
interface Marking {
  readonly fade: (part: string | undefined) => number
  readonly grab: (part: string | undefined) => boolean
  readonly held: string | undefined
}

/**
 * The cut of a picture drawn at `rect` to its box, as CSS `inset()` from the picture's own edges: a page holds many
 * boards, so no `<clipPath>` id is shared among them.
 */
const insetOf = (rect: Scene.Box, clip: NonNullable<Scene.Placed["clip"]>) => {
  const b = clip.box
  const [top, left] = [b.y - rect.y, b.x - rect.x]
  const [bottom, right] = [rect.y + rect.height - b.y - b.height, rect.x + rect.width - b.x - b.width]
  const round = clip.radius > 0 ? ` round ${num(clip.radius)}px` : ""
  return `;clip-path:inset(${num(top)}px ${num(right)}px ${num(bottom)}px ${num(left)}px${round})`
}

/** The mark as painted: a missing picture's placeholder in its dashed line, a picture with its opacity alone. */
const paintedAs = (p: Paints, m: Scene.Mark, d: DescribedMark): Scene.Mark =>
  d.tag === "placeholder" ? { ...m, paint: placeholderPaint(p.palette, m) } : d.tag === "image" ? picturePaint(m) : m

/** A picture's cut to its box as style, when it has one. */
const cutOf = (d: DescribedMark) => (d.tag === "image" && d.clip !== undefined ? insetOf(d.rect, d.clip) : "")

const markOf = <Msg>(h: Html.H<Msg>, p: Paints, m: Scene.Mark, face: string, k: Marking | undefined) => {
  const d = describeMark(m)
  // Only a draggable mark takes the touch: a swipe anywhere else scrolls the page (feature 62).
  const grab = k?.grab(m.part) === true
  const cursor = grab ? `;cursor:${k?.held === m.part ? "grabbing" : "grab"};touch-action:none` : ""
  const { style, ...paint } = paintOf(p, paintedAs(p, m, d), d.fill, k?.fade(m.part) ?? 1)
  const a = {
    "data-mark": safeText(m.id),
    "data-drag": grab ? "" : undefined,
    style: (style ?? "") + cursor + cutOf(d) || undefined,
    ...paint
  }
  switch (d.tag) {
    case "rect":
      return h.rect.attrs({ ...d.attrs, ...a })
    case "ellipse":
      return h.ellipse.attrs({ ...d.attrs, ...a })
    case "path":
      return h.path.attrs({ ...d.attrs, ...a })
    case "icon":
      return h.svgText.attrs({ ...d.attrs, ...a }).children(safeText(d.text))
    case "image":
      return h.image.attrs({ ...d.attrs, ...a })
    case "placeholder":
      return h.rect.attrs({ ...d.attrs, ...a })
    case "text":
      return h.svgText.attrs({
        ...a,
        ...d.attrs,
        "font-family": d.family === face || d.family === "" ? undefined : stack(d.family)
      }).children(d.spans.map((s) => h.tspan.attrs(s.attrs).children(safeText(s.text))))
    default:
      return d satisfies never
  }
}

interface Options {
  readonly label?: string | undefined
  readonly scheme?: Look.Scheme | undefined
  /** A presenter state per mark id, as `data-state`. */
  readonly state?: ReadonlyMap<string, string> | undefined
  /** `<desc>` with the description; the live and responsive views write it as HTML beside the drawing instead. */
  readonly desc?: boolean | undefined
  /** Width 100% up to the natural width (responsive and live views); a scene that scrolls keeps it as the least. */
  readonly fill?: boolean | undefined
  /** The live board: its marking, the selection's ring and the view's placement (zoom and pan). */
  readonly live?: { readonly marking: Marking; readonly ring: ReadonlyArray<string>; readonly zoom: Zoom } | undefined
  /** The live board's state per part (`selected`, `dragging`), on every mark of the part. */
  readonly parts?: ReadonlyMap<string, string> | undefined
}

const linkedMark = <Msg>(h: Html.H<Msg>, p: Paints, m: Scene.Mark, face: string, o: Options) => {
  const state = o.state?.get(m.id) ?? (m.part === undefined ? undefined : o.parts?.get(m.part))
  const styled = styledMark(m)
  const own = styled && m.clip !== undefined ? { ...m, transform: undefined } : m
  const node = markOf(h, p, own, face, o.live?.marking).attr("data-state", state)
  const drawn = (styled ? styledOf(h, p, m, node) : undefined) ?? node
  const href = m.link === undefined ? undefined : safeHref(m.link)
  return href === undefined
    ? drawn.key(m.id)
    : h.a.key(m.id).attrs({ href: safeText(href), rel: "noopener" }).children(drawn)
}

/**
 * The scene's nodes as elements: the camera, each group's run and each layer's a keyed `<g>` (a run's key counts the
 * runs of its kind and id before it), a posed mark with its own map.
 */
const nodesOf = <Msg>(
  h: Html.H<Msg>,
  p: Paints,
  all: ReadonlyArray<Scene.Nested>,
  face: string,
  o: Options,
  seen: Map<string, number>
): Array<View.Content<Msg>> =>
  all.map((n): View.Content<Msg> => {
    const run = (key: string) => {
      const k = seen.get(key) ?? 0
      seen.set(key, k + 1)
      return `${key}:${k}`
    }
    switch (n._tag) {
      case "Camera":
        return h.g.key(run("ed-camera")).attrs({ "data-camera": "", transform: matrix(n.transform) })
          .children(nodesOf(h, p, n.children, face, o, seen))
      case "Group": {
        const key = run(`ed-group:${n.id}`)
        const inner = h.g.attrs({
          "data-group": safeText(n.id),
          transform: n.transform && matrix(n.transform),
          opacity: n.opacity === undefined ? undefined : num(n.opacity),
          "clip-path": n.clip === undefined ? undefined : `url(#${defineIn(p, clipNode(n.clip))})`
        }).children(nodesOf(h, p, n.children, face, o, seen))
        if (n.effect === undefined && n.blend === undefined) return inner.key(key)
        const drawn = drawnBy(n.children, n.transform)
        const filter = filterNode(effectsOf(p.defs, n.effect), drawn.box, drawn.stroke)
        return (wrapIn(h, p, inner, filter, n.blend) ?? inner).key(key)
      }
      case "Layer":
        return h.g.key(run(`ed-layer:${n.id}`)).attrs({ "data-layer": safeText(n.id) })
          .children(nodesOf(h, p, n.children, face, o, seen))
      case "Posed":
        return linkedMark(h, p, { ...n.mark, transform: n.transform }, face, o)
      default:
        return linkedMark(h, p, n, face, o)
    }
  })

/** What the view defined, once each, by id; none when it defined nothing. */
const defsOf = <Msg>(h: Html.H<Msg>, p: Paints) =>
  p.defined === undefined || p.defined.size === 0
    ? undefined
    : h.el("defs").key("ed-defs").children([...p.defined].map(([id, n]) => defElement(h, p, n, id).key(id)))

/** The canvas, in its colour or in the gradient or pattern the defs name `canvas`. */
const canvasOf = <Msg>(h: Html.H<Msg>, p: Paints, canvas: Scene.Swatch) => {
  const named = p.fills?.get("canvas")
  return h.rect.attrs(
    named === undefined
      ? { width: "100%", height: "100%", style: `fill:${colour(p, "canvas", canvas)}` }
      : { width: "100%", height: "100%", fill: named }
  )
}

const svgOf = <Msg>(h: Html.H<Msg>, scene: Scene.Scene, o: Options) => {
  const p = paintsOf(scene, o.scheme ?? "light")
  const face = scene.marks.find((m): m is Scene.Text => m._tag === "Text")?.font.family ?? ""
  const live = o.live
  const marks = nodesOf(h, p, Scene.nested(scene), face, o, new Map())
  const [width, height] = [scene.width * scene.fit.scale, scene.height * scene.fit.scale]
  const scrolls = scene.fit.given !== undefined && width > scene.fit.given + 0.5
  const fill = o.fill === true
  const title = titleOf(scene, o.label)
  const sizing = fill
    ? `;max-width:${num(width)}px;${scrolls ? `min-width:${num(width)}px;` : ""}height:auto;display:block`
    : ""
  const canvas = paletteOf(p, "canvas")
  const z = live?.zoom
  const transform = z !== undefined && (z.scale !== 1 || z.x !== 0 || z.y !== 0)
    ? `translate(${num(z.x)} ${num(z.y)}) scale(${num(z.scale)})`
    : undefined
  const accent = paletteOf(p, "accent")
  const rings = live?.ring.flatMap((part) => {
    const b = boxesOf(scene).get(part)?.box
    if (b === undefined) return []
    const style = `stroke:${accent ? colour(p, "accent", accent) : "#3764cd"};stroke-width:2;stroke-dasharray:5 3`
    const box = { x: num(b.x - 4), y: num(b.y - 4), width: num(b.width + 8), height: num(b.height + 8), rx: "6" }
    return [h.rect.key(`ed-ring:${part}`).attrs({ ...box, fill: "none", style })]
  })
  const schemeCss =
    { auto: ";color-scheme:light dark", attribute: ";color-scheme:light", light: "", dark: "" }[p.scheme]
  return h.svg.attrs({
    xmlns: "http://www.w3.org/2000/svg",
    class: "ed-root",
    viewBox: `0 0 ${num(scene.width)} ${num(scene.height)}`,
    width: fill ? "100%" : num(width),
    height: fill ? undefined : num(height),
    style: `font-family:${stack(face)};stroke-linejoin:round;paint-order:stroke${schemeCss}${sizing}`,
    role: "img",
    "aria-label": title
  }).children(
    h.el("title").children(title),
    o.desc !== false && scene.description !== "" && h.el("desc").children(safeText(scene.description)),
    defsOf(h, p),
    canvas !== undefined && canvasOf(h, p, canvas),
    live === undefined ? marks : h.g.attrs({ class: "ed-plane", transform }).children(marks, rings)
  )
}

/** A table row's cells: split at the pipes no backslash escapes, the outer pipes dropped. */
const cellsOf = (line: string): ReadonlyArray<string> =>
  line.replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"))

/** A delimiter row's alignment per column, when the line is one for `n` columns. */
const alignsOf = (line: string | undefined, n: number) => {
  const cells = line?.includes("-") === true ? cellsOf(line) : []
  return cells.length === n && cells.every((c) => /^:?-+:?$/.test(c))
    ? cells.map((c) => (c.endsWith(":") ? (c[0] === ":" ? "center" : "right") : c[0] === ":" ? "left" : undefined))
    : undefined
}

const BLOCK = /^(#{1,6}([ \t]|$)|[-*+][ \t]|\d{1,9}[.)][ \t])/
/** A list item: its indent, its bullet or number and delimiter, the spaces after, its text. */
const ITEM = /^( *)(?:([-*+])|(\d{1,9})([.)]))( {1,4}|[ \t]+)(.*)$/

/**
 * Markdown's blocks as its view writes them, the words as they are: paragraphs, headings from h3, lists (nested by
 * indent, each item's lines those indented to its text or lazily continuing it) and tables.
 */
const blocks = <Msg>(h: Html.H<Msg>, raw: ReadonlyArray<string>): Array<View.Content<Msg>> => {
  const lines = raw.map((l) => l.trim())
  const indent = (j: number) => raw[j]?.search(/\S/) ?? -1
  const out: Array<View.Content<Msg>> = []
  let text: Array<string> = []
  const flush = () => {
    if (text.length > 0) out.push(h.p.children(text.join("\n")))
    text = []
  }
  const readList = (start: number, first: RegExpExecArray): number => {
    const mark = first[2] ?? first[4]
    const items: Array<Array<string>> = []
    let col = 0
    // The next item: one with the same mark, not inside the last item's text.
    const sibling = (j: number) => {
      const it = ITEM.exec(raw[j] ?? "")
      return it !== null && (it[2] ?? it[4]) === mark && (items.length === 0 || indent(j) < col) ? it : undefined
    }
    let i = start
    for (; i < lines.length; i++) {
      const it = sibling(i)
      if (it !== undefined) {
        col = it[0].length - (it[6] ?? "").length
        items.push([it[6] ?? ""])
      } else if (lines[i] === "") {
        // A blank line ends the list, unless more of the item or its next item follows.
        const next = lines.findIndex((l, j) => j > i && l !== "")
        if (next < 0 || (sibling(next) === undefined && indent(next) < col)) break
        items.at(-1)?.push("")
      } else if (indent(i) >= col) items.at(-1)?.push((raw[i] ?? "").slice(col))
      else if (lines[i - 1] !== "" && !BLOCK.test(lines[i] ?? "")) items.at(-1)?.push(lines[i] ?? "")
      else break
    }
    const lis = items.map((xs) => h.li.children(blocks(h, xs)))
    out.push(
      first[3] === undefined ? h.ul.children(lis) : h.ol.attr("start", String(Number(first[3]))).children(lis)
    )
    return i - 1
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ""
    const heading = /^(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?$/.exec(line)
    const item = ITEM.exec(raw[i] ?? "")
    const head = line.includes("|") ? cellsOf(line) : []
    const aligns = head.length === 0 ? undefined : alignsOf(lines[i + 1], head.length)
    if (line === "") flush()
    else if (heading !== null) {
      flush()
      out.push(h.el(`h${Math.min(6, (heading[1] ?? "").length + 2)}`).children(heading[2] ?? ""))
    } else if (item !== null && (text.length === 0 || item[3] === undefined || Number(item[3]) === 1)) {
      flush()
      i = readList(i, item)
    } else if (aligns !== undefined) {
      flush()
      const row = (cells: ReadonlyArray<string>, th: boolean) =>
        h.tr.children(cells.map((c, j) => (th ? h.th : h.td).style({ textAlign: aligns[j] }).children(c)))
      const body = []
      for (i += 2; i < lines.length && lines[i] !== "" && !BLOCK.test(lines[i] ?? ""); i++) {
        body.push(row(cellsOf(lines[i] ?? ""), false))
      }
      out.push(h.table.children(h.thead.children(row(head, true)), h.tbody.children(body)))
      i--
    } else text.push(line)
  }
  flush()
  return out
}

/**
 * The description as HTML for a screen reader (feature 52), as Markdown writes it (`blocks`): no parser, so a page
 * with a drawing carries none. Hidden from sight.
 */
const said = <Msg>(h: Html.H<Msg>, scene: Scene.Scene) =>
  scene.description === ""
    ? undefined
    : h.div.attrs({ class: "ed-said", style: HIDDEN }).children(blocks(h, safeText(scene.description).split("\n")))

/**
 * A scene as an `svg` element with title, description and a viewBox.
 * @stability experimental
 */
export const DiagramView = <Msg>(
  h: Html.H<Msg>,
  scene: Scene.Scene,
  options?: {
    readonly label?: string | undefined
    readonly scheme?: Look.Scheme | undefined
    readonly state?: ReadonlyMap<string, string> | undefined
  }
): View.Content<Msg> => svgOf(h, scene, options ?? {})

/** The forms, each shown by a container query on the box's width; the first from no width at all. */
const forms = <Msg>(
  h: Html.H<Msg>,
  drawings: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>,
  o: Options
) => {
  const { css, entries } = containerRules(drawings, (_q, i, sorted) => {
    // Named for the drawing's breakpoints: a drawing beside it on the page with others takes none of its rules.
    const scope = sorted.map((d) => num(d.from).replace(".", "_")).join("-")
    return `ed-r${i}-${scope}`
  })
  return [
    h.el("style").children(css),
    ...entries.map(({ item, name }) =>
      h.div.key(name).attrs({ class: name }).children(svgOf(h, item.scene, { ...o, fill: true, desc: false }))
    )
  ]
}

/**
 * Every form of a drawing, switched by container queries: responsive with no client script.
 * @stability experimental
 */
export const Responsive = <Msg>(
  h: Html.H<Msg>,
  drawings: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>,
  options?: { readonly label?: string | undefined; readonly scheme?: Look.Scheme | undefined }
): View.Content<Msg> => {
  const last = drawings.at(-1)
  return h.div.attrs({ class: "ed-responsive", style: "container-type:inline-size" })
    .children(forms(h, drawings, options ?? {}), attrThemeStyle(h, options?.scheme), last && said(h, last.scene))
}

// THE LIVE BOARD ---------------------------------------------------------------------------------------------------

/** The view's own placement: a scale about the drawing's origin, then a move, in scene units. */
interface Zoom {
  readonly x: number
  readonly y: number
  readonly scale: number
}
const UNZOOMED: Zoom = { x: 0, y: 0, scale: 1 }
/** A zoom in words, for the live region. */
const zoomSaid = (z: Zoom) => `Zoomed to ${Math.round(z.scale * 100)}%.`

/** Zoomed by `by` about a point of the box, between 1 and 8 times, and panned so a quarter of the room still shows it. */
const zoomed = (z: Zoom, scene: Scene.Scene, by: number, at: Scene.Point, pan: Scene.Point = { x: 0, y: 0 }): Zoom => {
  if (!Number.isFinite(by) || by <= 0 || !Number.isFinite(z.scale) || z.scale <= 0) return z
  const scale = Math.min(8, Math.max(1, z.scale * by))
  const k = scale / z.scale
  const clamp = (v: number, size: number) => Math.min(size * 0.75, Math.max(size / 4 - size * scale, v))
  const nx = clamp(at.x - (at.x - z.x) * k + pan.x, scene.width)
  const ny = clamp(at.y - (at.y - z.y) * k + pan.y, scene.height)
  return Number.isFinite(nx) && Number.isFinite(ny) ? { scale, x: nx, y: ny } : z
}

/** What the view needs of a board; a `Board` is one, whatever its model, and `viewOf` reads the rest. */
interface Session {
  readonly input: (event: Board.Input) => Effect.Effect<void>
  readonly resize: (width: number, sizes?: Readonly<Record<string, Board.Size>>) => Effect.Effect<void>
}
const isSession = (u: unknown): u is Session => typeof u === "object" && u !== null && viewOf(u) !== undefined

/**
 * A part of the live board a page passes under its name only when it uses it (`zoom`, `build`, `cards` and `copy`
 * make them), so a board that never zooms, builds, shows cards or copies loads none of their code.
 * @stability experimental
 */
export interface BoardFeature<Name extends string> {
  readonly _tag: Name
}

type CopyFn = (v: Viewed, scheme: Look.Scheme | undefined) => Effect.Effect<LiveMessage>

/** What a feature adds to the live board: its value carries its code, which only the view reads. */
interface Code {
  readonly zoomed?: typeof zoomed
  readonly gestures?: typeof Gestures
  readonly walk?: (scene: Scene.Scene) => Motion.Timeline
  readonly cards?: <Msg>(h: Html.H<Msg>, scene: Scene.Scene, z: Zoom) => ReadonlyArray<View.Content<Msg>>
  readonly copy?: CopyFn
}
const featureOf = <Name extends string>(_tag: Name, code: Code): BoardFeature<Name> => ({ _tag, ...code })
const isFeature = <Name extends string>(u: unknown): u is BoardFeature<Name> & Code =>
  typeof u === "object" && u !== null && "_tag" in u
const optFeature = <Name extends string>(expected: string) =>
  Schema.optional(Schema.declare(isFeature<Name>, { expected }))

const Keys = ["Space", "Enter", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"] as const
const Key = /*#__PURE__*/ Schema.Literals(Keys)
const Scheme = /*#__PURE__*/ Schema.Literals(["light", "dark", "attribute", "auto"])
const Phase = /*#__PURE__*/ Schema.Literals(["Down", "Move", "Up", "Cancel"])
const Size = /*#__PURE__*/ Schema.Struct({
  width: /*#__PURE__*/ Schema.optional(Schema.Finite),
  height: /*#__PURE__*/ Schema.optional(Schema.Finite)
})
const Sizes = /*#__PURE__*/ Schema.Record(Schema.String, Size)
const POINTER = { phase: Phase, x: Schema.Finite, y: Schema.Finite, pointer: Schema.Finite }
const KEY_ARGS = { key: Key, shift: Schema.Boolean }
const RESIZE_ARGS = { width: Schema.Finite, sizes: Sizes }
const COPY_ARGS = { scheme: /*#__PURE__*/ Schema.optional(Scheme) }

const LiveProps = /*#__PURE__*/ Schema.Struct({
  board: /*#__PURE__*/ Schema.declare(isSession, { expected: "Board" }),
  scheme: /*#__PURE__*/ Schema.optional(Scheme),
  label: /*#__PURE__*/ Schema.optional(Schema.String),
  zoom: /*#__PURE__*/ optFeature<"Zoom">("zoom"),
  build: /*#__PURE__*/ optFeature<"Build">("build"),
  cards: /*#__PURE__*/ optFeature<"Cards">("cards"),
  copy: /*#__PURE__*/ optFeature<"Copy">("copy")
})

/**
 * The board's messages, points in the drawing's box (the viewBox, before the view's zoom). `TestBoard` answers for
 * the gesture mount with them, as plain objects.
 */
const LiveMessage = /*#__PURE__*/ UiSchema.TaggedEnum({
  Pointed: POINTER,
  Pressed: KEY_ARGS,
  Zoomed: { by: Schema.Finite, x: Schema.Finite, y: Schema.Finite },
  Unzoomed: {},
  Focused: {},
  Resized: RESIZE_ARGS,
  Changed: {},
  Ticked: { delta: Schema.Finite },
  Copy: {},
  Copied: { said: Schema.String }
})
type LiveMessage = typeof LiveMessage.Type

/** The session's Commands, made once per session, since a Command's body reaches only what it closes over. */
const commands = /*#__PURE__*/ new WeakMap<Session, ReturnType<typeof commandsFor>>()
const commandsFor = (board: Session) => ({
  pointer: Command.make(
    "BoardPointer",
    { args: POINTER },
    ({ phase, x, y, pointer }) => board.input({ _tag: phase, at: { x, y }, pointer }).pipe(Effect.as(Component.noop))
  ),
  key: Command.make(
    "BoardKey",
    { args: KEY_ARGS },
    ({ key, shift }) => board.input({ _tag: "Key", key, shift }).pipe(Effect.as(Component.noop))
  ),
  resize: Command.make(
    "BoardResize",
    { args: RESIZE_ARGS },
    ({ width, sizes }) =>
      board.resize(width, Object.keys(sizes).length === 0 ? undefined : sizes).pipe(Effect.as(Component.noop))
  )
})
const commandsOf = (board: Session) => memo(commands, board, () => commandsFor(board))

const makeCopyCommand = (v: Viewed, write: CopyFn) =>
  Command.make("BoardCopy", { args: COPY_ARGS, mode: "switch" }, ({ scheme }) => write(v, scheme))
const copyCommands = /*#__PURE__*/ new WeakMap<Session, WeakMap<object, ReturnType<typeof makeCopyCommand>>>()
const copyCommandOf = (board: Session, v: Viewed, write: CopyFn) =>
  memo(memo(copyCommands, board, () => new WeakMap()), write, () => makeCopyCommand(v, write))

const SAID = { held: "Arrow keys choose a place, Space drops, Escape cancels.", picked: "Space picks it up." }

const reasonOf = (e: unknown): string =>
  typeof e === "object" && e !== null && "reason" in e ? String(e.reason) : e instanceof Error ? e.message : String(e)

/**
 * Feature 65: the picture on the clipboard as a PNG. The clipboard's write starts first, inside the key's listener and
 * its user activation, with the image as a promise the PNG settles; then the page's `copy` makes the PNG.
 */
const copied = (png: () => Effect.Effect<Uint8Array, Png.PngError | Text.FontError>): Effect.Effect<LiveMessage> =>
  Effect.suspend(() => {
    const clipboard = globalThis.navigator?.clipboard
    if (clipboard === undefined || typeof ClipboardItem !== "function") {
      return Effect.succeed(LiveMessage.Copied({ said: "Couldn't copy the picture: this page has no clipboard." }))
    }
    let [made, failed] = [(_: Blob) => {}, (_: unknown) => {}]
    let settled = false
    // ClipboardItem takes the image as a Promise, made here so the write can start before the PNG exists.
    // @effect-diagnostics-next-line newPromise:off
    const image = new Promise<Blob>((resolve, reject) => ([made, failed] = [resolve, reject]))
    let written: Promise<void>
    try {
      written = clipboard.write([new ClipboardItem({ "image/png": image })])
    } catch (e) {
      settled = true
      failed(e)
      return Effect.succeed(LiveMessage.Copied({ said: `Couldn't copy the picture: ${reasonOf(e)}` }))
    }
    // A PNG that fails rejects the write too; the PNG's failure is the one told.
    written.catch(() => undefined)
    return png().pipe(
      Effect.flatMap((bytes) => {
        settled = true
        made(new Blob([bytes.slice()], { type: "image/png" }))
        return Effect.tryPromise({ try: () => written, catch: reasonOf })
      }),
      Effect.onExit((exit) =>
        Exit.isSuccess(exit) || settled
          ? Effect.void
          : Effect.sync(() => {
            settled = true
            failed(Cause.squash(exit.cause))
          })
      ),
      Effect.match({
        onSuccess: () => LiveMessage.Copied({ said: "Picture copied." }),
        onFailure: (e) => LiveMessage.Copied({ said: `Couldn't copy the picture: ${reasonOf(e)}` })
      })
    )
  })

/** The part's words for the live region: its label; else a line's, from one end's words to the other's; else its id. */
const labelOf = (scene: Scene.Scene, part: string): string => {
  const all = boxesOf(scene)
  const name = (key: string) => {
    const l = all.get(key)?.label ?? key
    return l === key ? idOf(key) : l
  }
  const end = (id: string) => name([...all.keys()].find((k) => idOf(k) === id && !k.includes("->")) ?? id)
  const [from = "", to] = baseId(part).split("->")
  return name(part) !== idOf(part) || to === undefined ? name(part) : `the line from ${end(from)} to ${end(to)}`
}

/** What changed, in words: the place a drop lands, the part held, the part pinned or selected, or the pin let go. */
const sayOf = (s: Board.State<unknown>, v: Viewed, gone: string | undefined): string => {
  if (s.interaction._tag === "Dragging") {
    return s.interaction.frame.choice?.label ?? `Holding ${labelOf(s.scene, s.interaction.part)}. ${SAID.held}`
  }
  const part = s.selection[0]
  const cap = (t: string) => t.replace(/^the line /, "The line ")
  if (part !== undefined) {
    const suffix = v.pin ? ", pinned." : v.moves(part) ? ` selected. ${SAID.picked}` : " selected."
    return cap(`${labelOf(s.scene, part)}${suffix}`)
  }
  return v.pin && gone !== undefined ? cap(`${labelOf(s.scene, gone)}, unpinned.`) : ""
}

/** Each part's role and box (all its marks), in reading order, once per scene. */
const boxes = /*#__PURE__*/ new WeakMap<
  Scene.Scene,
  Map<string, { readonly role: Scene.Role; readonly label: string; readonly box: Scene.Box }>
>()
const boxesOf = (scene: Scene.Scene) => memo(boxes, scene, () => new Map(Scene.parts(scene).map((p) => [p.part, p])))

const contains = (outer: Scene.Box, inner: Scene.Box) =>
  outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.width >= inner.x + inner.width &&
  outer.y + outer.height >= inner.y + inner.height

/** The parts a pin keeps lit: the part, the lines that touch it (stripping `#N` duplicate suffix, #18), its holders. */
const tiesOf = (scene: Scene.Scene, part: string): ReadonlySet<string> => {
  const keep = new Set([part])
  const all = boxesOf(scene)
  const partBase = baseId(part)
  const partEnds = partBase.split("->")
  const box = all.get(part)?.box
  for (const [key, { role, box: b }] of all) {
    const id = baseId(key)
    const [from, to] = id.split("->")
    const touches = to !== undefined ? from === partBase || to === partBase : partEnds.includes(id)
    if (touches || ((role === "group" || role === "lane") && box !== undefined && contains(b, box))) keep.add(key)
  }
  for (const key of [...keep]) {
    const [from, to] = baseId(key).split("->")
    if (to !== undefined && key !== part) {
      for (const k of all.keys()) if (baseId(k) === from || baseId(k) === to) keep.add(k)
    }
  }
  for (const m of scene.marks) if (m.part !== undefined && m.parts?.includes(part)) keep.add(m.part)
  return keep
}

const ties = /*#__PURE__*/ new WeakMap<Scene.Scene, Map<string, ReadonlySet<string>>>()
const tied = (scene: Scene.Scene, part: string) =>
  memo(memo(ties, scene, () => new Map()), part, () => tiesOf(scene, part))

/** Every form of a board given no width, drawn once per diagram, look and object model with the board's text metrics. */
type Forms = ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
const drawings = /*#__PURE__*/ new WeakMap<object, WeakMap<object, WeakMap<object, Forms>>>()
const formsOf = (v: Viewed): Forms =>
  v.drawing((diagram, model, look, services) => {
    const compute = (): Forms =>
      Effect.runSync(
        Effect.provideContext(Diagram.responsive(diagram)(model, { look, min: 320, max: 1440 }), services)
      ).map((d) => ({ from: d.from, scene: d.drawn.scene }))
    if (typeof model !== "object" || model === null) return compute()
    const byLook = memo(drawings, diagram, () => new WeakMap())
    const byModel = memo(byLook, look, () => new WeakMap())
    return memo(byModel, model, compute)
  })

/**
 * The pointer on the board's box in drawing units, captured for a press; the box's width and the measured copies of
 * the page's cards; with a zoom, Control or Command with the wheel, and two fingers. Distinct mount names avoid
 * Effect UI `Mount.makeStream` collisions when toggling `zoom`.
 */
const gestures = (name: string, pinch?: typeof pinchOf) =>
  Mount.makeStream(name, {}, (node: unknown) =>
    Stream.callback<LiveMessage>((queue) => {
      if (typeof HTMLElement === "undefined" || !(node instanceof HTMLElement)) return Effect.void
      return Effect.acquireRelease(
        Effect.sync(() => listen(node, (m) => Queue.offerUnsafe(queue, m), pinch)),
        (stop) => Effect.sync(stop)
      )
    }))
const Gestures = /*#__PURE__*/ gestures("BoardGestures")

const sameSizes = (a: Readonly<Record<string, Board.Size>>, b: Readonly<Record<string, Board.Size>>): boolean => {
  const ka = Object.keys(a)
  if (ka.length !== Object.keys(b).length) return false
  return ka.every((k) => a[k]?.width === b[k]?.width && a[k]?.height === b[k]?.height)
}

const listen = (node: HTMLElement, send: (m: LiveMessage) => void, pinch: typeof pinchOf | undefined) => {
  // The viewBox drawn into the shown form's box with `xMidYMid meet`: one scale, centred. A hidden form is 0 wide.
  const at = (cx: number, cy: number) => {
    const svg = [...node.querySelectorAll<SVGSVGElement>("svg.ed-root")].find((s) => s.clientWidth > 0)
    if (svg === undefined) return { x: cx, y: cy }
    const [r, v] = [svg.getBoundingClientRect(), svg.viewBox.baseVal]
    if (r.width <= 0 || r.height <= 0 || v.width <= 0 || v.height <= 0) return { x: 0, y: 0 }
    const k = Math.max(v.width / r.width, v.height / r.height)
    if (!Number.isFinite(k) || k <= 0) return { x: 0, y: 0 }
    return { x: (cx - r.left - (r.width - v.width / k) / 2) * k, y: (cy - r.top - (r.height - v.height / k) / 2) * k }
  }
  const point = (e: PointerEvent, phase: "Down" | "Move" | "Up" | "Cancel") =>
    send(LiveMessage.Pointed({ phase, ...at(e.clientX, e.clientY), pointer: e.pointerId }))
  const two = pinch?.(at, send)
  const active = new Set<number>()
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return
    try {
      node.setPointerCapture?.(e.pointerId)
    } catch {
      // Synthetic or unattached pointer events may reject capture.
    }
    active.add(e.pointerId)
    if (two?.take(e) === true) return
    point(e, "Down")
  }
  const move = (e: PointerEvent) => two?.take(e) === true || point(e, "Move")
  const end = (e: PointerEvent) => {
    active.delete(e.pointerId)
    if (two?.take(e) === true) return
    point(e, e.type === "pointerup" ? "Up" : "Cancel")
  }
  const leave = (e: PointerEvent) => {
    if (active.size === 0) send(LiveMessage.Pointed({ phase: "Cancel", x: 0, y: 0, pointer: e.pointerId }))
  }
  let width = -1
  let lastSizes: Readonly<Record<string, Board.Size>> = {}
  const observer = typeof ResizeObserver === "undefined"
    ? undefined
    : new ResizeObserver((entries) => {
      const w = Math.round(entries[0]?.contentRect.width ?? 0)
      const sizes: Record<string, Board.Size> = {}
      for (const copy of node.querySelectorAll<HTMLElement>("[data-measure]")) {
        const r = copy.getBoundingClientRect()
        const key = copy.dataset["measure"] ?? ""
        if (key !== "") sizes[key] = { width: r.width, height: r.height }
      }
      if (w > 0 && (w !== width || !sameSizes(sizes, lastSizes))) {
        width = w
        lastSizes = sizes
        send(LiveMessage.Resized({ width: w, sizes }))
      }
    })
  observer?.observe(node)
  const listening = new AbortController()
  const { signal } = listening
  signal.addEventListener("abort", () => observer?.disconnect())
  const on = [
    ["pointerdown", down],
    ["pointermove", move],
    ["pointerup", end],
    ["pointercancel", end],
    ["lostpointercapture", end],
    ["pointerleave", leave]
  ] as const
  for (const [name, f] of on) node.addEventListener(name, f, { signal })
  if (two !== undefined) node.addEventListener("wheel", two.wheel, { passive: false, signal })
  return () => listening.abort()
}

/** A zoom's gestures: Control or Command with the wheel; a second finger cancels the first's press; 3rd+ ignored. */
const pinchOf = (at: (cx: number, cy: number) => Scene.Point, send: (m: LiveMessage) => void) => {
  const points = new Map<number, { x: number; y: number }>()
  let pinch: number | undefined
  const spread = () => {
    const [a, b] = [...points.values()]
    return a && b ? { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : undefined
  }
  const isEnd = (t: string) => t === "pointerup" || t === "pointercancel" || t === "lostpointercapture"
  const onDown = (e: PointerEvent): boolean => {
    if (points.size >= 2) return true
    points.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (points.size !== 2) return false
    for (const id of points.keys()) {
      if (id !== e.pointerId) send(LiveMessage.Pointed({ phase: "Cancel", x: 0, y: 0, pointer: id }))
    }
    pinch = spread()?.d ?? 0
    return true
  }
  /** Whether a pinch takes the pointer's event. */
  const take = (e: PointerEvent): boolean => {
    const was = pinch !== undefined
    if (isEnd(e.type)) {
      if (points.delete(e.pointerId) && points.size < 2) pinch = undefined
      return was
    }
    if (e.type === "pointerdown") return onDown(e)
    if (!points.has(e.pointerId)) return was
    points.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const s = e.type === "pointermove" && pinch !== undefined ? spread() : undefined
    if (s === undefined || pinch === undefined) return was
    const by = pinch > 0 && s.d > 0 ? s.d / pinch : 0
    if (Number.isFinite(by) && by > 0) send(LiveMessage.Zoomed({ by, ...at(s.x, s.y) }))
    pinch = s.d
    return true
  }
  const wheel = (e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    const by = Math.exp(-e.deltaY / 200)
    if (Number.isFinite(by) && by > 0) send(LiveMessage.Zoomed({ by, ...at(e.clientX, e.clientY) }))
  }
  return { take, wheel }
}

const Zooming = /*#__PURE__*/ gestures("BoardZoomGestures", pinchOf)

const keyOf = (key: string, shift: boolean, zoom: boolean, scene: Scene.Scene): LiveMessage | undefined => {
  const k = key === " " ? "Space" : key
  if (zoom && (k === "+" || k === "=")) return LiveMessage.Zoomed({ by: 1.25, x: scene.width / 2, y: scene.height / 2 })
  if (zoom && (k === "-" || k === "_")) return LiveMessage.Zoomed({ by: 0.8, x: scene.width / 2, y: scene.height / 2 })
  if (zoom && k === "0") return LiveMessage.Unzoomed()
  // Tab stays the browser's: focus moves on, and the arrow keys walk the parts instead.
  const board = Keys.find((x) => x === k)
  return board === undefined ? undefined : LiveMessage.Pressed({ key: board, shift })
}

const onFocusedLink = (): boolean =>
  typeof document !== "undefined" && document.activeElement?.closest?.("a[href]") != null

/** The live board component, which `BoardView` writes. */
const Live = /*#__PURE__*/ Html.component({
  name: "DiagramBoard",
  props: LiveProps,
  model: /*#__PURE__*/ Schema.Struct({
    seen: Schema.Finite,
    zoom: /*#__PURE__*/ Schema.Struct({ x: Schema.Finite, y: Schema.Finite, scale: Schema.Finite }),
    pan: /*#__PURE__*/ Schema.optional(
      /*#__PURE__*/ Schema.Struct({ x: Schema.Finite, y: Schema.Finite, pointer: Schema.Finite })
    ),
    walk: /*#__PURE__*/ Schema.optional(Schema.Finite),
    /** The part the live region last named as selected, and its words. */
    last: /*#__PURE__*/ Schema.optional(Schema.String),
    said: Schema.String,
    /** The part a drag held at the last change, and the words of what a drop would land on (none: it goes back). */
    held: /*#__PURE__*/ Schema.optional(Schema.String),
    lands: /*#__PURE__*/ Schema.optional(Schema.String)
  }),
  message: LiveMessage
}).make({
  init: ($) => ({ seen: 0, zoom: UNZOOMED, walk: $.props.build === undefined ? undefined : 0, said: "" }),
  update: {
    Pointed: ($, { phase, x, y, pointer }) => {
      const scene = viewOf($.props.board)?.onScreen()
      const by = $.props.zoom?.zoomed
      const at = Scene.fromSpace({ ...$.model.zoom, rotate: 0 }, { x, y })
      const run = $.run(commandsOf($.props.board).pointer.make({ phase, x: at.x, y: at.y, pointer }))
      const pan = $.model.pan
      // A press on the ground of a board that zooms pans it; a reader's press ends a build (feature 58).
      if (
        phase === "Down" && pan === undefined && by !== undefined && scene !== undefined &&
        pressedAt(scene, at) === undefined
      ) {
        return run.evolve({ pan: { x, y, pointer }, walk: undefined })
      }
      if (pan !== undefined && pan.pointer === pointer && scene !== undefined && by !== undefined) {
        const next = by($.model.zoom, scene, 1, { x: 0, y: 0 }, { x: x - pan.x, y: y - pan.y })
        return phase === "Move" ? $.evolve({ zoom: next, pan: { x, y, pointer } }) : run.evolve({ pan: undefined })
      }
      // A pointer cancelled puts a held part back, as Escape does.
      if (phase === "Cancel") return run.evolve({ lands: undefined })
      return phase === "Down" ? run.evolve({ walk: undefined }) : run
    },
    Pressed: ($, { key, shift }) =>
      $.run(commandsOf($.props.board).key.make({ key, shift }))
        .evolve({ walk: undefined, lands: (l) => (key === "Escape" ? undefined : l) }),
    Zoomed: ($, { by, x, y }) => {
      const scene = viewOf($.props.board)?.onScreen()
      const zoomBy = $.props.zoom?.zoomed
      const zoom = scene === undefined || zoomBy === undefined ? undefined : zoomBy($.model.zoom, scene, by, { x, y })
      if (zoom === undefined) return $.model
      const changedPct = Math.round(zoom.scale * 100) !== Math.round($.model.zoom.scale * 100)
      return changedPct ? $.evolve({ zoom, said: zoomSaid(zoom) }) : $.evolve({ zoom })
    },
    Unzoomed: ($) => $.evolve({ zoom: UNZOOMED, said: zoomSaid(UNZOOMED) }),
    // Focus from the keyboard (Tab) announces key navigation only when at least one part moves.
    Focused: ($) => {
      const v = viewOf($.props.board)
      const hasMovable = v !== undefined && [...mainMarks(v.state().scene).keys()].some(v.moves)
      return hasMovable ? $.evolve({ said: `Arrow keys choose a part. ${SAID.picked}` }) : $.model
    },
    Copy: ($) => {
      const v = viewOf($.props.board)
      const write = $.props.copy?.copy
      return v === undefined || write === undefined
        ? $.model
        : $.run(copyCommandOf($.props.board, v, write).make({ scheme: $.props.scheme }))
    },
    Copied: ($, { said }) => $.evolve({ said }),
    Resized: ($, { width, sizes }) => $.run(commandsOf($.props.board).resize.make({ width, sizes })),
    Changed: ($) => {
      const seen = $.model.seen + 1
      const v = viewOf($.props.board)
      const s = v?.state()
      if (v === undefined || s === undefined) return $.evolve({ seen })
      const { held, last } = $.model
      const drag = s.interaction._tag === "Dragging" ? s.interaction : undefined
      const part = drag === undefined ? s.selection[0] : undefined
      const choice = drag?.frame.choice
      // A drag just ended says where its part went, which stands while that part stays selected.
      const said = drag === undefined && held !== undefined
        ? `${labelOf(s.scene, held)} ${$.model.lands === undefined ? "put back" : "dropped"}.`
        : part !== undefined && part === last
        ? $.model.said
        : sayOf(s, v, part === undefined ? last : undefined)
      const lands = choice === undefined || choice.key === "stay" ? undefined : choice.label
      return $.evolve({ seen, last: part, said, held: drag?.part, lands })
    },
    Ticked: ($, { delta }) => {
      const s = viewOf($.props.board)?.state()
      const walk = ($.model.walk ?? 0) + Math.min(delta, 100)
      const t = s === undefined ? undefined : $.props.build?.walk?.(s.scene)
      return $.evolve({ walk: t === undefined || walk >= t.duration ? undefined : walk })
    }
  },
  subscriptions: ($) => {
    const changes = viewOf($.props.board)?.changes ?? Stream.empty
    return [
      Subscription.make("board", objectId($.props.board), () => Stream.map(changes, () => LiveMessage.Changed())),
      $.model.walk !== undefined && HtmlSubscription.onAnimationFrame((delta) => LiveMessage.Ticked({ delta }))
    ]
  },
  view: (h, model) => {
    const { board, label, scheme, zoom: zooms } = h.props
    const v = viewOf(board)
    if (v === undefined) return h.div
    const s = v.state()
    const drag = s.interaction._tag === "Dragging" ? s.interaction : undefined
    const walk = model.walk === undefined ? undefined : h.props.build?.walk?.(s.scene)
    const scene = walk ? walk.at(model.walk ?? 0) : v.onScreen()
    const z = model.zoom
    const makeOptions = (): Options => {
      const pinned = drag ? [] : s.selection
      const lit = pinned.length ? new Set(pinned.flatMap((p) => [...tied(s.scene, p)])) : undefined
      const parts = new Map(s.selection.map((part) => [part, "selected"]))
      if (drag) parts.set(drag.part, "dragging")
      const marking: Marking = {
        fade: (part) => (!lit || !part || lit.has(part) ? 1 : FADED),
        grab: (part) => part !== undefined && v.moves(part),
        held: drag?.part
      }
      return { label, scheme, parts, fill: true, desc: false, live: { marking, ring: pinned, zoom: z } }
    }
    const o = makeOptions()
    const [over, copies] = h.props.cards?.cards?.(h, scene, z) ?? []
    const naturalW = scene.width * scene.fit.scale
    const minW = scene.fit.given !== undefined && naturalW > scene.fit.given + 0.5
      ? `min-width:${num(naturalW)}px;`
      : ""
    // Given no width and not yet measured, every form, switched by container queries, so nothing re-forms on load.
    const drawing = s.width === undefined && !walk
      ? forms(h, formsOf(v), o)
      : h.div.attrs({
        class: "ed-plane",
        style: `position:relative;max-width:${num(naturalW)}px;${minW}overflow:hidden`
      })
        .children(
          svgOf(h, scene, o).attr("data-zoom", zooms && `${num(z.scale)} ${num(z.x)} ${num(z.y)}`),
          over
        )
    const boardStyle = `position:relative;overflow-x:auto;container-type:inline-size${drag ? ";user-select:none" : ""}${
      zooms ? ";touch-action:none" : ""
    }`
    return h.div.attrs({
      class: "ed-board",
      style: boardStyle,
      tabindex: "0",
      role: "application",
      "aria-roledescription": "diagram board",
      "aria-label": titleOf(scene, label)
    }).on("keydown", ({ key, shift, ctrl, alt, meta }) => {
      if (ctrl || meta) {
        return !shift && !alt && h.props.copy !== undefined && key.toLowerCase() === "c"
          ? LiveMessage.Copy()
          : undefined
      }
      if (key === "Enter" && onFocusedLink()) return undefined
      return keyOf(key, shift, zooms !== undefined, scene)
    }, { preventDefault: true })
      .on("focus", ({ focusVisible }) => (focusVisible ? LiveMessage.Focused() : undefined))
      .onMount((zooms?.gestures ?? Gestures)())
      .children(
        drawing,
        attrThemeStyle(h, scheme),
        copies,
        h.div.attrs({ role: "status", "aria-live": "polite", style: HIDDEN }).children(model.said),
        said(h, scene)
      )
  }
})

/**
 * A live board. The session rides in the view's props through `Schema.declare`, so hydration ships only a change
 * counter (under 400 B), never a scene. Server and browser each make a session from the model, so both must measure
 * with the same tables (`Text.layerBuiltin`), or their first scenes differ.
 *
 * Given no width, the server writes every form switched by container queries (as `Responsive`), and the live board
 * starts in the form for the box it measures, so nothing re-forms on load. A scene that `scrolls` keeps the text
 * floor and its box scrolls; nothing shrinks it under the floor. Only draggable marks take `touch-action: none`
 * unless `zoom` is enabled, so a swipe on the ground scrolls the page. Zoom, a build, cards and copy are features
 * a page passes by name, each made by this module's export of that name, so a page loads only those it uses.
 * @stability experimental
 */
export const BoardView = <M, Msg>(
  h: Html.H<Msg>,
  board: Board.Board<M>,
  options?: {
    readonly scheme?: Look.Scheme | undefined
    readonly label?: string | undefined
    /** Zoom and pan, off by default: `zoom`. */
    readonly zoom?: BoardFeature<"Zoom"> | undefined
    /** A build played on the board's scene: `build(...)`. */
    readonly build?: BoardFeature<"Build"> | undefined
    /** The page's cards over the parts: `cards(...)`. */
    readonly cards?: BoardFeature<"Cards"> | undefined
    /** Copy as an image: `copy(...)`. */
    readonly copy?: BoardFeature<"Copy"> | undefined
  }
): View.Content<Msg> => Live(h, { props: { board, ...options } })

/**
 * Zoom and pan for `BoardView`'s `zoom`: the view's own placement (`Scene.Placement`). Ctrl or Cmd with the wheel zooms
 * about the pointer, a pinch zooms, `+`/`=`, `-`/`_` and `0` zoom and reset, and dragging the ground pans, bounded to
 * a quarter of the room. A board without it leaves those keys, the wheel and the ground to the page and the session.
 * @stability experimental
 */
export const zoom: BoardFeature<"Zoom"> = /*#__PURE__*/ featureOf("Zoom", { zoomed, gestures: Zooming })

/** The build's timeline on a scene, keyed by scene and build options (#19). */
const walks = /*#__PURE__*/ new WeakMap<Scene.Scene, Map<string, Motion.Timeline>>()

/**
 * A build for `BoardView`'s `build`: plays `Motion.build` on the board's scene, each part `step` ms (default 400) in
 * `order`, held `hold` ms (default none) between parts; a reader's press or key ends it.
 * @stability experimental
 */
export const build = (options?: {
  readonly order?: ReadonlyArray<string> | undefined
  readonly step?: number | undefined
  readonly hold?: number | undefined
}): BoardFeature<"Build"> => {
  const optKey = `${options?.step ?? ""}\n${options?.hold ?? ""}\n${options?.order?.join("\u0000") ?? ""}`
  return featureOf("Build", {
    walk: (scene) =>
      memo(memo(walks, scene, () => new Map()), optKey, () => {
        const hold = options?.hold ?? 0
        const held = (s: Motion.Step, i: number): ReadonlyArray<Motion.Step> =>
          i < 2 || hold <= 0 ? [s] : [{ _tag: "Hold", duration: hold }, s]
        return Motion.timeline(Motion.build(scene, options).steps.flatMap(held))
      })
  })
}

/**
 * The page's cards for `BoardView`'s `cards`: `card` for a part, drawn over its mark, the overlay letting every
 * pointer event through to the board; each is measured out of sight at its mark's width into `Board.resize`'s sizes.
 * @stability experimental
 */
export const cards = (card: <A>(part: string, h: Html.H<A>) => View.Content<A> | undefined): BoardFeature<"Cards"> =>
  featureOf("Cards", {
    cards: (h, scene, z) => {
      const W = (n: number) => `${scene.width > 0 ? num((n / scene.width) * 100) : 0}%`
      const H = (n: number) => `${scene.height > 0 ? num((n / scene.height) * 100) : 0}%`
      const parts = [...boxesOf(scene)].flatMap(([part, { box: b }]) => {
        const shown = card(part, h)
        return shown === undefined ? [] : [{ part, b, shown }]
      })
      if (parts.length === 0) return []
      const overlay = h.div.attrs({
        class: "ed-cards",
        style: `position:absolute;inset:0;pointer-events:none;transform-origin:0 0;transform:translate(${W(z.x)},${
          H(z.y)
        }) scale(${num(z.scale)})`
      }).children(parts.map(({ part, b, shown }) =>
        h.div.key(part).attrs({
          class: "ed-card",
          "data-card": part,
          style: `position:absolute;left:${W(b.x)};top:${H(b.y)};width:${W(b.width)};height:${H(b.height)}`
        }).children(shown)
      ))
      const copies = h.div.attrs({
        class: "ed-measure",
        "aria-hidden": "true",
        inert: "",
        style:
          "position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;contain:strict"
      }).children(
        parts.map(({ part, b, shown }) =>
          h.div.key(part).attrs({
            "data-measure": part,
            style: `display:grid;width:${num(b.width * scene.fit.scale)}px`
          }).children(shown)
        )
      )
      return [overlay, copies]
    }
  })

const isAttributeDark = (): boolean => {
  const doc = globalThis.document
  if (doc === undefined) return false
  if (doc.documentElement?.getAttribute("data-theme") === "dark") return true
  if (doc.body?.getAttribute("data-theme") === "dark") return true
  return doc.querySelector?.("[data-theme=\"dark\"] .ed-board, .ed-board[data-theme=\"dark\"]") !== null
}

/**
 * Copy as an image for `BoardView`'s `copy`: Ctrl or Cmd with C on the board puts its picture on the clipboard as the
 * PNG `png` makes, such as `Png.write` with the page's `Rasterizer` and `Text.Fonts` provided; the live region says
 * whether it was copied. A page that never copies loads no rasterizer.
 * @stability experimental
 */
export const copy = (
  png: (
    scene: Scene.Scene,
    options: { readonly scale: number; readonly scheme: "light" | "dark"; readonly look: Look.Look }
  ) => Effect.Effect<Uint8Array, Png.PngError | Text.FontError>
): BoardFeature<"Copy"> =>
  featureOf("Copy", {
    copy: (v, scheme) => {
      const dark = scheme === "dark"
        ? true
        : scheme === "attribute"
        ? isAttributeDark()
        : scheme === "auto"
        ? globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches === true
        : false
      const scale = globalThis.devicePixelRatio || 2
      const look = v.drawing((_d, _m, l) => l)
      return copied(() => png(v.onScreen(), { scale, scheme: dark ? "dark" : "light", look }))
    }
  })

// FIGURE -----------------------------------------------------------------------------------------------------------

interface Drawing {
  readonly drawings: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
  readonly scheme: Look.Scheme | undefined
  readonly reduced: boolean | undefined
}
const isDrawing = (u: unknown): u is Drawing => typeof u === "object" && u !== null && "drawings" in u

/** The form for a width: the last whose range starts at or under it. */
const formAt = (d: Drawing, width: number) => d.drawings.findLastIndex((x, i) => i === 0 || x.from <= width)

/** Memoized `Motion.between` pairs so `FigureView` never re-pairs outlines on every 16 ms frame (#24). */
const figureTweens = /*#__PURE__*/ new WeakMap<
  Scene.Scene,
  WeakMap<Scene.Scene, { readonly full: Motion.Transition; reduced?: Motion.Transition }>
>()
const figureTweenOf = (from: Scene.Scene, to: Scene.Scene, isReduced: boolean): Motion.Transition => {
  const entry = memo(
    memo(figureTweens, from, () => new WeakMap()),
    to,
    (): { readonly full: Motion.Transition; reduced?: Motion.Transition } => ({
      full: Motion.between(from, to, { duration: 200 })
    })
  )
  if (!isReduced) return entry.full
  return (entry.reduced ??= Motion.reduced(entry.full))
}

const FigureMessage = /*#__PURE__*/ UiSchema.TaggedEnum({
  Resized: { width: Schema.Finite, reduced: Schema.Boolean },
  Ticked: { delta: Schema.Finite }
})

const FigureView = /*#__PURE__*/ Html.component({
  name: "DiagramFigure",
  props: /*#__PURE__*/ Schema.Struct({ drawing: /*#__PURE__*/ Schema.declare(isDrawing, { expected: "drawing" }) }),
  model: /*#__PURE__*/ Schema.Struct({
    form: /*#__PURE__*/ Schema.optional(Schema.Finite),
    from: /*#__PURE__*/ Schema.optional(Schema.Finite),
    t: Schema.Finite,
    reduced: Schema.Boolean
  }),
  message: FigureMessage
}).make({
  init: () => ({ t: 0, reduced: false }),
  update: {
    Resized: ($, { width, reduced }) => {
      const form = formAt($.props.drawing, width)
      const nextReduced = $.props.drawing.reduced ?? reduced
      // Keep any in-flight tween alive when resizing within the same breakpoint.
      if (form === $.model.form) return nextReduced === $.model.reduced ? $.model : $.evolve({ reduced: nextReduced })
      const moving = $.model.form !== undefined
      return $.evolve({ form, from: moving ? $.model.form : undefined, t: 0, reduced: nextReduced })
    },
    Ticked: ($, { delta }) => {
      const t = $.model.t + Math.min(delta, 100)
      return $.evolve({ t, from: (from) => (t >= 200 ? undefined : from) })
    }
  },
  subscriptions: (
    $
  ) => [$.model.from !== undefined && HtmlSubscription.onAnimationFrame((delta) => FigureMessage.Ticked({ delta }))],
  view: (h, model) => {
    const { drawings, scheme } = h.props.drawing
    const to = drawings[model.form ?? -1]?.scene
    const from = drawings[model.from ?? -1]?.scene
    const shown = from !== undefined && to !== undefined
      ? figureTweenOf(from, to, model.reduced).at(model.t)
      : to
    const last = drawings.at(-1)
    return h.div.attrs({ class: "ed-figure", style: "container-type:inline-size" }).onMount(Measure()).children(
      shown === undefined ? forms(h, drawings, { scheme }) : svgOf(h, shown, { scheme, fill: true }),
      attrThemeStyle(h, scheme),
      shown === undefined && last !== undefined && said(h, last.scene)
    )
  }
})

/** The figure's box: its width, and whether the reader asks for less motion. */
const Measure = /*#__PURE__*/ Mount.makeStream(
  "FigureMeasure",
  {},
  (node: unknown) =>
    Stream.callback<typeof FigureMessage.Type>((queue) => {
      if (typeof ResizeObserver === "undefined" || !(node instanceof HTMLElement)) return Effect.void
      const reduced = () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
      const observer = new ResizeObserver((entries) => {
        const width = Math.round(entries[0]?.contentRect.width ?? 0)
        if (width > 0) Queue.offerUnsafe(queue, FigureMessage.Resized({ width, reduced: reduced() }))
      })
      return Effect.acquireRelease(
        Effect.sync(() => observer.observe(node)),
        () => Effect.sync(() => observer.disconnect())
      )
    })
)

/** Option-keyed `Figure` cache per object model (#19); primitive models compute directly. */
const figures = /*#__PURE__*/ new WeakMap<object, Map<string, Drawing>>()

/**
 * A static diagram that re-forms (and animates) when its box resizes.
 * @stability experimental
 */
export const Figure = <M, E, Msg>(
  h: Html.H<Msg>,
  diagram: Diagram.Diagram<M, E>,
  model: M,
  options?: Diagram.DrawOptions & {
    readonly scheme?: Look.Scheme | undefined
    /** Re-forms as cuts or cross-fades (R-CHAR-36). Default: the platform's reduced-motion preference. */
    readonly reduced?: boolean | undefined
  }
): View.Content<Msg> => {
  const compute = (): Drawing => {
    const { scheme, reduced, ...draw } = options ?? {}
    // Measured with the bundled tables, as the server measures, so the browser's first scenes are the server's.
    const all = draw.width === undefined
      ? Diagram.responsive(diagram)(model, { ...draw, min: 320, max: 1440 })
      : Effect.map(Diagram.draw(diagram)(model, draw), (d) => [{ from: 0, drawn: d }])
    return {
      drawings: Effect.runSync(Effect.provideService(all, Text.TextMetrics, Text.metricsBuiltin)).map((d) => ({
        from: d.from,
        scene: d.drawn.scene
      })),
      scheme,
      reduced
    }
  }
  const drawing = typeof model === "object" && model !== null
    ? memo(
      memo(figures, model, () => new Map()),
      [
        objectId(diagram),
        options?.look === undefined ? "" : objectId(options.look),
        options?.width ?? "",
        options?.layout === undefined ? "" : objectId(options.layout),
        options?.previous === undefined ? "" : objectId(options.previous),
        options?.scheme ?? "",
        options?.reduced ?? ""
      ].join("\n"),
      compute
    )
    : compute()
  return FigureView(h, { props: { drawing } })
}
