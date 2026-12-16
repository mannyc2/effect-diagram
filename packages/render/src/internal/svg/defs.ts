/**
 * What a styled drawing defines once and names from its marks and groups: the gradients and patterns its fills name,
 * the filters its effects make, and the shapes it is cut to. Nodes for any writer: `Svg.ts` writes them as text, each
 * colour a class, and `ui/BoardView.ts` as elements, each colour inline (through `Svg`'s public pieces).
 *
 * - A gradient spans the box it fills, its angle taken on the box as if it were square, so one serves every mark. A
 *   pattern's tiles are px in the space of what it fills.
 * - A filter's region is the drawn box and as far as its effects reach past it, in shares of the box, so that marks
 *   of one size share one filter and a mark keeps its filter as it moves. A box with no width or no height (a
 *   straight line) takes its region in px, as no share of nothing reaches past it.
 * - Effects chain in order, each reading what the one before drew: a shadow under it, a sticker's outline under it
 *   (and the outline's shadow under that), a glow under it or inside its edge, a blur, grain over it.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Record from "effect/Record"
import { pathData } from "./describe.ts"
import { fixed, num, xmlAttr } from "./escape.ts"

/**
 * A colour a definition paints: the property it sets, and a token or a CSS colour.
 * @stability unstable
 */
export interface DefColour {
  /** What it colours: a gradient's stop, a shadow's or a glow's flood, a pattern tile's fill or line. */
  readonly property: "stop-color" | "flood-color" | "fill" | "stroke"
  /** A palette token or a CSS colour, as the scene names it. */
  readonly value: string
}

/**
 * One definition, or a part of one: an element, its attributes, the colour it paints, what it holds. A writer writes
 * it once in its `<defs>`, under an id of its own, and names it from what it fills, filters or cuts.
 * @stability unstable
 */
export interface DefNode {
  /** The element: `linearGradient`, `stop`, `filter`, `feGaussianBlur`, `clipPath`, `rect`... */
  readonly tag: string
  /** Its attributes, each number in `num`'s format; one left out where it is undefined. */
  readonly attrs: Readonly<Record<string, string | undefined>>
  /** Attributes that name another definition, written as they are: the id named holds the drawing's prefix. */
  readonly refs?: Readonly<Record<string, string>> | undefined
  /** The colour it paints, which a writer writes its own way (a class, a style, a value). */
  readonly colour?: DefColour | undefined
  /** What it holds: a gradient's stops, a filter's primitives, a clip's shape. */
  readonly children?: ReadonlyArray<DefNode> | undefined
}

const NONE: ReadonlyArray<never> = []

const node = (tag: string, attrs: DefNode["attrs"], children?: ReadonlyArray<DefNode>): DefNode =>
  children === undefined ? { tag, attrs } : { tag, attrs, children }

/** A number unless it is the default, which goes unwritten. */
const unless = (
  v: number | undefined,
  def: number
): string | undefined => (v === undefined || v === def ? undefined : num(v))

/** A number to four places: a frequency or a share too small for `num`'s two (a grain of no size, `0`). */
const fine = /*#__PURE__*/ fixed(4)

/** The effects `names` names that `defs` defines, in order; lint reports the rest (`unknown-effect`). */
export const effectsOf = (
  defs: Scene.Defs | undefined,
  names: string | ReadonlyArray<string> | undefined
): ReadonlyArray<Scene.EffectDef> => {
  const own = defs?.effects
  if (names === undefined || own === undefined) return NONE
  return Array.flatMap(Array.ensure(names), (n) => {
    const d = Record.has(own, n) ? own[n] : undefined
    return d === undefined ? NONE : [d]
  })
}

/** The gradient or pattern `name` names in `defs`, if it names one. */
export const fillOf = (defs: Scene.Defs | undefined, name: string): Scene.FillDef | undefined => {
  const own = defs?.fills
  return own !== undefined && Record.has(own, name) ? own[name] : undefined
}

