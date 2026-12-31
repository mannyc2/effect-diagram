/**
 * `partsOf`: a scene as the plain data `PartsView` draws, its elements gathered by the part they draw without changing
 * what lies over what, and each thin part of those a reader presses given a clear shape a finger finds.
 */
import * as Svg from "@effect-diagram/render/Svg"
import * as Geometry from "@effect-diagram/scene/Geometry"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import { dual } from "effect/Function"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import type { Parts, Piece, Pressed, Shape } from "../partsView.ts"
import { ATTR_DARK_CSS } from "./forms.ts"
import { rootOf } from "./marks.ts"
import { attributes, type Paints } from "./paint.ts"
import { drawnWith } from "./parts.ts"

/** How a drawing's parts are given to a page. */
export interface PartsOptions {
  /**
   * The name a part is pressed by, none for one a reader can't press: by default its own label, which a line with no
   * words has none of. To name one more: `(part, label) => part === "edges/a->b" ? "Pays for" : label`.
   */
  readonly press?: ((part: string, label: string | undefined) => string | undefined) | undefined
  /**
   * What stays lit while a part is pinned, as `GraphView.tied(diagram)(model)` says it. What the drawing itself ties to
   * the part stays lit too: the groups round it, and the marks drawn for it.
   */
  readonly tied?: ((part: string) => ReadonlyArray<string>) | undefined
  readonly scheme?: Look.Scheme | undefined
  /** The drawing's name to a screen reader: its title by default. */
  readonly label?: string | undefined
}

/** How wide what a finger presses is, in px on the screen: a press half as far from a thin line is on it. */
const FINGER = 24

/** What a thin line keeps of that for itself, over what the lines beside it take. */
const OWN = 8

/** The marks an element draws: its own, or those of all it holds. */
const marksOf = (n: Svg.Element): ReadonlyArray<Scene.Mark> =>
  n.mark !== undefined
    ? [n.mark]
    : Array.flatMap(n.children ?? [], (c) => typeof c === "string" ? [] : marksOf(c))

/** The parts an element draws, `undefined` for a mark of none. */
const partsIn = (n: Svg.Element): ReadonlyArray<string | undefined> => [
  ...new Set(Array.map(marksOf(n), (m) => m.part))
]

/** Whether what an element holds is drawn as it would be alone: moved or cut, and in no filter, fade or blend. */
const isOpen = ({ attrs, refs }: Svg.Element) =>
  refs?.["filter"] === undefined && attrs["style"] === undefined && attrs["opacity"] === undefined

/** An element as its pieces: a group of several parts that only moves or cuts them is written round each. */
const split = (n: Svg.Element): ReadonlyArray<Svg.Element> =>
  partsIn(n).length < 2 || !isOpen(n) ? [n] : Array.flatMap(
    n.children ?? [],
    (c) => typeof c === "string" ? [] : Array.map(split(c), (piece) => ({ ...n, children: [piece] }))
  )

/** Whether an element draws only where its marks are: through no filter. */
const isPlain = (n: Svg.Element): boolean =>
  n.refs?.["filter"] === undefined &&
  (n.mark !== undefined || Array.every(n.children ?? [], (c) => typeof c === "string" || isPlain(c)))

/** Whether a mark is a line and no more: a press lands on it, and nowhere in the bend of it. */
const isThinLine = (m: Scene.Mark) => Scene.isLine(m) && (m.paint?.fill === undefined || m.paint.fill === "none")

const widthOf = (m: Scene.Mark) => m.paint?.stroke === undefined ? 0 : m.paint.strokeWidth ?? 1

/** A clear shape that takes a press within `width` px of a path, on the screen, however the page scales the drawing. */
const clearAlong = (d: string, width: number, more: Readonly<Record<string, string>> = {}): Shape => ({
  tag: "path",
  attrs: {
    d,
    ...more,
    fill: "none",
    stroke: "transparent",
    "stroke-width": Svg.num(width),
    "vector-effect": "non-scaling-stroke",
    "pointer-events": "stroke"
  }
})

