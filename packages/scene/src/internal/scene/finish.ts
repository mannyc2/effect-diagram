/**
 * A finish laid on a finished scene, last of all: each mark becomes the coats its look's finish makes of it, over a
 * sheet and under a frame. The scene keeps its own marks until something writes it, so what drags, morphs, moves and
 * hits works on marks a style never touched. Tables are read once a finish, and a mark that has not changed since the
 * last frame keeps the marks it was given. No Schema and no Effect.
 */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Color from "../../Color.ts"
import type * as Look from "../look/lookTypes.ts"
import { filled, topsAt } from "./ground.ts"
import { isEllipse, isIcon, isImage, isPath, isPattern, isRect, isText } from "./guards.ts"
import { bounds, cubicOutline, outlineOf, trim } from "./outline.ts"
import type * as Scene from "./sceneTypes.ts"

type Mark = Scene.Mark
type Finish = Scene.Finish
type Palette = Scene.Scene["palette"]
type Coats = ReadonlyArray<Scene.Coat>

// ── What a surface is ────────────────────────────────────────────────────────

/** The look's colours that are drawn as lines are, whatever they fill: an arrowhead, a dot, a bar of a barcode. */
const LINES: ReadonlySet<string> = new Set(["border", "edge", "strong", "text", "text2", "grid"])

/** The look's colours that say the same thing as another, for a finish that has a row for that one only. */
const SAME: Readonly<Record<string, string>> = {
  accentLine: "accent",
  accentText: "accent",
  danger: "accent",
  muted: "grid",
  subtle: "grid"
}

const SERIES = /^categorical\.(\d+)$/

const madeOf = (on: string | Scene.Made): Scene.Made => (Predicate.isString(on) ? { of: on } : on)

/** Whether a mark is a line: one with nothing in it, but for a surface that says only what it is made of. */
const isDrawn = (m: Mark): boolean => !filled(m.paint?.fill) && (m.made === undefined || filled(m.paint?.stroke))

/** What a mark is made of: what it says, else the name of its colour. */
const ownMade = (m: Mark): Scene.Made => m.made ?? { of: m.paint?.fill ?? "surface" }

/** A share as a step of a list: the first at 0, the last at 1. */
const stepOf = <A>(all: ReadonlyArray<A>, share: number): A | undefined =>
  all[Math.round(Math.min(1, Math.max(0, share)) * (all.length - 1))]

const listOf = (coats: Scene.Coats): Coats => (Predicate.isString(coats) ? [{ fill: coats }] : coats)

type Lit = Exclude<Scene.Surface, Scene.Coats>

/** Whether a surface is said once for each light. */
const isLit = (surface: Scene.Surface): surface is Lit => Predicate.hasProperty(surface, "plain")

/** A surface's coats in a light. */
const inLight = (surface: Scene.Surface, light: Scene.Made["light"]): Coats =>
  listOf(isLit(surface) ? (light === undefined ? undefined : surface[light]) ?? surface.plain : surface)

/** How a finish paints words: as it draws lines, where it does not say. */
const wordsIn = ({ line, words }: Finish): NonNullable<Finish["words"]> => words ?? { fill: line.stroke }

/** Every colour a finish names and where it says it, for the lint: a name nothing has is painted black. */
export const coloursIn = (f: Finish) => {
  const { frame, line, series = [], sheet, surfaces, tones = [] } = f
  const words = wordsIn(f)
  const at = (where: string, ...colours: ReadonlyArray<string | undefined>) =>
    Array.map(Array.filter(colours, Predicate.isNotUndefined), (colour) => [where, colour] as const)
  const coats = (where: string, all: Scene.Coats) => Array.flatMap(listOf(all), (c) => at(where, c.fill, c.stroke))
  const surface = (where: string, s: Scene.Surface) =>
    isLit(s) ? Array.flatMap([s.plain, s.lit ?? [], s.shade ?? []], (c) => coats(where, c)) : coats(where, s)
  return Array.dedupe([
    ...Array.flatMap(Record.toEntries(surfaces), ([name, s]) => surface(`surfaces.${name}`, s)),
    ...Array.flatMap(series, (s) => surface("series", s)),
    ...Array.flatMap(tones, (s) => surface("tones", s)),
    ...at("line", line.stroke, ...Record.values(line.of ?? {}), ...Array.map(line.series ?? [], (s) => s.stroke)),
    ...at("words", ...Array.ensure(words.fill), ...Array.ensure(words.soft ?? []), words.plate),
    ...Array.flatMap(Record.toEntries(words.on ?? {}), ([name, w]) => at(`words.on.${name}`, w.fill, w.soft, w.plate)),
    ...coats("sheet", sheet ?? []),
    ...coats("frame", frame ?? [])
  ])
}