const stopsOf = (stops: ReadonlyArray<Scene.Stop>): ReadonlyArray<DefNode> =>
  Array.map(stops, (s) => ({
    tag: "stop",
    attrs: { offset: num(s.offset), "stop-opacity": unless(s.opacity, 1) },
    colour: { property: "stop-color", value: s.color }
  }))

type Pattern = Extract<Scene.FillDef, { readonly _tag: "Pattern" }>

/** A pattern's lines and bands lean 45 degrees unless it turns them its own way; dots, grids and paths stand upright. */
const LEANS: ReadonlySet<Scene.PatternKind> = /*#__PURE__*/ new Set(["hatch", "cross", "stripes"])

/** What one tile of a pattern draws: a dot, lines through its middle, a band over half of it, or its own path. */
const tile = (p: Pattern): DefNode => {
  const s = num(p.size)
  const h = num(p.size / 2)
  const opacity = unless(p.opacity, 1)
  const shape = (tag: string, attrs: DefNode["attrs"]): DefNode => ({
    tag,
    attrs: { ...attrs, opacity },
    colour: { property: "fill", value: p.color }
  })
  const lines = (d: string): DefNode => ({
    tag: "path",
    attrs: { d, fill: "none", "stroke-width": num(p.strokeWidth ?? 1), opacity },
    colour: { property: "stroke", value: p.color }
  })
  switch (p.kind) {
    case "dots":
      return shape("circle", { cx: h, cy: h, r: num(p.size / 5) })
    case "grid":
    case "cross":
      return lines(`M${h} 0V${s}M0 ${h}H${s}`)
    case "hatch":
      return lines(`M0 ${h}H${s}`)
    case "stripes":
      return shape("rect", { width: s, height: h })
    case "custom":
      return shape("path", { d: p.path ?? "" })
    default:
      return p.kind satisfies never
  }
}

/**
 * A gradient or a pattern as a definition: a gradient spans the box it fills, a pattern's tiles are px in the space of
 * what it fills. Plain.
 * @stability unstable
 */
export const fillNode = (def: Scene.FillDef): DefNode => {
  switch (def._tag) {
    case "LinearGradient": {
      // The line through the box's middle at the angle, ending where the farthest corners meet it square on.
      const a = (def.angle * Math.PI) / 180
      const dx = Math.cos(a)
      const dy = Math.sin(a)
      const r = (Math.abs(dx) + Math.abs(dy)) / 2
      const ends = { x1: fine(0.5 - dx * r), y1: fine(0.5 - dy * r), x2: fine(0.5 + dx * r), y2: fine(0.5 + dy * r) }
      return node("linearGradient", ends, stopsOf(def.stops))
    }
    case "RadialGradient":
      return node(
        "radialGradient",
        { cx: unless(def.cx, 0.5), cy: unless(def.cy, 0.5), r: unless(def.r, 0.5) },
        stopsOf(def.stops)
      )
    case "Pattern": {
      const size = num(def.size)
      const angle = def.angle ?? (LEANS.has(def.kind) ? 45 : 0)
      const ground: ReadonlyArray<DefNode> = def.background === undefined ? NONE : [{
        tag: "rect",
        attrs: { width: size, height: size },
        colour: { property: "fill", value: def.background }
      }]
      return node("pattern", {
        patternUnits: "userSpaceOnUse",
        width: size,
        height: size,
        patternTransform: angle % 360 === 0 ? undefined : `rotate(${num(angle)})`
      }, [...ground, tile(def)])
    }
    default:
      return def satisfies never
  }
}

/** How far past what it reads a shadow draws: three of its blur's sigmas, its spread and its offset. */
const shadowReach = (s: Omit<Scene.Shadow, "_tag">): number =>
  3 * s.blur + (s.spread ?? 0) + Math.max(Math.abs(s.dx), Math.abs(s.dy))