/** A part's own words, said by one of its marks: `Scene.parts` gives the key of a part that has none. */
const wordsOf = (scene: Scene.Scene, { label, part }: { readonly label: string; readonly part: string }) => {
  const says = (m: Scene.Mark) =>
    m.label === label || (Predicate.isTagged(m, "Text") && Array.join(m.lines, " ") === label)
  return /\S/.test(label) && Array.some(Scene.ofPart(scene, part), says) ? label : undefined
}

/** The thin lines of a scene by id, and whether each lies on its own part's shape. */
type Lines = ReadonlyMap<string, boolean>

/** A line's clear shape, along it and mapped as it is; none for one as wide or on its own part's shape. */
const clearOf = (n: Svg.Element, width: number, lines: Lines): ReadonlyArray<Shape> => {
  const { d, transform } = n.attrs
  const map = transform === undefined ? {} : { transform: `${transform}` }
  if (n.mark !== undefined) {
    return lines.get(n.mark.id) === false && widthOf(n.mark) < width
      ? [clearAlong(`${d ?? ""}`, width, map)]
      : []
  }
  const held = Array.flatMap(n.children ?? [], (c) => typeof c === "string" ? [] : clearOf(c, width, lines))
  return held.length === 0 || transform === undefined ? held : [{ tag: "g", attrs: map, children: held }]
}

/**
 * An element as data. Of a part that is pressed (`lines` given), a link gives way to the press, and a line takes one
 * along it and none in its bend; one on the part's own shape leaves it to that. The edge a look's finish draws round a
 * surface is no line of the scene's, and takes a press as the surface does.
 */
const shapesOf = (
  p: Paints,
  n: Svg.Element | string,
  lines: Lines | undefined
): ReadonlyArray<Shape | string> => {
  if (typeof n === "string") return [Svg.safeText(n)]
  const children = Array.flatMap(n.children ?? [], (c) => shapesOf(p, c, lines))
  if (n.tag === "a" && lines !== undefined) return children
  const attrs = Record.filter(attributes(p, n), Predicate.isNotUndefined)
  const shape = (more: Readonly<Record<string, string>> = {}): Shape => ({
    tag: n.tag,
    attrs: { ...attrs, ...more },
    ...(children.length === 0 ? {} : { children })
  })
  // A part that isn't pressed lets a press through to what is under it, but for its link.
  if (n.tag === "a") return [shape({ "pointer-events": "auto" })]
  const isOnShape = n.mark && lines?.get(n.mark.id)
  return [isOnShape === undefined ? shape() : shape({ "pointer-events": isOnShape ? "none" : "stroke" })]
}

const isShape = (s: Shape | string): s is Shape => typeof s !== "string"

/** The box a mark paints, its line's width all round: twice what it needs, for a line that a zoom draws wider. */
const paintedBy = (m: Scene.Mark): Scene.Box => Geometry.inflate(Scene.bounds([m]), widthOf(m))

/** The boxes of what each part draws but its lines: where a press lands on it. */
const bodiesOf = (marks: ReadonlyArray<Scene.Mark>): ReadonlyMap<string, ReadonlyArray<Scene.Box>> => {
  const bodies = new Map<string, Array<Scene.Box>>()
  for (const m of marks) {
    if (m.part === undefined || isThinLine(m)) continue
    const all = bodies.get(m.part)
    if (all === undefined) bodies.set(m.part, [Scene.bounds([m])])
    else all.push(Scene.bounds([m]))
  }
  return bodies
}

/**
 * What takes a press beside a part's small shapes, a dot or a word: along each through its middle, and past its ends.
 * None for one as large as a finger, or that lies on another of the part's.
 */