// ── A finish as it is read ───────────────────────────────────────────────────

/** A finish at its scale: every length in it, and in the tiles of its patterns. */
const scaled = (f: Finish): Finish => {
  const k = f.scale ?? 1
  if (k === 1) return f
  const coats = (c: Scene.Coats): Scene.Coats =>
    Predicate.isString(c) ? c : Array.map(c, (coat) => ({
      ...coat,
      ...(coat.stroke !== undefined && { strokeWidth: (coat.strokeWidth ?? 1) * k }),
      ...(coat.dash && { dash: Array.map(coat.dash, (d) => d * k) }),
      ...(coat.shift && { shift: [coat.shift[0] * k, coat.shift[1] * k] as const })
    }))
  const surface = (s: Scene.Surface): Scene.Surface =>
    isLit(s)
      ? { plain: coats(s.plain), ...(s.lit && { lit: coats(s.lit) }), ...(s.shade && { shade: coats(s.shade) }) }
      : coats(s)
  const { fills } = f.defs ?? {}
  return {
    ...f,
    surfaces: Record.map(f.surfaces, surface),
    ...(f.series && { series: Array.map(f.series, surface) }),
    ...(f.tones && { tones: Array.map(f.tones, surface) }),
    line: {
      ...f.line,
      ...(f.line.widths && { widths: [f.line.widths[0] * k, f.line.widths[1] * k, f.line.widths[2] * k] }),
      ...(f.line.series && {
        series: Array.map(f.line.series, (s) => (s.dash ? { ...s, dash: Array.map(s.dash, (d) => d * k) } : s))
      })
    },
    ...(fills && {
      defs: {
        ...f.defs,
        fills: Record.map(fills, (def) =>
          isPattern(def)
            ? {
              ...def,
              size: Math.max(1, def.size * k),
              ...(def.path !== undefined && { path: shrunk(def.path, k) }),
              strokeWidth: (def.strokeWidth ?? 1) * k
            }
            : def)
      }
    })
  }
}

/** Path data with every length in it `k` times as long; an arc's turn and its two flags are no lengths. */
const shrunk = (path: string, k: number): string =>
  path.replace(/([a-z])([^a-z]*)/gi, (_, command: string, rest: string) => {
    const all = rest.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []
    const at = (v: string, i: number) =>
      /a/i.test(command) && i % 7 >= 2 && i % 7 <= 4 ? v : globalThis.String(Math.round(Number(v) * k * 1000) / 1000)
    return `${command}${all.map(at).join(" ")}`
  })

/** The parts of a mark that no coat changes: where it is, how it is held and cut, what it draws and says. */
const heldBy = (m: Mark) => {
  const { drawn: _d, made: _m, on: _o, paint: _p, shown: _s, ...rest } = m
  return rest
}

/** How much of a mark shows, but for its line, while a reveal draws it. */
const restOf = ({ drawn, shown }: Mark): number => (drawn === undefined ? 1 : shown ?? drawn)

/** An outline as lines, back to where each starts, so that a reveal draws it whole. */
const asLine = (outline: Scene.Outline): Scene.Outline =>
  cubicOutline(
    Array.map(outline.contours, ({ closed, points }) => {
      const [x0 = 0, y0 = 0] = points
      const [x = 0, y = 0] = points.slice(-2)
      if (!closed || Math.abs(x - x0) + Math.abs(y - y0) < 0.01) return { points, closed: false }
      const at = (t: number) => [x + (x0 - x) * t, y + (y0 - y) * t]
      return { points: [...points, ...at(1 / 3), ...at(2 / 3), x0, y0], closed: false }
    })
  )

const shifted = (m: Mark, dx: number, dy: number): Mark =>
  isPath(m)
    ? {
      ...m,
      outline: {
        ...m.outline,
        contours: Array.map(m.outline.contours, ({ closed, points }) => ({
          closed,
          points: Array.map(points, (v, i) => v + (i % 2 === 0 ? dx : dy))
        }))
      }
    }
    : isEllipse(m)
    ? { ...m, cx: m.cx + dx, cy: m.cy + dy }
    : { ...m, x: m.x + dx, y: m.y + dy }

