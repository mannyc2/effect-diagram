/**
 * A scene as stable text, for snapshot tests in place of raw SVG.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { rec } from "../internal/testing/doc.ts"

/** Numbers to a tenth (or to `1 / k`), by spaces. */
const at = (ns: ReadonlyArray<number>, k = 10) => Array.join(Array.map(ns, (n) => `${Math.round(n * k) / k}`), " ")

/** Text in quotes, its backslashes, quotes and line breaks escaped. */
const quote = (t: string) =>
  `"${String.replace(String.replace(String.replace(t, /\\/g, "\\\\"), /"/g, "\\\""), /\n/g, "\\n")}"`

/** A box's corner rounding as the box allows it, when it has one. */
const rounded = (m: { readonly radius?: number | undefined; readonly width: number; readonly height: number }) => {
  const r = Math.min(m.radius ?? 0, m.width / 2, m.height / 2)
  return r > 0 && `r${at([r])}`
}

/** What a piece of a text says, and what it changes of the text's font and colour. */
const pieceOf = ({ fill, font, pad = [0, 0], text }: Text.Piece): string =>
  `(${fieldsOf({ fill, font, pad: Array.some(pad, (n) => n > 0) ? pad : undefined, text })})`

/** A mark's geometry, its words with their widths and font, and an image's fit and source. */
const shape: (m: Scene.Mark) => ReadonlyArray<unknown> = /*#__PURE__*/ Scene.matchMark({
  Rect: (m) => [at([m.x, m.y, m.width, m.height]), rounded(m)],
  Ellipse: (m) => [at([m.cx, m.cy, m.rx, m.ry])],
  Path: (m) => [
    ...Array.flatMap(m.outline.contours, (c) => [at(c.points), c.closed && "z"]),
    m.outline.fillRule === "evenodd" && "evenodd"
  ],
  Icon: (m) => [at([m.x, m.y, m.size]), m.name],
  Image: (m) => {
    const href = m.href.length > 64 ? `${String.slice(m.href, 0, 48)}…${m.href.length}` : m.href
    return [
      at([m.x, m.y, m.width, m.height]),
      rounded(m),
      m.fit ?? "cover",
      m.focus && `focus=${at(m.focus, 100)}`,
      quote(href)
    ]
  },
  Text: (m) => {
    const f = m.font
    const font = `font=${at([f.size])}/${f.weight ?? 400}${f.style === "italic" ? "/italic" : ""}`
    const leading = m.lines.length > 1 && `leading=${at([Scene.leading(f)])}`
    const widths = Array.some(m.widths, (w) => w > 0) && `widths=${at(Array.map(m.widths, (w) => Math.max(0, w)))}`
    const pieces = m.pieces !== undefined && `pieces=${Array.join(Array.map(Array.flatten(m.pieces), pieceOf), ",")}`
    return [at([m.x, m.y]), m.anchor, quote(Array.join(m.lines, "\n")), widths, font, leading, quote(f.family), pieces]
  }
})

/** A mark's or a group's clip as its line writes it. */
const clipOf: (c: Scene.ClipShape) => string = /*#__PURE__*/ Scene.matchClip({
  Rect: (c) => `clip=rect ${at([c.x, c.y, c.width, c.height])}${(c.radius ?? 0) > 0 ? ` r${at([c.radius ?? 0])}` : ""}`,
  Ellipse: (c) => `clip=ellipse ${at([c.cx, c.cy, c.rx, c.ry])}`,
  Outline: (c) =>
    `clip=outline ${Array.join(Array.map(c.outline.contours, (k) => `${at(k.points)}${k.closed ? " z" : ""}`), " ")}${
      c.outline.fillRule === "evenodd" ? " evenodd" : ""
    }`
})

/** A line's words, what is not there left out. */
const words = (...ws: ReadonlyArray<unknown>): string => Array.join(Array.filter(ws, Predicate.isString), " ")

/** `name=value`, numbers to a hundredth: nothing for a value that is not set, is empty or is the `usual` one. */
const field = (name: string, value: string | number | ReadonlyArray<number> | undefined, usual?: string | number) => {
  if (value === undefined || value === usual) return undefined
  const text = typeof value === "string" ? value : at(Array.ensure(value), 100)
  return text === "" ? undefined : `${name}=${text}`
}

/** The effects a mark or a group names: none, one or several. */
const effectsOf = (effect: string | ReadonlyArray<string> | undefined) => Array.ensure(effect ?? [])

/** A mark's or a group's clip, effects and blend. */
const styled = ({ blend, effect }: Pick<Scene.Paint, "blend" | "effect">, clip: Scene.ClipShape | undefined) => [
  clip && clipOf(clip),
  field("effect", Array.join(effectsOf(effect), ",")),
  field("blend", blend, "normal")
]

/** The colours a mark is drawn in: an unset fill is its kind's default, and a line of `none` is no line. */
const paintOf = (palette: Scene.Scene["palette"], m: Scene.Mark) => {
  const { fill, stroke } = m.paint ?? {}
  const ink = Scene.inkOf(m) ?? "none"
  const usual = ink === "none" || Record.has(palette, ink) ? ink : undefined
  return [fill ?? usual, stroke === "none" ? undefined : stroke] as const
}

/** The colours a text's pieces are set in besides its own. */
const setIn = (m: Scene.Mark) => Scene.isText(m) ? Array.map(Array.flatten(m.pieces ?? []), ({ fill }) => fill) : []

