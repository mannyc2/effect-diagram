/**
 * A scene's marks as `h` nodes, each keyed by its id, so a new frame patches only the marks that changed: the
 * camera, each group's run and each layer a keyed `<g>`, a linked mark inside its `<a>`, and the whole as an `svg`
 * with its title and viewBox. The live board's marking (faded, draggable, held), its rings and its camera draw here too.
 */
import * as Svg from "@effect-diagram/render/Svg"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Option from "effect/Option"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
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

/** A scene's nodes as the view draws them, each by its own name. */
const { $is: isNested, $match: matchNested } = /*#__PURE__*/ Data.taggedEnum<Scene.Nested>()
const isText = /*#__PURE__*/ isNested("Text")

export const titleOf = (scene: Scene.Scene, label?: string) => Svg.safeText(label ?? (scene.title || scene.type))

/** How the live board marks a part: faded by a pin, draggable, or in a presenter state. */
export interface Marking {
  readonly fade: (part: string | undefined) => number
  readonly grab: (part: string | undefined) => boolean
  readonly held: string | undefined
}

/** A drawing over the board marked as nothing a pointer or a keyboard reaches: a film's picture, a build's frame. */
export const UNMARKED: Marking = { fade: () => 1, grab: () => false, held: undefined }

/**
 * The cut of a picture drawn at `rect` to its box, as CSS `inset()` from the picture's own edges: a page holds many
 * boards, so no `<clipPath>` id is shared among them.
 */
const insetOf = (rect: Scene.Box, clip: NonNullable<Scene.Placed["clip"]>) => {
  const b = clip.box
  const top = b.y - rect.y
  const left = b.x - rect.x
  const bottom = rect.y + rect.height - b.y - b.height
  const right = rect.x + rect.width - b.x - b.width
  const round = clip.radius > 0 ? ` round ${Svg.num(clip.radius)}px` : ""
  return `;clip-path:inset(${Svg.num(top)}px ${Svg.num(right)}px ${Svg.num(bottom)}px ${Svg.num(left)}px${round})`
}

/** The mark as painted: a missing picture's placeholder in its dashed line, a picture with its opacity alone. */
const paintedAs = (m: Scene.Mark, d: Svg.DescribedMark): Scene.Mark =>
  d.paint === m.paint ? m : { ...m, paint: d.paint }

/** A picture's cut to its box as style, when it has one. */
const cutOf = (d: Svg.DescribedMark) => (d.tag === "image" && d.clip !== undefined ? insetOf(d.rect, d.clip) : "")

const markOf = <Msg>(h: Html.H<Msg>, p: Paints, m: Scene.Mark, face: string, k: Marking | undefined) => {
  const d = Svg.describeMark(m, p.palette)
  // Only a draggable mark takes the touch: a swipe anywhere else scrolls the page (feature 62).
  const grab = k?.grab(m.part) === true
  const cursor = grab ? `;cursor:${k?.held === m.part ? "grabbing" : "grab"};touch-action:none` : ""
  const { style, ...paint } = paintOf(p, paintedAs(m, d), d.fill, k?.fade(m.part) ?? 1)
  const a = {
    "data-mark": Svg.safeText(m.id),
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
      return h.svgText.attrs({ ...d.attrs, ...a }).children(Svg.safeText(d.text))
    case "image":
      return h.image.attrs({ ...d.attrs, ...a })
    case "placeholder":
      return h.rect.attrs({ ...d.attrs, ...a })
    case "text":
      return h.svgText.attrs({
        ...a,
        ...d.attrs,
        "font-family": d.family === face || d.family === "" ? undefined : Svg.fontStack(d.family)
      }).children(Array.map(d.spans, (s) => h.tspan.attrs(s.attrs).children(Svg.safeText(s.text))))
    default:
      return d satisfies never
  }
}

/**
 * The custom property the views' rule for a dark `data-theme` sets (`attrThemeStyle`), named outside the palette's
 * (`--ed-` and a token), so no token sets it.
 * @stability experimental
 */
export const SCHEME_VARIABLE = "--ed_scheme"

/**
 * The `attribute` scheme's `color-scheme`, inline on each drawing and on a board's box: light, unless the views' rule
 * for a dark `data-theme` sets `SCHEME_VARIABLE`. Written as `light`, it outranked that rule, so a page that set
 * `data-theme="dark"` kept a light drawing.
 * @stability experimental
 */
export const ATTRIBUTE_SCHEME = `var(${SCHEME_VARIABLE},light)`

export interface Options {
  readonly label?: string | undefined
  readonly scheme?: Look.Scheme | undefined
  /** A presenter state per mark id, as `data-state`. */
  readonly state?: ReadonlyMap<string, string> | undefined
  /** `<desc>` with the description; the live and responsive views write it as HTML beside the drawing instead. */
  readonly desc?: boolean | undefined
  /** Width 100% up to the natural width (responsive and live views); a scene that scrolls keeps it as the least. */
  readonly fill?: boolean | undefined
  /** The live board: its marking, the selection's ring and its camera's map of the scene into the view (none at home). */
  readonly live?:
    | { readonly marking: Marking; readonly ring: ReadonlyArray<string>; readonly transform: string | undefined }
    | undefined
  /** No `color-scheme` of its own: the drawing takes its box's (a plugin's drawing over a board, in `auto`'s colours). */
  readonly inherit?: boolean | undefined
  /** The live board's state per part (`selected`, `dragging`), on every mark of the part. */
  readonly parts?: ReadonlyMap<string, string> | undefined
  /**
   * Nothing cuts what leaves the frame (`overflow:visible`): the live board's, while the pointer can carry a held part
   * past the scene's edge.
   */
  readonly uncut?: boolean | undefined
}