/** Contrast that words need of what is behind them (WCAG 1.4.3). */
const READS = 4.5

/** What a finish makes of any mark, its tables read once. */
const reader = (given: Finish, palette: Palette) => {
  const f = scaled(given)
  const fills = f.defs?.fills ?? {}
  const hue = (name: string, dark: boolean): string => {
    const swatch = f.colors?.[name] ?? palette[name]
    return swatch === undefined ? name : dark ? swatch.dark ?? swatch.light : swatch.light
  }
  const light = (name: string) => Option.map(Color.rgba(hue(name, false)), (c) => Color.oklch(c)[0])
  // Dark and light are the look's own: its canvas is 0, its text 1.
  const [paper, ink] = [
    Option.getOrElse(light(palette["canvas"]?.light ?? "#ffffff"), () => 1),
    Option.getOrElse(light(palette["text"]?.light ?? "#111111"), () => 0.2)
  ]
  // Below 0 where the canvas is the darker of the two; never so near it that a step means nothing.
  const span = Math.abs(paper - ink) < 0.1 ? 0.1 : paper - ink
  /** How far a colour of the look's is from its canvas (0) to its text (1); none for one that does not read. */
  const depth = (name: string): number | undefined =>
    Option.getOrUndefined(Option.map(
      Option.map(Color.rgba(palette[name]?.light ?? name), (c) => Color.oklch(c)[0]),
      (l) => Math.min(1, Math.max(0, (paper - l) / span))
    ))

  /** The colour of what clears a space, a gap between two slices or a halo round words: the sheet's. */
  const said = wordsIn(f)
  const clear = said.plate ?? SHEET

  /** What a line of a colour's name, or of something an app names, is drawn in. */
  const lineOf = (name: string | undefined): { readonly stroke: string; readonly dash?: ReadonlyArray<number> | undefined } => {
    const { of = {}, series = [], stroke } = f.line
    if (name === undefined) return { stroke }
    if (name === SHEET || name === "surface") return { stroke: of[name] ?? clear }
    const nth = SERIES.exec(name)
    const own = nth === null || series.length === 0 ? undefined : series[(Number(nth[1]) - 1) % series.length]
    return own ?? { stroke: of[name] ?? of[SAME[name] ?? name] ?? stroke }
  }

  const coatsOf = ({ light: lit, of = "surface", tone }: Scene.Made): Coats => {
    const tones = f.tones ?? []
    const plain = f.surfaces["surface"] ?? []
    if (tone !== undefined) return inLight(stepOf(tones, tone) ?? plain, lit)
    const own = f.surfaces[of] ?? (of === "danger" ? f.surfaces["accent"] : undefined)
    if (own !== undefined) return inLight(own, lit)
    const series = SERIES.exec(of)
    if (series !== null && f.series !== undefined && f.series.length > 0) {
      return inLight(f.series[(Number(series[1]) - 1) % f.series.length] ?? plain, lit)
    }
    if (LINES.has(of)) return [{ fill: lineOf(of).stroke }]
    // `surface` is what most things are; any other colour of the look's says how much it stands out by how far it is from the canvas.
    const deep = of === "surface" ? undefined : depth(of)
    return inLight((deep === undefined ? undefined : stepOf(tones, deep)) ?? plain, lit)
  }

  const isBusy = (coat: Scene.Coat): boolean => {
    const def = coat.fill === undefined ? undefined : fills[coat.fill]
    return def !== undefined && isPattern(def)
  }
  /** The colour behind words on some coats, light and dark; none on dots or hatching. */
  const behind = (coats: Coats): readonly [string, string] | undefined => {
    const shown = Array.filter(coats, (c) => filled(c.fill))
    if (Array.some(shown, isBusy)) return undefined
    const top = Array.findLast(shown, (c) => (c.opacity ?? 1) >= 0.9 && !gradient(c))
    return Option.getOrUndefined(Option.map(top, ({ fill = "" }) => [hue(fill, false), hue(fill, true)] as const))
  }
  const gradient = ({ fill = "" }: Scene.Coat) => {
    const def = fills[fill]
    // A veil over a coat is no colour of its own.
    return def !== undefined && !isPattern(def)
  }

  const reads = (word: string, ground: readonly [string, string]): boolean =>
    Array.every([false, true], (dark) =>
      Option.getOrElse(Option.map(Color.ratio(hue(word, dark), ground[dark ? 1 : 0]), (r) => r >= READS), () => true))

  /**
   * Words' colour, and a plate under them where the surface they stand on would lose them. Words in a colour that says
   * something (`accentText`, `danger`) keep the finish's colour for it where that reads.
   */
  const wordsOn = (on: Scene.Made | undefined, name: string): { readonly fill: string; readonly plate?: string } => {
    const { fill, on: rows = {}, plate, soft: quiet } = said
    const soft = name === "text2"
    const telling = LINES.has(name) ? undefined : f.line.of?.[SAME[name] ?? name]
    const plain = Array.ensure(soft ? quiet ?? fill : fill) as ReadonlyArray<string>
    const sheet = hue(clear, false) === SHEET ? undefined : [hue(clear, false), hue(clear, true)] as const
    const first = telling !== undefined && sheet !== undefined && reads(telling, sheet) ? telling : plain[0] ?? f.line.stroke
    const tries = telling === undefined ? plain : [telling, ...plain]
    if (on === undefined || on.of === SHEET) return { fill: first }
    const own = on.of === undefined || on.tone !== undefined ? undefined : rows[on.of]
    if (own !== undefined) {
      return { fill: (soft ? own.soft : undefined) ?? own.fill, ...(own.plate !== undefined && { plate: own.plate }) }
    }
    const under = { fill: first, ...(plate !== undefined && { plate }) }
    if (on.of === MIXED) return under
    const coats = coatsOf(on)
    // Nothing laid on it: the words stand on the sheet.
    if (!Array.some(coats, (c) => filled(c.fill))) return { fill: first }
    const ground = behind(coats)
    if (ground === undefined) return under
    const read = Array.findFirst(tries, (c) => reads(c, ground))
    return Option.match(read, { onNone: () => under, onSome: (c) => ({ fill: c }) })
  }

  /** The width a finish draws a line in: its fine, plain or bold one, by how wide the drawing has it. */
  const widthOf = (width = 1): number => {
    const [fine, plain, bold] = f.line.widths ?? [width, width, width]
    return width <= 1.25 ? fine : width >= 2.5 ? bold : plain
  }

  const laid = (m: Mark, coats: Coats): ReadonlyArray<Mark> => {
    const held = heldBy(m)
    const { blend, effect, opacity } = m.paint ?? {}
    return Array.map(coats, (coat, i) => {
      const { fill, name, open, outline: _, shift, ...rest } = coat
      const shown = (opacity ?? 1) * (coat.opacity ?? 1) * (open === true ? 1 : restOf(m))
      const own: Scene.Paint = {
        fill: fill ?? "none",
        ...rest,
        ...(effect !== undefined && i === 0 && { effect }),
        ...(blend !== undefined && { blend }),
        ...((shown !== 1 || opacity !== undefined || coat.opacity !== undefined) && { opacity: shown })
      }
      const id = i === 0 && name === undefined ? m.id : `${m.id}#${name ?? i}`
      const placed = (shift === undefined ? held : shifted(held as Mark, shift[0], shift[1])) as Mark
      if (open !== true) return { ...placed, id, paint: own }
      const line = asLine(outlineOf(placed))
      const { height: _h, radius: _r, rx: _rx, ry: _ry, width: _w, x: _x, y: _y, cx: _cx, cy: _cy, ...bare } = placed as
        & Mark
        & Partial<Omit<Scene.Rect, "_tag"> & Omit<Scene.Ellipse, "_tag">>
      return {
        ...bare,
        _tag: "Path",
        id,
        outline: m.drawn === undefined ? line : trim(line, 0, m.drawn),
        paint: own
      } as Mark
    })
  }

  const line = (m: Mark): ReadonlyArray<Mark> => {
    const { made: _m, on: _o, drawn, shown: _s, ...rest } = m
    const { fill: _f, stroke, strokeWidth, ...paint } = m.paint ?? {}
    const { cap } = f.line
    const own = {
      ...rest,
      paint: {
        ...paint,
        fill: "none",
        ...lineOf(m.made?.of ?? stroke),
        // A dash the drawing gives says something of its own.
        ...(paint.dash && { dash: paint.dash }),
        strokeWidth: widthOf(strokeWidth),
        ...(cap !== undefined && { cap })
      }
    }
    if (drawn === undefined) return [own]
    return [isPath(own) ? { ...own, outline: trim(own.outline, 0, drawn) } : faded(own, restOf(m))]
  }

  const words = (m: Scene.Text): ReadonlyArray<Mark> => {
    const { drawn: _d, made: _m, on, shown: _s, ...rest } = m
    const { fill, plate } = wordsOn(on === undefined ? undefined : madeOf(on), m.paint?.fill ?? "text")
    const own: Scene.Text = {
      ...rest,
      paint: { ...m.paint, fill, ...(filled(m.paint?.stroke) && { stroke: clear }) },
      // Words in a colour of their own inside a line are told apart by their face alone.
      ...(m.pieces && { pieces: Array.map(m.pieces, (row) => Array.map(row, ({ fill: _, ...piece }) => piece)) })
    }
    if (plate === undefined) return [own]
    const { anchor: _a, font, lines: _l, paint, pieces: _p, widths: _w, ...held } = rest
    const box = bounds([{ ...m, clip: undefined, pose: undefined, transform: undefined }])
    const pad = font.size * 0.4
    return [
      {
        ...held,
        _tag: "Rect",
        id: `${m.id}#plate`,
        role: "decoration",
        x: box.x - pad,
        y: box.y - 1,
        width: box.width + 2 * pad,
        height: box.height + 2,
        radius: 3,
        paint: { fill: plate, ...(paint?.opacity !== undefined && { opacity: paint.opacity }) }
      },
      own
    ]
  }

  const icon = (m: Scene.Icon): ReadonlyArray<Mark> => {
    const { drawn: _d, made: _m, on, shown: _s, ...rest } = m
    const { fill: had = "text", stroke } = m.paint ?? {}
    const { fill } = wordsOn(on === undefined ? undefined : madeOf(on), had)
    const paint = { ...m.paint, ...(filled(had) && { fill }), ...(filled(stroke) && { stroke: fill }) }
    return [faded({ ...rest, paint }, restOf(m))]
  }

  const one = (m: Mark): ReadonlyArray<Mark> => {
    if (isText(m)) return words(m)
    if (isIcon(m)) return icon(m)
    if (isImage(m)) return m.drawn === undefined ? [m] : [faded(m, restOf(m))]
    if (isDrawn(m)) return line(m)
    if (isBack(m)) return laid(m, [{ fill: clear }])
    const coats = coatsOf(ownMade(m))
    const all = laid(m, coats)
    // A border an author or a type picked out says something: the finish's own line of that colour goes round it.
    const border = m.made === undefined ? m.paint?.stroke ?? "none" : "none"
    const picked = border === "grid" ? undefined : f.line.of?.[border] ?? f.line.of?.[SAME[border] ?? border]
    return picked === undefined
      ? all
      : [...all, ...laid(m, [{ name: "border", open: true, stroke: picked, strokeWidth: widthOf(2) }])]
  }

  const kept = new WeakMap<Mark, ReadonlyArray<Mark>>()
  return {
    defs: f.defs,
    of: (m: Mark): ReadonlyArray<Mark> => {
      const known = kept.get(m)
      if (known !== undefined) return known
      const made = one(m)
      kept.set(m, made)
      return made
    },
    whole: (which: "sheet" | "frame", { height, width }: Scene.Size): ReadonlyArray<Mark> =>
      Array.map(listOf(f[which] ?? []), ({ fill, name, outline, ...paint }, i): Mark => {
        const base = {
          id: `${HELD[which]}#${name ?? i}`,
          role: "decoration",
          group: HELD[which],
          paint: { fill: fill ?? "none", ...paint }
        } as const
        return outline === undefined
          ? { _tag: "Rect", ...base, x: 0, y: 0, width, height }
          : { _tag: "Path", ...base, outline }
      })
  }
}