/** A mark's line, led by its id. */
const markLine = (palette: Scene.Scene["palette"]) => (m: Scene.Mark): string => {
  const p = m.paint ?? {}
  const [fill, stroke] = paintOf(palette, m)
  return words(
    m.id,
    m._tag,
    ...shape(m),
    field("fill", fill),
    field("stroke", stroke),
    stroke && field("strokeWidth", p.strokeWidth ?? 1),
    stroke && field("strokeScaling", p.strokeScaling, "scale"),
    field("dash", p.dash),
    field("dashOffset", p.dashOffset),
    field("cap", p.cap),
    field("opacity", p.opacity, 1),
    m.pose && `pose=${valueOf(m.pose)}`,
    field("transform", m.transform),
    ...styled(p, m.clip),
    field("group", m.group),
    field("link", m.link)
  )
}

/** A group's line. */
const groupLine = (g: Scene.Group): string =>
  words(
    "group",
    g.id,
    field("parent", g.parent),
    field("space", g.space, "world"),
    field("parallax", g.parallax),
    g.pose && `pose=${valueOf(g.pose)}`,
    field("transform", g.transform),
    field("opacity", g.opacity, 1),
    ...styled(g, g.clip)
  )

/** The colours a gradient, a pattern or an effect names: a stop's, a tile's, its ground's, a shadow's. */
const coloursIn = (v: unknown): ReadonlyArray<string> =>
  Array.isArray(v)
    ? Array.flatMap(v, coloursIn)
    : Array.flatMap(Record.toEntries(rec(v)), ([k, w]) =>
      (k === "color" || k === "background") && typeof w === "string" ? [w] : coloursIn(w))

/** The entries of `all` that are among `names`, by name. */
const named = <A>(all: Readonly<Record<string, A>>, names: Iterable<string | undefined>) => {
  const wanted = new Set(names)
  const found = Array.filter(Record.toEntries(all), ([name]) => wanted.has(name))
  return Array.sort(found, Order.mapInput(String.Order, ([name]: readonly [string, A]) => name))
}

/**
 * A scene as stable text for snapshot tests, in place of raw SVG: its type and drawn size, the colour tokens it
 * paints with (light, then dark; the canvas always), then a line per mark in drawing order, led by its id: its kind,
 * its geometry to a tenth of a pixel (half pixels, common in layouts, sit clear of the rounding's edges), its words
 * with their widths and font, and its paint, each as `Svg.write` draws it (an unset fill as its default, a stroke's
 * width only with a stroke, a corner no rounder than the box allows), its clip, effects, blend and group. Each
 * gradient, pattern and effect a mark or a group names is a `def` line after the colours, by its fields, and the
 * camera and each group (its map, opacity, clip, effects and blend) a line before the marks. What no one sees (parts, keys, rows, roles,
 * classes, layers, labels for screen readers, arrowhead names, the title and description, the rest of the fit
 * report, the look's name, the engine) is left out, so a drawing that shows the same gives the same text; ids stay,
 * as the lines' names. Plain.
 * @stability unstable
 */
export const snapshot = (scene: Scene.Scene): string => {
  const { camera, defs = {}, fit, groups = [], marks, palette } = scene
  const { effects = {}, fills = {} } = defs
  const paints = ["canvas", ...Array.flatMap(marks, (m) => [...paintOf(palette, m), ...setIn(m)])]
  const styles = [...Array.map(marks, (m) => m.paint?.effect), ...Array.map(groups, (g) => g.effect)]
  const fillDefs = named(fills, paints)
  const effectDefs = named(effects, Array.flatMap(styles, effectsOf))
  // A gradient's or a pattern's name shadows a token's; the canvas is always there.
  const tokens = ["canvas", ...Array.filter(paints, (name) => name !== undefined && !Record.has(fills, name))]
  const inDefs = Array.flatMap([...fillDefs, ...effectDefs], ([, def]) => coloursIn(def))
  const defLine = (kind: string) => ([name, def]: readonly [string, Scene.FillDef | Scene.EffectDef]) =>
    String.trimEnd(`def ${kind} ${name} ${def._tag} ${fieldsOf(def)}`)
  const scale = fit.scale === 1 ? undefined : `scale ${at([fit.scale], 100)}`
  return Array.join([
    words(`${scene.type} ${at([scene.width])}x${at([scene.height])}`, scale),
    ...Array.map(named(palette, [...tokens, ...inDefs]), ([token, { dark, light }]) => words(token, light, dark)),
    ...Array.map(fillDefs, defLine("fill")),
    ...Array.map(effectDefs, defLine("effect")),
    ...(camera === undefined ? [] : [`camera ${at(camera, 100)}`]),
    ...Array.map(groups, groupLine),
    ...Array.map(marks, markLine(palette))
  ], "\n")
}

/** A def's or a pose's fields, by name, as `name=value`: numbers to a hundredth, lists by commas, records in (). */
const fieldsOf = (o: object): string => {
  const fields = rec(o)
  return Array.join(
    Array.flatMap(Record.keys(fields).sort(), (k) => {
      const v = fields[k]
      return k === "_tag" || v === undefined ? [] : [`${k}=${valueOf(v)}`]
    }),
    " "
  )
}
const valueOf = (v: unknown): string => {
  if (typeof v === "number") return `${Number.round(v, 2)}`
  if (typeof v === "string") return /[\s"\\(),=]/.test(v) ? quote(v) : v
  if (Array.isArray(v)) return Array.join(Array.map(v, valueOf), ",")
  return Predicate.isObjectOrArray(v) ? `(${fieldsOf(v)})` : globalThis.String(v)
}