const linkedMark = <Msg>(h: Html.H<Msg>, p: Paints, m: Scene.Mark, face: string, o: Options) => {
  const state = o.state?.get(m.id) ?? (m.part === undefined ? undefined : o.parts?.get(m.part))
  const styled = Svg.styledMark(m)
  const own = styled && m.clip !== undefined ? { ...m, transform: undefined } : m
  const node = markOf(h, p, own, face, o.live?.marking).attr("data-state", state)
  const drawn = (styled ? styledOf(h, p, m, node) : undefined) ?? node
  const href = m.link === undefined ? undefined : Option.getOrUndefined(Svg.safeHref(m.link))
  return href === undefined
    ? drawn.key(m.id)
    : h.a.key(m.id).attrs({ href: Svg.safeText(href), rel: "noopener" }).children(drawn)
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
): Array<View.Content<Msg>> => {
  const run = (key: string) => {
    const k = seen.get(key) ?? 0
    seen.set(key, k + 1)
    return `${key}:${k}`
  }
  const inner = (n: { readonly children: ReadonlyArray<Scene.Nested> }) => nodesOf(h, p, n.children, face, o, seen)
  const mark = (m: Scene.Mark): View.Content<Msg> => linkedMark(h, p, m, face, o)
  // Matched once a call, not once a node: each node's case is a read of the cases, as a `switch` is.
  const nodeOf: (n: Scene.Nested) => View.Content<Msg> = matchNested({
    Camera: (n) =>
      h.g.key(run("ed-camera")).attrs({ "data-camera": "", transform: matrix(n.transform) }).children(inner(n)),
    Group: (n) => {
      const key = run(`ed-group:${n.id}`)
      const group = h.g.attrs({
        "data-group": Svg.safeText(n.id),
        transform: n.transform && matrix(n.transform),
        opacity: n.opacity === undefined ? undefined : Svg.num(n.opacity),
        "clip-path": n.clip === undefined ? undefined : `url(#${defineIn(p, Svg.clipNode(n.clip))})`
      }).children(inner(n))
      if (n.effect === undefined && n.blend === undefined) return group.key(key)
      return (wrapIn(h, p, group, Option.getOrUndefined(Svg.groupFilter(n, p.defs)), n.blend) ?? group).key(key)
    },
    Layer: (n) => h.g.key(run(`ed-layer:${n.id}`)).attrs({ "data-layer": Svg.safeText(n.id) }).children(inner(n)),
    Posed: (n) => linkedMark(h, p, { ...n.mark, transform: n.transform }, face, o),
    Rect: mark,
    Ellipse: mark,
    Path: mark,
    Text: mark,
    Icon: mark,
    Image: mark
  })
  return Array.map(all, nodeOf)
}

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
  const face = Option.match(Array.findFirst(scene.marks, isText), {
    onNone: () => "",
    onSome: (t) => t.font.family
  })
  const live = o.live
  const marks = nodesOf(h, p, Scene.nested(scene), face, o, new Map())
  const width = scene.width * scene.fit.scale
  const height = scene.height * scene.fit.scale
  const scrolls = scene.fit.given !== undefined && width > scene.fit.given + 0.5
  const fill = o.fill === true
  const title = titleOf(scene, o.label)
  const sizing = fill
    ? `;max-width:${Svg.num(width)}px;${scrolls ? `min-width:${Svg.num(width)}px;` : ""}height:auto;display:block`
    : ""
  const canvas = paletteOf(p, "canvas")
  const accent = paletteOf(p, "accent")
  const rings = live === undefined ? undefined : Array.flatMap(live.ring, (part) => {
    const b = boxesOf(scene).get(part)?.box
    if (b === undefined) return []
    const style = `stroke:${accent ? colour(p, "accent", accent) : "#3764cd"};stroke-width:2;stroke-dasharray:5 3`
    const box = {
      x: Svg.num(b.x - 4),
      y: Svg.num(b.y - 4),
      width: Svg.num(b.width + 8),
      height: Svg.num(b.height + 8),
      rx: "6"
    }
    return [h.rect.key(`ed-ring:${part}`).attrs({ ...box, fill: "none", style })]
  })
  const schemeCss = o.inherit === true
    ? ""
    : {
      auto: ";color-scheme:light dark",
      attribute: `;color-scheme:${ATTRIBUTE_SCHEME}`,
      light: "",
      dark: ""
    }[p.scheme]
  return h.svg.attrs({
    xmlns: "http://www.w3.org/2000/svg",
    class: "ed-root",
    viewBox: `0 0 ${Svg.num(scene.width)} ${Svg.num(scene.height)}`,
    width: fill ? "100%" : Svg.num(width),
    height: fill ? undefined : Svg.num(height),
    style: `font-family:${Svg.fontStack(face)};stroke-linejoin:round;paint-order:stroke${schemeCss}${sizing}${
      o.uncut === true ? ";overflow:visible" : ""
    }`,
    role: "img",
    "aria-label": title
  }).children(
    h.el("title").children(title),
    o.desc !== false && scene.description !== "" && h.el("desc").children(Svg.safeText(scene.description)),
    defsOf(h, p),
    canvas !== undefined && canvasOf(h, p, canvas),
    live === undefined ? marks : h.g.attrs({ class: "ed-plane", transform: live.transform }).children(marks, rings)
  )
}