const clearRound = (boxes: ReadonlyArray<Scene.Box>, finger: number): ReadonlyArray<Shape> =>
  Array.flatMap(boxes, (box, i) => {
    const isOn = (b: Scene.Box, j: number) =>
      i !== j && Geometry.contains(b, box, 1) && (j < i || !Geometry.contains(box, b, 1))
    if ((box.width >= finger && box.height >= finger) || Array.some(boxes, isOn)) return []
    const { x, y } = Geometry.center(box)
    // Never of no length: a browser may draw no cap there.
    const w = Math.max(box.width, 0.1)
    const h = Math.max(box.height, 0.1)
    const d = w >= h
      ? `M${Svg.num(x - w / 2)} ${Svg.num(y)}h${Svg.num(w)}`
      : `M${Svg.num(x)} ${Svg.num(y - h / 2)}v${Svg.num(h)}`
    return [clearAlong(d, FINGER, { "stroke-linecap": "square" })]
  })

/**
 * A piece being gathered: what it holds, what takes a press as far beside it as a finger is wide (`clear`), what its
 * lines keep of that (`own`), and each box it paints, none for anywhere.
 */
interface Gathered {
  readonly part: string | undefined
  readonly isPressed: boolean
  readonly clear: Array<Shape>
  readonly own: Array<Shape>
  readonly shapes: Array<Shape>
  readonly boxes: Array<Scene.Box | undefined>
}

/** Whether anything painted from a piece on may lie over a box, or under it. */
const isMet = (pieces: ReadonlyArray<Gathered>, from: number, box: Scene.Box | undefined): boolean => {
  for (let i = from; i < pieces.length; i++) {
    const met = Array.some(
      pieces[i]?.boxes ?? [],
      (b) => b === undefined || box === undefined || Geometry.overlaps(b, box)
    )
    if (met) return true
  }
  return false
}

/**
 * The pieces as they are painted. What takes a press beside a thin or small part goes under all such parts drawn in a
 * row with it, and what a line keeps for itself over that: a press on one of them is that one's, however near the next.
 * A row ends at a part as large as a finger, which a press lands on, and at nothing that takes none.
 */
const inOrder = (pieces: ReadonlyArray<Gathered>): ReadonlyArray<Piece> => {
  const out: Array<Piece> = []
  // Where the row's next clear piece goes: as far as a finger, and then a line's own.
  let far = 0
  let near = 0
  for (const { clear, isPressed, own, part, shapes } of pieces) {
    const of = part === undefined ? {} : { part }
    if (clear.length > 0) {
      out.splice(far++, 0, { ...of, clear: true, shapes: clear })
      near++
    }
    if (own.length > 0) out.splice(near++, 0, { ...of, clear: true, shapes: own })
    out.push({ ...of, shapes })
    if (isPressed && clear.length === 0) far = near = out.length
  }
  return out
}

/**
 * A scene as plain JSON for `PartsView`, so a page shows a drawing whose parts a reader presses, and ships none of the
 * library for it.
 *
 * - A part's shapes are one piece where nothing painted between them lies over one: what lies over what is as
 *   `DiagramView` draws it.
 * - A thin line and a small shape take a press from beside them too, as a finger is wide.
 * - A link on a part that is pressed gives way to the press (`Pressed.link`).
 * - Parts drawn together through one fade, blend or effect are one picture, and none of them is pressed.
 * - A look's finish is painted, and changes nothing of what is pressed, tied and said.
 *
 * ```ts
 * const drawing = partsOf(scene, { tied: GraphView.tied(Flowchart)(model) })
 * ```
 *
 * @stability experimental
 */