/** How far past what is drawn a run of effects draws, each reading what the one before drew. */
export const reach = (effects: ReadonlyArray<Scene.EffectDef>): number =>
  Number.sumAll(Array.map(effects, (e) => (e._tag === "Shadow"
    ? shadowReach(e)
    : e._tag === "Sticker"
    ? e.width + (e.shadow === undefined ? 0 : shadowReach(e.shadow))
    : e._tag === "Glow"
    ? 3 * e.blur
    : e._tag === "Blur"
    ? 3 * e.radius
    : 0)))

const flood = (color: string, opacity: number | undefined, result: string): DefNode => ({
  tag: "feFlood",
  attrs: { "flood-opacity": unless(opacity, 1), result },
  colour: { property: "flood-color", value: color }
})

const merged = (ins: ReadonlyArray<string>, result: string): DefNode =>
  node("feMerge", { result }, Array.map(ins, (i) => node("feMergeNode", { in: i })))

/** `from`'s shadow, its alpha grown, blurred, moved and painted; the name of the result. */
const shadowOf = (out: Array<DefNode>, s: Omit<Scene.Shadow, "_tag">, from: string, at: string): string => {
  let src = from
  const step = (tag: string, attrs: DefNode["attrs"], result: string) => {
    out.push(node(tag, { in: src, ...attrs, result }))
    src = result
  }
  if ((s.spread ?? 0) > 0) step("feMorphology", { operator: "dilate", radius: num(s.spread ?? 0) }, `${at}m`)
  if (s.blur > 0) step("feGaussianBlur", { stdDeviation: num(s.blur) }, `${at}b`)
  if (s.dx !== 0 || s.dy !== 0) step("feOffset", { dx: num(s.dx), dy: num(s.dy) }, `${at}o`)
  out.push(
    flood(s.color, s.opacity, `${at}f`),
    node("feComposite", { in: `${at}f`, in2: src, operator: "in", result: `${at}s` })
  )
  return `${at}s`
}

/** A die-cut outline: `cur` grown by the width in the outline's colour, its shadow under it, `cur` over it. */
const sticker = (out: Array<DefNode>, e: Scene.Sticker, cur: string, at: string): string => {
  if (e.width <= 0 && e.shadow === undefined) return cur
  let edge = cur
  if (e.width > 0) {
    out.push(
      node("feMorphology", { in: cur, operator: "dilate", radius: num(e.width), result: `${at}d` }),
      flood(e.color, undefined, `${at}c`),
      node("feComposite", { in: `${at}c`, in2: `${at}d`, operator: "in", result: `${at}e` })
    )
    edge = `${at}e`
  }
  const under = e.shadow === undefined ? NONE : [shadowOf(out, e.shadow, edge, `${at}s`)]
  out.push(merged(edge === cur ? [...under, cur] : [...under, edge, cur], at))
  return at
}

/** Light around `cur` (its alpha blurred and painted under it), or inside its edge (what it is not, blurred in). */
const glow = (out: Array<DefNode>, e: Scene.Glow, cur: string, at: string): string => {
  const blur = (from: string, result: string): string => {
    if (e.blur <= 0) return from
    out.push(node("feGaussianBlur", { in: from, stdDeviation: num(e.blur), result }))
    return result
  }
  if (e.inner !== true) {
    const halo = blur(cur, `${at}b`)
    out.push(
      flood(e.color, e.opacity, `${at}f`),
      node("feComposite", { in: `${at}f`, in2: halo, operator: "in", result: `${at}g` }),
      merged([`${at}g`, cur], at)
    )
    return at
  }
  out.push(node("feComponentTransfer", { in: cur, result: `${at}i` }, [
    node("feFuncA", { type: "table", tableValues: "1 0" })
  ]))
  const rim = blur(`${at}i`, `${at}b`)
  out.push(
    node("feComposite", { in: rim, in2: cur, operator: "in", result: `${at}r` }),
    flood(e.color, e.opacity, `${at}f`),
    node("feComposite", { in: `${at}f`, in2: `${at}r`, operator: "in", result: `${at}g` }),
    merged([cur, `${at}g`], at)
  )
  return at
}

