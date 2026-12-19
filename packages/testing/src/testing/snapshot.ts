/**
 * A scene as stable text, for snapshot tests in place of raw SVG (the test kits, U-recommended).
 *
 * @stability unstable
 * @since 1.0.0
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Number from "effect/Number"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { rec } from "../internal/testing/doc.ts"
import { isIcon, isText, matchMark } from "../internal/testing/tags.ts"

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

/** A mark's geometry, its words with their widths and font, and an image's fit and source. */
const shape: (m: Scene.Mark) => ReadonlyArray<unknown> = /*#__PURE__*/ matchMark({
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
    const leading = m.lines.length > 1 && `leading=${at([(f.lineHeight ?? 1.25) * f.size])}`
    const widths = Array.some(m.widths, (w) => w > 0) && `widths=${at(Array.map(m.widths, (w) => Math.max(0, w)))}`
    return [at([m.x, m.y]), m.anchor, quote(Array.join(m.lines, "\n")), widths, font, leading, quote(f.family)]
  }
})

/** A clip's shapes, told apart by tag; taken from the proxy once, here. */
const { $match: matchClip } = /*#__PURE__*/ Data.taggedEnum<Scene.ClipShape>()

/** A mark's or a group's clip as its line writes it. */
const clipOf: (c: Scene.ClipShape) => string = /*#__PURE__*/ matchClip({
  Rect: (c) => `clip=rect ${at([c.x, c.y, c.width, c.height])}${(c.radius ?? 0) > 0 ? ` r${at([c.radius ?? 0])}` : ""}`,
  Ellipse: (c) => `clip=ellipse ${at([c.cx, c.cy, c.rx, c.ry])}`,
  Outline: (c) =>
    `clip=outline ${Array.join(Array.map(c.outline.contours, (k) => `${at(k.points)}${k.closed ? " z" : ""}`), " ")}${
      c.outline.fillRule === "evenodd" ? " evenodd" : ""
    }`
})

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
  const token = (t: string | undefined): t is string => t !== undefined && Record.has(scene.palette, t)
  const used = new Set(token("canvas") ? ["canvas"] : [])
  // The gradients, patterns and effects the marks and groups name, each written once as a `def` line.
  const fillDefs = scene.defs?.fills ?? {}
  const effectDefs = scene.defs?.effects ?? {}
  const fills = new Set<string>()
  const effects = new Set<string>()
  /** A mark's or a group's clip, effects and blend. */
  const styled = (
    clip: Scene.ClipShape | undefined,
    effect: string | ReadonlyArray<string> | undefined,
    blend: Scene.BlendMode | undefined
  ) => {
    const named = effect === undefined ? [] : typeof effect === "string" ? [effect] : effect
    for (const e of named) if (Record.has(effectDefs, e)) effects.add(e)
    return [
      clip !== undefined && clipOf(clip),
      named.length > 0 && `effect=${Array.join(named, ",")}`,
      blend !== undefined && blend !== "normal" && `blend=${blend}`
    ]
  }
  /** Notes the colours and the gradient or pattern a mark paints with: a gradient's or a pattern's name shadows a token's. */
  const note = (fill: string | undefined, stroke: string | undefined) => {
    if (fill !== undefined && Record.has(fillDefs, fill)) fills.add(fill)
    else if (token(fill)) used.add(fill)
    if (token(stroke)) used.add(stroke)
  }
  const line = (m: Scene.Mark): string => {
    const p = m.paint ?? {}
    const ink = isText(m) ? "text" : isIcon(m) ? "text2" : "none"
    const fill = p.fill ?? (ink === "none" || token(ink) ? ink : undefined)
    const stroke = p.stroke === "none" ? undefined : p.stroke
    note(fill, stroke)
    return Array.join(
      Array.filter([
        m.id,
        m._tag,
        ...shape(m),
        fill !== undefined && `fill=${fill}`,
        stroke !== undefined && `stroke=${stroke} strokeWidth=${at([p.strokeWidth ?? 1], 100)}`,
        p.dash?.length && `dash=${at(p.dash, 100)}`,
        p.dashOffset !== undefined && `dashOffset=${at([p.dashOffset], 100)}`,
        p.cap !== undefined && `cap=${p.cap}`,
        p.opacity !== undefined && p.opacity !== 1 && `opacity=${at([p.opacity], 100)}`,
        m.transform && `transform=${at(m.transform, 100)}`,
        ...styled(m.clip, p.effect, p.blend),
        m.group !== undefined && `group=${m.group}`,
        m.link !== undefined && `link=${m.link}`
      ], (w) => typeof w === "string"),
      " "
    )
  }
  const marks = Array.map(scene.marks, line)
  const groups = Array.map(scene.groups ?? [], (g) =>
    Array.join(
      Array.filter([
        "group",
        g.id,
        g.parent !== undefined && `parent=${g.parent}`,
        g.space === "viewport" && "space=viewport",
        g.parallax !== undefined && `parallax=${at([g.parallax], 100)}`,
        g.pose !== undefined && `pose=${valueOf(g.pose)}`,
        g.transform && `transform=${at(g.transform, 100)}`,
        g.opacity !== undefined && g.opacity !== 1 && `opacity=${at([g.opacity], 100)}`,
        ...styled(g.clip, g.effect, g.blend)
      ], (w) => typeof w === "string"),
      " "
    ))
  const camera = scene.camera === undefined ? [] : [`camera ${at(scene.camera, 100)}`]
  if (Record.has(fillDefs, "canvas")) fills.add("canvas")
  const defLine = (kind: "fill" | "effect", name: string, def: Scene.FillDef | Scene.EffectDef) => {
    // Its colours are the palette's when they are tokens: a stop's, a tile's, its ground's, a shadow's.
    const colours = (v: unknown): void => {
      if (typeof v !== "object" || v === null) return
      for (const [k, w] of Record.toEntries(v)) {
        if ((k === "color" || k === "background") && typeof w === "string" && token(w)) used.add(w)
        else colours(w)
      }
    }
    colours(def)
    return String.trimEnd(`def ${kind} ${name} ${def._tag} ${fieldsOf(def)}`)
  }
  const defs = [
    ...Array.flatMap([...fills].sort(), (n) => (fillDefs[n] === undefined ? [] : [defLine("fill", n, fillDefs[n])])),
    ...Array.flatMap(
      [...effects].sort(),
      (n) => (effectDefs[n] === undefined ? [] : [defLine("effect", n, effectDefs[n])])
    )
  ]
  const palette = Array.map(
    [...used].sort(),
    (t) => String.trim(Array.join([t, scene.palette[t]?.light ?? "", scene.palette[t]?.dark ?? ""], " "))
  )
  const scale = scene.fit.scale === 1 ? "" : ` scale ${at([scene.fit.scale], 100)}`
  return Array.join([
    `${scene.type} ${at([scene.width])}x${at([scene.height])}${scale}`,
    ...palette,
    ...defs,
    ...camera,
    ...groups,
    ...marks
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
const valueOf = (v: unknown): string =>
  typeof v === "number"
    ? `${Number.round(v, 2)}`
    : typeof v === "string"
    ? /[\s"\\(),=]/.test(v) ? `"${String.replace(String.replace(v, /\\/g, "\\\\"), /"/g, "\\\"")}"` : v
    : Array.isArray(v)
    ? Array.join(Array.map(v, valueOf), ",")
    : Predicate.isObjectOrArray(v)
    ? `(${fieldsOf(v)})`
    : globalThis.String(v)