export const partsOf: {
  (options?: PartsOptions): (scene: Scene.Scene) => Parts
  (scene: Scene.Scene, options?: PartsOptions): Parts
} = /*#__PURE__*/ dual(
  (args) => Scene.isScene(args[0]),
  (given: Scene.Scene, { label, press, scheme, tied }: PartsOptions = {}): Parts => {
    const all = Scene.parts(given)
    const keys = new Set(Array.map(all, (a) => a.part))
    const links = new Map(Array.flatMap(given.marks, ({ link, part }) =>
      part === undefined || link === undefined
        ? []
        : Array.map(Option.toArray(Svg.safeHref(link)), (href) => [part, href] as const)))
    const named: Record<string, Pressed> = Record.fromEntries(Array.flatMap(all, (a) => {
      const own = wordsOf(given, a)
      const name = press === undefined ? own : press(a.part, own)
      if (name === undefined || !/\S/.test(name)) return []
      const near = new Set([...(tied?.(a.part) ?? []), ...drawnWith(given, a.part)])
      const kept = Array.filter([...near], (key) => key !== a.part && keys.has(key))
      const link = links.get(a.part)
      return [[a.part, { name: Svg.safeText(name), tied: kept, ...(link === undefined ? {} : { link }) }]]
    }))

    const scene = Scene.finished(given)
    const p: Paints = { palette: scene.palette, scheme: scheme ?? "light", defined: new Map() }
    const placed = Scene.placed(given).marks
    const bodies = bodiesOf(placed)
    const isOnShape = (m: Scene.Mark) =>
      m.part !== undefined && Array.some(bodies.get(m.part) ?? [], (b) => Geometry.contains(b, Scene.bounds([m]), 1))
    const lines: Lines = new Map(Array.map(Array.filter(placed, isThinLine), (m) => [m.id, isOnShape(m)]))
    const painted = new Map(Array.map(Scene.placed(scene).marks, (m) => [m.id, paintedBy(m)]))
    const boxOf = (n: Svg.Element) =>
      isPlain(n) ? Geometry.union(Array.map(marksOf(n), (m) => painted.get(m.id) ?? paintedBy(m))) : undefined

    const pieces: Array<Gathered> = []
    const last = new Map<string | undefined, number>()
    const { backing, nodes } = Svg.elements(scene)
    for (const n of Array.flatMap(backing === undefined ? nodes : [backing, ...nodes], split)) {
      const parts = partsIn(n)
      const part = parts.length === 1 ? parts[0] : undefined
      const isPressed = part !== undefined && Record.has(named, part)
      const shapes = Array.filter(shapesOf(p, n, isPressed ? lines : undefined), isShape)
      const clear = isPressed ? clearOf(n, FINGER, lines) : []
      const own = isPressed ? clearOf(n, OWN, lines) : []
      const box = boxOf(n)
      const at = last.get(part)
      const before = at === undefined ? undefined : pieces[at]
      // It joins its part's last piece, so is painted earlier, unless something painted since would then lie over it.
      if (at !== undefined && before !== undefined && !isMet(pieces, at + 1, box)) {
        before.clear.push(...clear)
        before.own.push(...own)
        before.shapes.push(...shapes)
        before.boxes.push(box)
        continue
      }
      const small = isPressed && at === undefined
        ? clearRound(bodies.get(part) ?? [], FINGER / (given.fit.scale || 1))
        : []
      last.set(part, pieces.length)
      pieces.push({ part, isPressed, clear: [...small, ...clear], own: [...own], shapes: [...shapes], boxes: [box] })
    }

    const attrs = Record.filter({ ...rootOf(given, { label, scheme }), role: "group" }, Predicate.isNotUndefined)
    return {
      attrs,
      ...(scheme === "attribute" ? { css: ATTR_DARK_CSS } : {}),
      description: Svg.safeText(given.description),
      defs: Array.map([...p.defined.values()], ({ attrs, element }) => ({
        tag: element.tag,
        attrs: Record.filter(attrs, Predicate.isNotUndefined),
        children: Array.flatMap(element.children ?? [], (c) => shapesOf(p, c, undefined))
      })),
      pieces: inOrder(pieces),
      pressed: Record.filter(named, (_, part) => last.has(part))
    }
  }
)