/**
 * A tile of the noise grain of `size` and `seed` draws, `TILE` px square and seamless, as the address of the image a
 * filter repeats (`#id`); none to compute the noise in the filter (`feTurbulence`). A renderer that draws many frames
 * makes each tile once (`Frames`).
 */
export type Noise = (size: number, seed: number) => string | undefined

/** A noise tile's side, in the space of what grain falls on. */
export const TILE = 256

/**
 * The tile `Noise` names for grain of `size` and `seed`, as SVG to draw once: the noise the filter would compute,
 * stitched so that its edges meet when it repeats.
 */
export const noiseTile = (size: number, seed: number): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE}" height="${TILE}"><filter id="t" x="0" y="0" width="1" ` +
  `height="1" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="${
    fine(0.65 / size)
  }" numOctaves="2" seed="${num(seed)}" stitchTiles="stitch"/></filter><rect width="${TILE}" height="${TILE}" ` +
  `filter="url(#t)"/></svg>`

/** Where a filter's region starts, in the space of what it draws: a noise tile is laid on the grid at or before it. */
interface Corner {
  readonly x: number
  readonly y: number
}

/** The noise grain reads: computed, or a tile repeated from the `TILE` grid at or before the filter's corner. */
const noiseOf = (out: Array<DefNode>, e: Scene.Grain, at: string, corner: Corner, noise: Noise | undefined): void => {
  const tile = noise?.(e.size ?? 1, e.seed ?? 0)
  if (tile === undefined) {
    out.push(node("feTurbulence", {
      type: "fractalNoise",
      baseFrequency: fine(0.65 / (e.size ?? 1)),
      numOctaves: "2",
      seed: e.seed === undefined ? undefined : `${e.seed}`,
      result: `${at}n`
    }))
    return
  }
  const x = Math.floor(corner.x / TILE) * TILE
  const y = Math.floor(corner.y / TILE) * TILE
  out.push(
    {
      tag: "feImage",
      attrs: { x: num(x), y: num(y), width: `${TILE}`, height: `${TILE}`, result: `${at}t` },
      refs: { href: tile }
    },
    node("feTile", { in: `${at}t`, result: `${at}n` })
  )
}

/**
 * Noise as fine as `size`, kept where `cur` is drawn: specks where its alpha runs high, in `color` up to `amount` and
 * over `cur` (soft light and overlay leave white as it is, so paper takes specks); or, with no colour, all of it at
 * `amount`, mixed over `cur` as soft light.
 */
const grain = (
  out: Array<DefNode>,
  e: Scene.Grain,
  cur: string,
  at: string,
  corner: Corner,
  tiles: Noise | undefined
): string => {
  if (e.amount <= 0) return cur
  const noise = e.monochrome === true && e.color === undefined ? `${at}m` : `${at}n`
  noiseOf(out, e, at, corner, tiles)
  if (e.color !== undefined) {
    out.push(
      node("feComponentTransfer", { in: noise, result: `${at}a` }, [
        node("feFuncA", { type: "table", tableValues: `0 0 ${num(e.amount)}` })
      ]),
      flood(e.color, undefined, `${at}f`),
      node("feComposite", { in: `${at}f`, in2: `${at}a`, operator: "in", result: `${at}s` }),
      node("feComposite", { in: `${at}s`, in2: cur, operator: "in", result: `${at}c` }),
      merged([cur, `${at}c`], at)
    )
    return at
  }
  if (e.monochrome === true) {
    out.push(node("feColorMatrix", { in: `${at}n`, type: "saturate", values: "0", result: noise }))
  }
  out.push(
    node("feComponentTransfer", { in: noise, result: `${at}a` }, [
      node("feFuncA", { type: "linear", slope: "0", intercept: num(e.amount) })
    ]),
    node("feComposite", { in: `${at}a`, in2: cur, operator: "in", result: `${at}c` }),
    node("feBlend", { in: `${at}c`, in2: cur, mode: "soft-light", result: at })
  )
  return at
}

