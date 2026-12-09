/**
 * A scene's marks as `h` nodes, each keyed by its id, so a new frame patches only the marks that changed: the
 * camera, each group's run and each layer a keyed `<g>`, a linked mark inside its `<a>`, and the whole as an `svg`
 * with its title and viewBox. The live board's marking (faded, draggable, held), its rings and its zoom draw here too.
 */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import {
  describeMark,
  num,
  picturePaint,
  placeholderPaint,
  safeHref,
  safeText,
  stack
} from "../../internal/scene/svg.ts"
import type { DescribedMark } from "../../internal/scene/svg.ts"
import { clipNode, drawnBy, effectsOf, filterNode, styledMark } from "../../internal/scene/svgDefs.ts"
import type * as Look from "../../Look.ts"
import * as Scene from "../../Scene.ts"
import type { Zoom } from "../board/zoom.ts"
import {
  colour,
  defElement,
  defineIn,
  matrix,
  paintOf,
  type Paints,
  paintsOf,
  paletteOf,
  styledOf,
  wrapIn
} from "./paint.ts"
import { boxesOf } from "./parts.ts"

export const titleOf = (scene: Scene.Scene, label?: string) => safeText(label ?? (scene.title || scene.type))

/** How the live board marks a part: faded by a pin, draggable, or in a presenter state. */
export interface Marking {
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
      }).children(Array.map(d.spans, (s) => h.tspan.attrs(s.attrs).children(safeText(s.text))))
    default:
      return d satisfies never
  }
}

export interface Options {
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
  Array.map(all, (n): View.Content<Msg> => {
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
    : h.el("defs").key("ed-defs").children(Array.map([...p.defined], ([id, n]) => defElement(h, p, n, id).key(id)))

/** The canvas, in its colour or in the gradient or pattern the defs name `canvas`. */
const canvasOf = <Msg>(h: Html.H<Msg>, p: Paints, canvas: Scene.Swatch) => {
  const named = p.fills?.get("canvas")
  return h.rect.attrs(
    named === undefined
      ? { width: "100%", height: "100%", style: `fill:${colour(p, "canvas", canvas)}` }
      : { width: "100%", height: "100%", fill: named }
  )
}

/**
 * A scene as an `svg` element: its title, description, defs, canvas and marks, in its viewBox.
 * @stability experimental
 */
export const svgOf = <Msg>(h: Html.H<Msg>, scene: Scene.Scene, o: Options) => {
  const p = paintsOf(scene, o.scheme ?? "light")
  const face = Option.match(Array.findFirst(scene.marks, (m): m is Scene.Text => m._tag === "Text"), {
    onNone: () => "",
    onSome: (t) => t.font.family
  })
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
  const rings = live === undefined ? undefined : Array.flatMap(live.ring, (part) => {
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