/** A mark with so much of it shown. */
const faded = <M extends Mark>(m: M, share: number): M =>
  share === 1 ? m : { ...m, paint: { ...m.paint, opacity: (m.paint?.opacity ?? 1) * share } }

/** What was put behind words to clear what is under them: a plate, in a finish's own colour. */
const isBack = (m: Mark): boolean => isRect(m) && m.role === "label" && m.made === undefined && m.paint?.fill === SHEET

/** The groups that hold a finish's sheet and frame where the camera does not move them. */
const HELD = { sheet: "~sheet", frame: "~frame" } as const

/** What words stand on where nothing is behind them, and where two things are. */
const SHEET = "canvas"
const MIXED = "~mixed"

const readers = new WeakMap<Finish, WeakMap<Palette, ReturnType<typeof reader>>>()
const readerOf = (finish: Finish, palette: Palette) => {
  const own = readers.get(finish) ?? new WeakMap<Palette, ReturnType<typeof reader>>()
  readers.set(finish, own)
  const known = own.get(palette) ?? reader(finish, palette)
  own.set(palette, known)
  return known
}

const wholes = new WeakMap<ReturnType<typeof reader>, Map<string, readonly [ReadonlyArray<Mark>, ReadonlyArray<Mark>]>>()
const wholesOf = (r: ReturnType<typeof reader>, scene: Scene.Scene) => {
  const own = wholes.get(r) ?? new Map<string, readonly [ReadonlyArray<Mark>, ReadonlyArray<Mark>]>()
  wholes.set(r, own)
  const key = `${scene.width} ${scene.height}`
  const known = own.get(key) ?? [r.whole("sheet", scene), r.whole("frame", scene)] as const
  own.set(key, known)
  return known
}