/** One effect's primitives, reading `cur`; the name of what it draws, `cur` itself when it draws nothing. */
const lower = (
  out: Array<DefNode>,
  e: Scene.EffectDef,
  cur: string,
  at: string,
  corner: Corner,
  noise: Noise | undefined
): string => {
  switch (e._tag) {
    case "Shadow":
      out.push(merged([shadowOf(out, e, cur, at), cur], at))
      return at
    case "Sticker":
      return sticker(out, e, cur, at)
    case "Glow":
      return glow(out, e, cur, at)
    case "Blur":
      if (e.radius <= 0) return cur
      out.push(node("feGaussianBlur", { in: cur, stdDeviation: num(e.radius), result: at }))
      return at
    case "Grain":
      return grain(out, e, cur, at, corner, noise)
    default:
      return e satisfies never
  }
}

/** Rounded up to two places: a share of the box at least as far as the reach. */
const up = (v: number): number => Math.ceil(v * 100) / 100

/**
 * The filter for effects on what an element draws in `box` (in the element's space), its lines `stroke` wide; none
 * when the effects draw nothing. Grain repeats `noise`'s tile when it gives one.
 */
const filterNode = (
  effects: ReadonlyArray<Scene.EffectDef>,
  box: Scene.Box,
  stroke: number,
  noise?: Noise
): DefNode | undefined => {
  const out: Array<DefNode> = []
  const pad = reach(effects) + stroke / 2 + 1
  const corner = { x: box.x - pad, y: box.y - pad }
  let cur = "SourceGraphic"
  for (const [i, e] of effects.entries()) cur = lower(out, e, cur, `e${i}`, corner, noise)
  if (out.length === 0) return undefined
  const w = box.width
  const h = box.height
  const region = w >= 1 && h >= 1
    ? { x: num(-up(pad / w)), y: num(-up(pad / h)), width: num(1 + 2 * up(pad / w)), height: num(1 + 2 * up(pad / h)) }
    : {
      filterUnits: "userSpaceOnUse",
      x: num(box.x - pad),
      y: num(box.y - pad),
      width: num(w + 2 * pad),
      height: num(h + 2 * pad)
    }
  return node("filter", { ...region, "color-interpolation-filters": "sRGB" }, out)
}

/**
 * A shape to cut to as a definition (`<clipPath>`), in the space of what it cuts. Plain.
 * @stability unstable
 */
export const clipNode = (c: Scene.ClipShape): DefNode => {
  switch (c._tag) {
    case "Rect": {
      const w = Math.max(0, c.width)
      const h = Math.max(0, c.height)
      const rx = c.radius !== undefined && c.radius > 0 ? num(Math.min(c.radius, w / 2, h / 2)) : undefined
      return node("clipPath", {}, [node("rect", { x: num(c.x), y: num(c.y), width: num(w), height: num(h), rx })])
    }
    case "Ellipse":
      return node("clipPath", {}, [
        node("ellipse", { cx: num(c.cx), cy: num(c.cy), rx: num(Math.max(0, c.rx)), ry: num(Math.max(0, c.ry)) })
      ])
    case "Outline":
      return node("clipPath", {}, [
        node("path", { d: pathData(c.outline), "clip-rule": c.outline.fillRule === "evenodd" ? "evenodd" : undefined })
      ])
    default:
      return c satisfies never
  }
}

/** A definition as text, with `id` when given; `paint` writes its colour as an attribute (a class, or a style). */
export const writeNode = (n: DefNode, paint: (c: DefColour) => string, id?: string): string => {
  let out = id === undefined ? `<${n.tag}` : `<${n.tag} id="${id}"`
  for (const k in n.attrs) {
    const v = n.attrs[k]
    if (v !== undefined) out += ` ${k}="${xmlAttr(v)}"`
  }
  // A reference is written as it is: escaping would drop the prefix's placeholder from the id it names.
  for (const k in n.refs) out += ` ${k}="${n.refs[k]}"`
  if (n.colour !== undefined) out += paint(n.colour)
  if (n.children === undefined || n.children.length === 0) return `${out}/>`
  out += ">"
  for (const c of n.children) out += writeNode(c, paint)
  return `${out}</${n.tag}>`
}

