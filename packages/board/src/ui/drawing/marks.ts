/**
 * A scene's marks as `h` nodes, each keyed by its id, so a new frame patches only the marks that changed: the
 * camera, each group's run and each layer a keyed `<g>`, a linked mark inside its `<a>`, and the whole as an `svg`
 * with its title and viewBox. The live board's marking (faded, draggable, held), its rings and its camera draw here too.
 */
import * as Svg from "@effect-diagram/render/Svg"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import type { Html } from "effect/ui/html"
import { defsOf, drawn, type Paints } from "./paint.ts"
import { boxesOf } from "./parts.ts"

/** What a scene is called: the label given, else its title, else its type's name, where it is a type's drawing. */
export const titleOf = (scene: Scene.Scene, label?: string) =>
  Svg.safeText(label ?? (scene.title || (scene.type === "empty" ? "drawing" : scene.type)))

/** How the live board marks a part: faded by a pin, draggable, or in a presenter state. */
export interface Marking {
  readonly fade: (part: string | undefined) => number
  readonly grab: (part: string | undefined) => boolean
  readonly held: string | undefined
}

/** A drawing over the board marked as nothing a pointer or a keyboard reaches: a film's picture, a build's frame. */
export const UNMARKED: Marking = { fade: () => 1, grab: () => false, held: undefined }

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
  /** Laid over another drawing, whose own look's finish has its sheet under them both and its frame over them. */
  readonly over?: boolean | undefined
}

/** What the live board adds to a mark: its fade, its state, and the hand on one that moves. */
const markedBy = (o: Options) => (m: Scene.Mark, attrs: Record<string, string | undefined>) => {
  const k = o.live?.marking
  // Only a draggable mark takes the touch: a swipe anywhere else scrolls the page (feature 62).
  const grab = k?.grab(m.part) === true
  // Nor does a press on one start a selection of the words around it, which would show once the drag is over.
  const hand = `cursor:${k?.held === m.part ? "grabbing" : "grab"};touch-action:none;user-select:none`
  const fade = k?.fade(m.part) ?? 1
  return {
    ...attrs,
    "data-mark": Svg.safeText(m.id),
    "data-drag": grab ? "" : undefined,
    "data-state": o.state?.get(m.id) ?? (m.part === undefined ? undefined : o.parts?.get(m.part)),
    opacity: fade === 1 ? attrs["opacity"] : Svg.num(Number(attrs["opacity"] ?? 1) * fade),
    style: grab ? Array.join(Array.filter([attrs["style"], hand], Predicate.isNotUndefined), ";") : attrs["style"]
  }
}

/** The selection's rings: a dashed box around each part, as wide on screen as it is drawn. */
const ringsOf = (scene: Scene.Scene, parts: ReadonlyArray<string>): ReadonlyArray<Svg.Element> =>
  Array.flatMap(parts, (part) => {
    const b = boxesOf(scene).get(part)?.box
    return b === undefined ? [] : [{
      tag: "rect",
      attrs: { x: b.x - 4, y: b.y - 4, width: b.width + 8, height: b.height + 8, rx: 6, style: RING },
      colours: [
        { property: "fill", value: "none" },
        { property: "stroke", value: Record.has(scene.palette, "accent") ? "accent" : "#3764cd" }
      ],
      key: `ed-ring:${part}`
    }]
  })
const RING = "stroke-width:2;stroke-dasharray:5 3"

/**
 * What a scene's `svg` element is given: its viewBox, its size, its face and its colours' scheme, and its name. One that
 * fills its room is as wide as the room, up to its own width: a form shrunk to the width it starts at grows back.
 * @stability experimental
 */
export const rootOf = (scene: Scene.Scene, o: Options) => {
  const face = Svg.fontStack(Svg.faceOf(scene))
  const width = scene.width * scene.fit.scale
  const height = scene.height * scene.fit.scale
  const scrolls = scene.fit.given !== undefined && width > scene.fit.given + 0.5
  const fill = o.fill === true
  const sizing = fill
    ? `;max-width:${Svg.num(scrolls ? width : scene.width)}px;${
      scrolls ? `min-width:${Svg.num(width)}px;` : ""
    }height:auto;display:block`
    : ""
  const schemeCss = o.inherit === true
    ? ""
    : {
      auto: ";color-scheme:light dark",
      attribute: `;color-scheme:${ATTRIBUTE_SCHEME}`,
      light: "",
      dark: ""
    }[o.scheme ?? "light"]
  return {
    xmlns: "http://www.w3.org/2000/svg",
    class: "ed-root",
    viewBox: `0 0 ${Svg.num(scene.width)} ${Svg.num(scene.height)}`,
    width: fill ? "100%" : Svg.num(width),
    height: fill ? undefined : Svg.num(height),
    style: `font-family:${face};stroke-linejoin:round;paint-order:stroke${schemeCss}${sizing}${
      o.uncut === true ? ";overflow:visible" : ""
    }`,
    role: "img" as const,
    "aria-label": titleOf(scene, o.label)
  }
}

/**
 * The elements of a scene, its look's finish laid on it (`scene`, of `given`): the finish's sheet and its frame, each in a
 * group that the scene given has not, apart from the marks they lie under and over.
 */
const layersOf = (given: Scene.Scene, scene: Scene.Scene) => {
  const { backing, nodes } = Svg.elements(scene)
  const own = new Set(Array.map(given.groups ?? [], (g) => g.id))
  const isLaid = ({ attrs }: Svg.Element) => attrs["data-group"] !== undefined && !own.has(`${attrs["data-group"]}`)
  const [sheet, rest] = Array.span(nodes, isLaid)
  const [marks, frame] = Array.span(rest, (n) => !isLaid(n))
  return { backing, sheet, marks, frame }
}

/**
 * A scene as an `svg` element: its title, description, defs, canvas and marks, in its viewBox. Its look's finish is
 * painted, its sheet and its frame where the live board's camera does not move them; what the drawing is called, its
 * parts and its rings are the scene's as given.
 * @stability experimental
 */
export const svgOf = <Msg>(h: Html.H<Msg>, scene: Scene.Scene, o: Options) => {
  const finished = Scene.finished(scene)
  const p: Paints = { palette: finished.palette, scheme: o.scheme ?? "light", defined: new Map() }
  const live = o.live
  const { backing, frame, marks: nodes, sheet } = layersOf(scene, finished)
  const marks = drawn(h, p, nodes, markedBy(o))
  // A frame lies over the links of what it frames.
  const laid = (key: string, all: ReadonlyArray<Svg.Element>) =>
    o.over === true || all.length === 0
      ? undefined
      : h.g.key(key).attrs({ "pointer-events": "none" }).children(drawn(h, p, all))
  const root = rootOf(scene, o)
  return h.svg.attrs(root).children(
    h.el("title").children(root["aria-label"]),
    o.desc !== false && scene.description !== "" && h.el("desc").children(Svg.safeText(scene.description)),
    drawn(h, p, backing === undefined ? [] : [backing]),
    laid("ed-sheet", sheet),
    live === undefined ? marks : h.g.attrs({ class: "ed-plane", transform: live.transform })
      .children(marks, drawn(h, p, ringsOf(scene, live.ring))),
    laid("ed-frame", frame),
    defsOf(h, p)
  )
}