/** How `finished` lays a finish on. */
export interface FinishOptions {
  /** Whether the finish's sheet is laid under the drawing (it is unless given): not for a picture with a clear ground. */
  readonly sheet?: boolean | undefined
}

/**
 * The scene as it is drawn: the marks its finish makes of its own, over the finish's sheet and under its frame, with the
 * finish's colours and defs. Itself where it carries no finish, so what it gives can be asked again.
 */
export const finished = (scene: Scene.Scene, { sheet = true }: FinishOptions = {}): Scene.Scene => {
  const { finish, ...bare } = scene
  if (finish === undefined) return scene
  const r = readerOf(finish, scene.palette)
  const [under, over] = wholesOf(r, scene)
  const below = sheet ? under : []
  const still = (id: string): Scene.Group => ({ id, space: "viewport" })
  const groups = [
    ...(scene.groups ?? []),
    ...(below.length > 0 ? [still(HELD.sheet)] : []),
    ...(over.length > 0 ? [still(HELD.frame)] : [])
  ]
  const marks: Array<Mark> = [...below]
  for (const m of scene.marks) for (const made of r.of(m)) marks.push(made)
  marks.push(...over)
  const { effects, fills } = r.defs ?? {}
  return {
    ...bare,
    marks,
    ...(groups.length > 0 && { groups }),
    palette: { ...scene.palette, ...finish.colors },
    ...((r.defs ?? scene.defs) && {
      defs: {
        ...((fills ?? scene.defs?.fills) && { fills: { ...scene.defs?.fills, ...fills } }),
        ...((effects ?? scene.defs?.effects) && { effects: { ...scene.defs?.effects, ...effects } })
      }
    })
  }
}