/** What a mark draws its lines with: its stroke's width, none without a stroke. */
export const strokeOf = (m: Scene.Mark): number =>
  m.paint?.stroke === undefined || m.paint.stroke === "none" ? 0 : Math.max(0, m.paint.strokeWidth ?? 1)

/**
 * Whether a mark is drawn through definitions or a wrapper: it is cut, takes effects, or blends. The writer draws such
 * a mark inside a `<g>` for its clip, inside one for its filter and blend. Plain.
 * @stability unstable
 */
export const styledMark = (m: Scene.Mark): boolean =>
  m.clip !== undefined || m.paint?.effect !== undefined || (m.paint?.blend !== undefined && m.paint.blend !== "normal")

/**
 * The filter for a mark's effects (those `defs` defines), on the mark's box and line; none when it takes none or they
 * draw nothing. Grain repeats `noise`'s tile when it gives one.
 */
export const markFilter = (m: Scene.Mark, defs: Scene.Defs | undefined, noise?: Noise): DefNode | undefined => {
  const effects = effectsOf(defs, m.paint?.effect)
  return effects.length === 0 ? undefined : filterNode(effects, Scene.bounds([m]), strokeOf(m), noise)
}

type Matrix = Scene.Matrix

const times = (p: Matrix, q: Matrix): Matrix => [
  p[0] * q[0] + p[2] * q[1],
  p[1] * q[0] + p[3] * q[1],
  p[0] * q[2] + p[2] * q[3],
  p[1] * q[2] + p[3] * q[3],
  p[0] * q[4] + p[2] * q[5] + p[4],
  p[1] * q[4] + p[3] * q[5] + p[5]
]

const within = (t: Matrix | undefined, own: Matrix | undefined): Matrix | undefined =>
  t === undefined ? own : own === undefined ? t : times(t, own)

/** Each mark nodes draw, through `t` and the map of each node that holds it. */
const marksOf = (all: ReadonlyArray<Scene.Nested>, t: Matrix | undefined, out: Array<Scene.Mark>): void => {
  for (const n of all) {
    switch (n._tag) {
      case "Camera":
      case "Group":
        marksOf(n.children, within(t, n.transform), out)
        break
      case "Layer":
        marksOf(n.children, t, out)
        break
      case "Posed":
        out.push({ ...n.mark, transform: within(t, n.transform) })
        break
      default:
        out.push(t === undefined ? n : { ...n, transform: within(t, n.transform) })
    }
  }
}

/** What nodes draw, in the space that holds them (through `t`, a group's map): its box and its widest line. */
export const drawnBy = (
  all: ReadonlyArray<Scene.Nested>,
  t: Matrix | undefined
): { readonly box: Scene.Box; readonly stroke: number } => {
  const marks: Array<Scene.Mark> = []
  marksOf(all, t, marks)
  return { box: Scene.bounds(marks), stroke: Math.max(0, Number.ReducerMax.combineAll(Array.map(marks, strokeOf))) }
}

/** A run of a group as writers draw it (`Scene.nested`): its map, opacity, clip, effects and blend, and what it holds. */
type GroupNode = Extract<Scene.Nested, { readonly _tag: "Group" }>

/**
 * The filter for a group's effects (those `defs` defines), on all it draws at once, in the space that holds it; none
 * when it takes none or they draw nothing. Grain repeats `noise`'s tile when it gives one.
 */
export const groupFilter = (g: GroupNode, defs: Scene.Defs | undefined, noise?: Noise): DefNode | undefined => {
  const effects = effectsOf(defs, g.effect)
  if (effects.length === 0) return undefined
  const drawn = drawnBy(g.children, g.transform)
  return filterNode(effects, drawn.box, drawn.stroke, noise)
}