// ── What words stand on ──────────────────────────────────────────────────────

const sameMade = (a: Scene.Made, b: Scene.Made): boolean => a.of === b.of && a.light === b.light && a.tone === b.tone

/**
 * The scene with what its words and icons stand on said on each (`on`), where it is not said: the surface behind their
 * middle, or that they stand on two at once. Asked once, of a drawing before it moves.
 */
export const grounded = (scene: Scene.Scene): Scene.Scene => {
  const asks = (m: Mark) => (isText(m) || isIcon(m)) && m.on === undefined
  if (!Array.some(scene.marks, asks)) return scene
  return {
    ...scene,
    marks: Array.map(scene.marks, (m, i) => {
      if (!asks(m)) return m
      const [first, ...rest] = Array.map(topsAt(scene, i), (o) => (o === undefined ? { of: SHEET } : ownMade(o)))
      if (first === undefined) return m
      return { ...m, on: Array.every(rest, (o) => sameMade(o, first)) ? first : MIXED }
    })
  }
}

/** A look's finish put on a scene, or taken off it. */
export const wearing = (scene: Scene.Scene, look: Look.Look): Scene.Scene => {
  if (look.finish === undefined) {
    if (scene.finish === undefined) return scene
    const { finish: _, ...bare } = scene
    return bare
  }
  return { ...grounded(scene), finish: look.finish }
}
