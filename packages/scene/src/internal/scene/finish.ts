/**
 * A finish laid on a finished scene, last of all: each mark becomes the coats its look's finish makes of it, over a
 * sheet and under a frame. The scene keeps its own marks until something writes it, so what drags, morphs, moves and
 * hits works on marks a style never touched. Tables are read once a finish, and a mark that has not changed since the
 * last frame keeps the marks it was given. No Schema and no Effect.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import * as Color from "../../Color.ts"
import type * as Look from "../look/lookTypes.ts"
import { filled, topsAt } from "./ground.ts"
import { isEllipse, isIcon, isImage, isPath, isPattern, isRect, isText } from "./guards.ts"
import { bounds, cubicOutline, outlineOf, trim } from "./outline.ts"
import type * as Scene from "./sceneTypes.ts"

type Mark = Scene.Mark
/** A mark drawn by an outline. */
type Solid = Exclude<Mark, Scene.Text | Scene.Icon | Scene.Image>
type Finish = Scene.Finish
type Palette = Scene.Scene["palette"]
type Coats = ReadonlyArray<Scene.Coat>
/** How the lines of one thing are drawn: a width of their own, else as wide as other lines. */
type Stroke = NonNullable<Finish["line"]["series"]>[number]
/** A colour in light and in dark. */
type Hues = readonly [light: string, dark: string]

// ── What a surface is ────────────────────────────────────────────────────────

/** The look's colours that are drawn as lines are, whatever they fill: an arrowhead, a dot, a bar of a barcode. */
const LINES: ReadonlySet<string> = /*#__PURE__*/ new Set(["border", "edge", "strong", "text", "text2", "grid"])

/** The look's colours that say the same thing as another, for a finish that has a row for that one only. */
const SAME: Readonly<Record<string, string>> = {
  accentLine: "accent",
  accentText: "accent",
  danger: "accent",
  muted: "grid",
  subtle: "grid"
}

const SERIES = /^categorical\.(\d+)$/

/** A row of a table by its name, never what every object has by it. */
const rowOf = <A>(rows: Readonly<Record<string, A>> | undefined, name: string): A | undefined =>
  rows !== undefined && Record.has(rows, name) ? rows[name] : undefined

/** What a list has for a category, going round; none for a name that is no category, or an empty list. */
const nthOf = <A>(all: ReadonlyArray<A>, name: string): A | undefined => {
  const nth = SERIES.exec(name)
  return nth === null || all.length === 0 ? undefined : all[globalThis.Number(nth[1]) % all.length]
}

/** What a finish says of the lines of one thing, where that may be its colour alone. */
const strokeOf = (line: string | Stroke): Stroke => (Predicate.isString(line) ? { stroke: line } : line)

const madeOf = (on: string | Scene.Made): Scene.Made => (Predicate.isString(on) ? { of: on } : on)

/** Whether a mark is a line: one with nothing in it, but for a surface that says only what it is made of. */
const isDrawn = (m: Mark): boolean => !filled(m.paint?.fill) && (m.made === undefined || filled(m.paint?.stroke))

/** What a mark is made of: what it says, else the name of its colour. */
const ownMade = (m: Mark): Scene.Made => m.made ?? { of: m.paint?.fill ?? "surface" }

/** A share as a step of a list: the first at 0, the last at 1. */
const stepOf = <A>(all: ReadonlyArray<A>, share: number): A | undefined =>
  all[Math.round(Number.clamp(share, { minimum: 0, maximum: 1 }) * (all.length - 1))]

const listOf = (coats: Scene.Coats): Coats => (Predicate.isString(coats) ? [{ fill: coats }] : coats)

/** The look's colours of what is set apart and says nothing more: as any surface, where a finish has nothing for them. */
const GROUNDS: ReadonlySet<string> = /*#__PURE__*/ new Set(["surface", "subtle", "muted"])

/** The coats of what draws nothing in any finish: what only catches a press, and the box of words that stand by themselves. */
const NOTHING: Coats = [{}]

/** Whether a mark is made of nothing (`none`): no finish draws it, nor a line round it. */
const isNothing = ({ made }: Mark): boolean => made?.of !== undefined && made.tone === undefined && !filled(made.of)

/** To how wide a drawing's line is a finish's fine one, and from how wide its bold one, in px. */
const THIN = 1.25
const BOLD = 2.5

/** From how wide a surface's border is more than the usual one, in px: in a look it is 1 or 1.5, and 2 for emphasis. */
const HEAVY = 2

/** Whether a mark is a dot on a category's line, too small for coats to be told on it. */
const isDot = (m: Solid): boolean => isEllipse(m) && Math.max(m.rx, m.ry) < 4 && SERIES.test(ownMade(m).of ?? "")

/** A line round a surface, over its coats: the name is its own. */
const round = (line: Stroke): Scene.Coat => ({ name: "border", open: true, ...line })
const bordered = (coats: Coats, line: Stroke): Coats => [
  // The mark keeps its own id where the finish has nothing but a line for it.
  ...(coats.length === 0 ? NOTHING : Array.map(coats, (c) => (c.name === "border" ? Struct.omit(c, ["name"]) : c))),
  round(line)
]

/** A finish's own coats for what a surface is made of; a danger is as what stands out, where it has none for one. */
const surfaceOf = ({ surfaces }: Finish, of: string): Scene.Surface | undefined =>
  rowOf(surfaces, of) ?? (of === "danger" ? rowOf(surfaces, "accent") : undefined)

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
    ...at(
      "line",
      line.stroke,
      ...Array.map([...Record.values(line.of ?? {}), ...(line.series ?? [])], (s) => strokeOf(s).stroke)
    ),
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
  const line = (s: Stroke): Stroke => ({
    ...s,
    ...(s.dash && { dash: Array.map(s.dash, (d) => d * k) }),
    ...(s.strokeWidth !== undefined && { strokeWidth: s.strokeWidth * k })
  })
  const { fills } = f.defs ?? {}
  return {
    ...f,
    surfaces: Record.map(f.surfaces, surface),
    ...(f.series && { series: Array.map(f.series, surface) }),
    ...(f.tones && { tones: Array.map(f.tones, surface) }),
    ...(f.sheet !== undefined && { sheet: coats(f.sheet) }),
    ...(f.frame !== undefined && { frame: coats(f.frame) }),
    line: {
      ...f.line,
      ...(f.line.widths && { widths: [f.line.widths[0] * k, f.line.widths[1] * k, f.line.widths[2] * k] }),
      ...(f.line.of && { of: Record.map(f.line.of, (s) => (Predicate.isString(s) ? s : line(s))) }),
      ...(f.line.series && { series: Array.map(f.line.series, line) })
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
  // oxlint-disable-next-line effecttsgo/prefer-effect-string -- its replacement is a function, and effect/String takes only text
  path.replace(/([a-z])([^a-z]*)/gi, (_, command: string, rest: string) => {
    const all = Option.getOrElse(String.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi)(rest), () => [])
    const at = (v: string, i: number) =>
      /a/i.test(command) && i % 7 >= 2 && i % 7 <= 4 ? v : globalThis.String(Number.round(globalThis.Number(v) * k, 3))
    return `${command}${Array.join(Array.map(all, at), " ")}`
  })

/** The parts of a mark that no coat changes: where it is, how it is held and cut, what it draws and says. */
const heldBy = (m: Solid): Solid => {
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

const shifted = (m: Solid, dx: number, dy: number): Solid =>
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

/** What a mark has but for its shape, for a line in its place. */
const shapeless = (m: Solid) => {
  if (isRect(m)) {
    const { _tag: _, height: _h, radius: _r, width: _w, x: _x, y: _y, ...rest } = m
    return rest
  }
  if (isEllipse(m)) {
    const { _tag: _, cx: _cx, cy: _cy, rx: _rx, ry: _ry, ...rest } = m
    return rest
  }
  const { _tag: _, outline: _o, ...rest } = m
  return rest
}

/** A coat's paint on a mark, with what the drawing's own paint says beside its colours. */
const coatPaint = (m: Solid, coat: Scene.Coat, first: boolean): Scene.Paint => {
  const { blend, dash, effect, opacity, strokeScaling } = m.paint ?? {}
  const { fill = "none", name: _n, open, outline: _o, shift: _s, ...rest } = coat
  const shown = (opacity ?? 1) * (coat.opacity ?? 1) * (open === true ? 1 : restOf(m))
  return {
    fill,
    ...rest,
    // A dash the drawing gives says something of its own, as a line that keeps its width does.
    ...(coat.stroke !== undefined && dash !== undefined && { dash }),
    ...(coat.stroke !== undefined && strokeScaling !== undefined && { strokeScaling }),
    ...(effect !== undefined && first && { effect }),
    ...(blend !== undefined && { blend }),
    ...((shown !== 1 || opacity !== undefined || coat.opacity !== undefined) && { opacity: shown })
  }
}

/** A mark's coats, one over another: each a mark of its own, the first under the mark's own id. */
const laid = (m: Solid, coats: Coats): ReadonlyArray<Mark> => {
  const held = heldBy(m)
  // What a mark says and links to is said once.
  const { label: _l, link: _k, ...quiet } = held
  return Array.map(coats, (coat, i): Mark => {
    const { name, open, shift } = coat
    const id = i === 0 && name === undefined ? m.id : `${m.id}#${name ?? i}`
    const base: Solid = i === 0 ? held : quiet
    const placed = shift === undefined ? base : shifted(base, shift[0], shift[1])
    const paint = coatPaint(m, coat, i === 0)
    if (open !== true) return { ...placed, id, paint }
    const line = asLine(outlineOf(placed))
    return {
      ...shapeless(placed),
      _tag: "Path",
      id,
      outline: m.drawn === undefined ? line : trim(line, 0, m.drawn),
      paint
    }
  })
}

/** A finish's sheet or frame: marks of its own over the whole of a scene. */
const wholeOf = (coats: Coats, group: string, { height, width }: Scene.Size): ReadonlyArray<Mark> =>
  Array.map(coats, ({ fill, name, outline, ...paint }, i): Mark => {
    const base = {
      id: `${group}#${name ?? i}`,
      role: "decoration",
      group,
      paint: { fill: fill ?? "none", ...paint }
    } as const
    return outline === undefined
      ? { _tag: "Rect", ...base, x: 0, y: 0, width, height }
      : { _tag: "Path", ...base, outline }
  })

/** Contrast that words need of what is behind them (WCAG 1.4.3). */
const READS = 4.5

/** A finish's colours as they are read: each name's by day and by night, and what is behind words on some coats. */
const coloursOf = (f: Finish, palette: Palette) => {
  const fills = f.defs?.fills ?? {}
  const hue = (name: string, dark: boolean): string => {
    const swatch = rowOf(f.colors, name) ?? rowOf(palette, name)
    return swatch === undefined ? name : dark ? swatch.dark ?? swatch.light : swatch.light
  }
  /** A name's colour, light and dark. */
  const both = (name: string): Hues => [hue(name, false), hue(name, true)]
  /** Whether a coat is one colour: no gradient and no pattern. */
  const isFlat = ({ fill }: Scene.Coat): boolean => filled(fill) && !Record.has(fills, fill ?? "")
  const isBusy = ({ fill = "" }: Scene.Coat): boolean => Option.exists(Record.get(fills, fill), isPattern)
  const isSolid = (name: string): boolean =>
    Array.every(
      [false, true],
      (dark) => Option.getOrElse(Option.map(Color.rgba(hue(name, dark)), (c) => c[3] >= 0.9), () => true)
    )
  /** Whether a coat hides what is under it. */
  const covers = (c: Scene.Coat): boolean => isFlat(c) && (c.opacity ?? 1) >= 0.9 && isSolid(c.fill ?? "")
  /** The colour behind words on some coats; none on dots or hatching. A gradient over a coat is no colour of its own. */
  const behind = (coats: Coats): Hues | undefined => {
    const top = Array.findLast(coats, covers)
    return Array.some(coats, isBusy) ? undefined : Option.getOrUndefined(Option.map(top, ({ fill = "" }) => both(fill)))
  }
  return { behind, both, covers, hue, isBusy }
}

/**
 * How far a colour of the look's is from its canvas (0) to its text (1), as `hue` reads the two; none for one that does
 * not read.
 */
const depthIn = (palette: Palette, hue: (name: string, dark: boolean) => string) => {
  const light = (name: string) => Option.map(Color.rgba(hue(name, false)), (c) => Color.oklch(c)[0])
  // Dark and light are the look's own: its canvas is 0, its text 1.
  const paper = Option.getOrElse(light(palette["canvas"]?.light ?? "#ffffff"), () => 1)
  const ink = Option.getOrElse(light(palette["text"]?.light ?? "#111111"), () => 0.2)
  // Below 0 where the canvas is the darker of the two; never so near it that a step means nothing.
  const span = Math.abs(paper - ink) < 0.1 ? 0.1 : paper - ink
  return (name: string): number | undefined =>
    Option.getOrUndefined(Option.map(
      Option.map(Color.rgba(rowOf(palette, name)?.light ?? name), (c) => Color.oklch(c)[0]),
      (l) => Number.clamp((paper - l) / span, { minimum: 0, maximum: 1 })
    ))
}

/** What a finish makes of any mark, its tables read once. */
const reader = (given: Finish, palette: Palette) => {
  const f = scaled(given)
  const { behind, both, covers, hue, isBusy } = coloursOf(f, palette)
  const depth = depthIn(palette, hue)
  const said = wordsIn(f)
  // A coat with an outline of its own is on a part of the sheet only.
  const sheet = Array.filter(listOf(f.sheet ?? SHEET), (c) => c.outline === undefined)
  /** The sheet's own colour, the look's canvas where there is no sheet; none for one that is all gradient or pattern. */
  const bare = Option.getOrUndefined(Array.findLast(sheet, (c) => covers(c) && (c.blend ?? "normal") === "normal"))
    ?.fill
  /** The colour of what clears a space, a gap between two slices or a halo round words: the sheet's, where it has one. */
  const clear = bare ?? said.plate ?? SHEET
  /** What words on the sheet are read against: none where it is dots or hatching, and there is a plate to lay on them. */
  const under = bare ?? (said.plate !== undefined && Array.some(sheet, isBusy) ? undefined : clear)
  /** Whether a mark is drawn to clear what is under it, or as a ring with the sheet's colour in it. */
  const isClear = (m: Mark): boolean =>
    m.made === undefined && m.paint?.fill === SHEET &&
    (isBack(m) || filled(m.paint.stroke) || rowOf(f.surfaces, SHEET) === undefined)

  /** What a line of a colour's name, or of something an app names, is drawn in. */
  const lineOf = (name: string | undefined): Stroke => {
    const { of = {}, series = [], stroke } = f.line
    if (name === undefined) return { stroke }
    if (name === SHEET || name === "surface") return strokeOf(rowOf(of, name) ?? clear)
    const row = nthOf(series, name)
    if (row !== undefined) return row
    // With no lines for categories, each keeps the look's own colour: alike, they would say nothing.
    if (SERIES.test(name) && Record.has(palette, name)) return { stroke: name }
    return telling(name) ?? { stroke }
  }
  /** The finish's own line for a colour of the look's that says something (`accent`, `danger`). */
  const telling = (name: string): Stroke | undefined => {
    const row = rowOf(f.line.of, name) ?? rowOf(f.line.of, rowOf(SAME, name) ?? name)
    return row === undefined ? undefined : strokeOf(row)
  }

  const coatsOf = ({ light: lit, of = "surface", tone }: Scene.Made): Coats => {
    const tones = f.tones ?? []
    const plain = f.surfaces["surface"] ?? []
    // With no list for them, a number and a category keep the look's own colour: alike, they would say nothing.
    const kept = (name: string) => (Record.has(palette, name) ? name : undefined)
    if (tone !== undefined) {
      return inLight(stepOf(tones, tone) ?? kept(`sequential.${1 + Math.round(tone * 4)}`) ?? plain, lit)
    }
    if (!filled(of)) return NOTHING
    const own = surfaceOf(f, of)
    if (own !== undefined) return inLight(own, lit)
    if (SERIES.test(of)) return inLight(nthOf(f.series ?? [], of) ?? kept(of) ?? plain, lit)
    if (LINES.has(of)) return [{ fill: lineOf(of).stroke }]
    if (of === SHEET || of === CLEAR) return [{ fill: clear }]
    // `surface` is what most things are; any other colour stands out as much as it is far from the canvas. With no list
    // to say how, one that says something (`accent`, `danger`) keeps the look's own.
    const deep = of === "surface" ? undefined : depth(of)
    if (deep === undefined) return inLight(plain, lit)
    return inLight(stepOf(tones, deep) ?? (GROUNDS.has(of) ? plain : of), lit)
  }

  const reads = (word: string, ground: Hues): boolean =>
    Array.every(
      Array.zip(both(word), ground),
      ([ink, on]) => Option.getOrElse(Option.map(Color.ratio(ink, on), (r) => r >= READS), () => true)
    )

  /**
   * Words' colour, and a plate under them where the surface they stand on would lose them. Words in a colour that says
   * something (`accentText`, `danger`) keep the finish's colour for it where that reads.
   */
  const wordsOn = (
    on: Scene.Made | undefined,
    name: string,
    plate: string | undefined
  ): { readonly fill: string; readonly plate?: string } => {
    const { fill, on: rows = {}, soft: quiet } = said
    const soft = name === "text2"
    const own = LINES.has(name) ? undefined : telling(name)?.stroke
    const plain = Array.ensure<string>(soft ? quiet ?? fill : fill)
    const tries = own === undefined ? plain : [own, ...plain]
    const first = plain[0] ?? f.line.stroke
    const best = (all: ReadonlyArray<string>, ground: Hues) =>
      Option.getOrUndefined(Array.findFirst(all, (c) => reads(c, ground)))
    /**
     * The first of its colours that reads on a ground, else a plate, else the sheet's colour, the look's own, black or
     * white; as it is on none known.
     */
    const over = (ground: Hues | undefined): { readonly fill: string; readonly plate?: string } => {
      const read = ground && best(tries, ground)
      if (read !== undefined) return { fill: read }
      if (plate !== undefined) return { fill: best(tries, both(plate)) ?? first, plate }
      return { fill: (ground && best([clear, "text", SHEET, "#000000", "#ffffff"], ground)) ?? first }
    }
    const onSheet = () => over(under === undefined ? undefined : both(under))
    if (on === undefined || on.of === SHEET) return onSheet()
    const row = on.of === undefined || on.tone !== undefined ? undefined : rowOf(rows, on.of)
    if (row !== undefined) {
      return { fill: (soft ? row.soft : undefined) ?? row.fill, ...(row.plate !== undefined && { plate: row.plate }) }
    }
    if (on.of === MIXED) return over(undefined)
    const coats = coatsOf(on.of === CANVAS ? { ...on, of: SHEET } : on)
    // Nothing laid on it: the words stand on the sheet.
    return Array.some(coats, (c) => filled(c.fill)) ? over(behind(coats)) : onSheet()
  }

  /** The width a finish draws a line in: its fine, plain or bold one, by how wide the drawing has it. */
  const widthOf = (width = 1): number => {
    const [fine, plain, bold] = f.line.widths ?? [width, width, width]
    return width <= THIN ? fine : width >= BOLD ? bold : plain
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
        strokeWidth: widthOf(strokeWidth),
        ...lineOf(m.made?.of ?? stroke),
        // A dash the drawing gives says something of its own.
        ...(paint.dash && { dash: paint.dash }),
        ...(cap !== undefined && { cap })
      }
    }
    if (drawn === undefined) return [own]
    return [isPath(own) ? { ...own, outline: trim(own.outline, 0, drawn) } : faded(own, restOf(m))]
  }

  const words = (m: Scene.Text): ReadonlyArray<Mark> => {
    const { drawn: _d, made: _m, on, shown: _s, ...rest } = m
    const { fill, plate } = wordsOn(on === undefined ? undefined : madeOf(on), m.paint?.fill ?? "text", said.plate)
    const own: Scene.Text = {
      ...rest,
      paint: { ...m.paint, fill, ...(filled(m.paint?.stroke) && { stroke: clear }) },
      // Words in a colour of their own inside a line are told apart by their face alone.
      ...(m.pieces && { pieces: Array.map(m.pieces, (row) => Array.map(row, ({ fill: _, ...piece }) => piece)) })
    }
    if (plate === undefined) return [own]
    const { anchor: _a, font, label: _t, lines: _l, link: _k, paint, pieces: _p, widths: _w, ...held } = rest
    const box = bounds([{ ...m, clip: undefined, pose: undefined, transform: undefined }])
    // Rounded and close, so that it stays inside a pill the words fill.
    const pad = font.size * 0.3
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
        radius: Math.min(font.size * 0.5, box.height / 2),
        paint: { fill: plate, ...(paint?.opacity !== undefined && { opacity: paint.opacity }) }
      },
      own
    ]
  }

  const icon = (m: Scene.Icon): ReadonlyArray<Mark> => {
    const { drawn: _d, made: _m, on, shown: _s, ...rest } = m
    const { fill: had = "text", stroke } = m.paint ?? {}
    // No plate is laid under an icon.
    const { fill } = wordsOn(on === undefined ? undefined : madeOf(on), had, undefined)
    const paint = { ...m.paint, ...(filled(had) && { fill }), ...(filled(stroke) && { stroke: fill }) }
    return [faded({ ...rest, paint }, restOf(m))]
  }

  const one = (m: Mark): ReadonlyArray<Mark> => {
    if (isText(m)) return words(m)
    if (isIcon(m)) return icon(m)
    if (isImage(m)) return m.drawn === undefined ? [m] : [faded(m, restOf(m))]
    // What only catches a press draws nothing in any finish.
    if (isNothing(m) || (m.made === undefined && !filled(m.paint?.fill) && !filled(m.paint?.stroke))) {
      return laid(m, NOTHING)
    }
    if (isDrawn(m)) return line(m)
    if (isBack(m)) return laid(m, isClear(m) ? [{ fill: clear }] : unlined(coatsOf(ownMade(m))))
    return solid(m)
  }

  /**
   * The line round a surface that says something: in a category's colour or one the finish has a line for, a heavy one,
   * or one in a colour an author picked. None for the usual border, or one that says again what the surface is made of.
   */
  const borderOf = (m: Solid): Stroke | undefined => {
    const { stroke = "none", strokeWidth = 1 } = m.paint ?? {}
    if (!filled(stroke) || stroke === "grid" || stroke === ownMade(m).of) return undefined
    const heavy = strokeWidth >= HEAVY
    const own = SERIES.test(stroke) ? lineOf(stroke) : telling(stroke)
    const bold = widthOf(BOLD)
    if (own !== undefined) {
      const width = own.strokeWidth ?? widthOf(HEAVY)
      return { ...own, strokeWidth: heavy ? Math.max(bold, width) : width }
    }
    // In the one colour of the finish's lines it is told from a usual border by its width alone.
    return heavy || (stroke === "strong" && strokeWidth > THIN) || !Record.has(palette, stroke)
      ? { stroke: f.line.stroke, strokeWidth: bold }
      : undefined
  }

  /** A surface: its coats, and what the drawing says by the line round it. */
  const solid = (m: Solid): ReadonlyArray<Mark> => {
    const { stroke = "none", strokeWidth } = m.paint ?? {}
    // A ring in the sheet's colour is its line, whole: an ER diagram's "zero or more", a map's dot, a merge in a git graph.
    if (isClear(m) && filled(stroke)) {
      const { dash: _, ...own } = lineOf(stroke)
      return laid(m, bordered([{ fill: clear }], { strokeWidth: widthOf(strokeWidth), ...own }))
    }
    const coats = isDot(m) ? [{ fill: lineOf(ownMade(m).of).stroke }] : coatsOf(ownMade(m))
    // A gap a type leaves between two things that touch, as between slices, unless the finish draws a line there itself.
    if (stroke === SHEET) {
      const lined = Array.some(coats, (c) => filled(c.stroke))
      return laid(m, lined ? coats : bordered(coats, { stroke: clear, strokeWidth: strokeWidth ?? 1 }))
    }
    const border = borderOf(m)
    // It takes the place of the line the finish draws round every surface: over that, its dashes would not show.
    return laid(m, border === undefined ? coats : bordered(unlined(coats), border))
  }

  const kept = new WeakMap<Mark, ReadonlyArray<Mark>>()
  return {
    defs: f.defs,
    /** What a mark is to the words on it: what it is made of, but `canvas` only where it looks as the sheet does. */
    ground: (m: Mark): Scene.Made => {
      const made = ownMade(m)
      if (made.of !== SHEET || made.tone !== undefined) return made
      const of = isClear(m) ? CLEAR : CANVAS
      const on = behind(coatsOf(of === CLEAR ? { of } : made))
      const plain = under === undefined ? undefined : both(under)
      return on !== undefined && plain !== undefined && on[0] === plain[0] && on[1] === plain[1]
        ? made
        : { ...made, of }
    },
    /** Whether it lays anything over the whole of a mark: words on one that is only a line stand on what is under it. */
    fills: (m: Mark): boolean =>
      isImage(m) || isBack(m) || (!isDrawn(m) && Array.some(coatsOf(ownMade(m)), (c) => filled(c.fill))),
    of: (m: Mark): ReadonlyArray<Mark> => {
      const known = kept.get(m)
      if (known !== undefined) return known
      const made = one(m)
      kept.set(m, made)
      return made
    },
    whole: (which: "sheet" | "frame", size: Scene.Size): ReadonlyArray<Mark> =>
      wholeOf(listOf(f[which] ?? []), HELD[which], size)
  }
}

/** A mark with so much of it shown. */
const faded = <M extends Mark>(m: M, share: number): M =>
  share === 1 ? m : { ...m, paint: { ...m.paint, opacity: (m.paint?.opacity ?? 1) * share } }

/** What was put behind words to clear what is under them, in the colour of the sheet or of the group they name. */
const isBack = (m: Mark): boolean =>
  isRect(m) && m.role === "label" && m.made === undefined && filled(m.paint?.fill) && !filled(m.paint?.stroke)

/** What of some coats is no line. */
const unlined = (coats: Coats): Coats =>
  Array.map(
    Array.filter(coats, (c) => filled(c.fill)),
    ({ dash: _d, open: _o, stroke: _s, strokeWidth: _w, ...coat }) => coat
  )

/** The groups that hold a finish's sheet and frame where the camera does not move them. */
const HELD = { sheet: "~sheet", frame: "~frame" } as const

/**
 * What words stand on where nothing is behind them, where two things are, where something cleared the space, and on what
 * is made of `canvas` where the finish paints that otherwise than its sheet.
 */
const SHEET = "canvas"
const MIXED = "~mixed"
const CLEAR = "~clear"
const CANVAS = "~canvas"

const readers = /*#__PURE__*/ new WeakMap<Finish, WeakMap<Palette, ReturnType<typeof reader>>>()
const readerOf = (finish: Finish, palette: Palette) => {
  const own = readers.get(finish) ?? new WeakMap<Palette, ReturnType<typeof reader>>()
  readers.set(finish, own)
  const known = own.get(palette) ?? reader(finish, palette)
  own.set(palette, known)
  return known
}

const wholes = /*#__PURE__*/ new WeakMap<
  ReturnType<typeof reader>,
  Map<string, readonly [ReadonlyArray<Mark>, ReadonlyArray<Mark>]>
>()
const wholesOf = (r: ReturnType<typeof reader>, scene: Scene.Scene) => {
  const own = wholes.get(r) ?? new Map<string, readonly [ReadonlyArray<Mark>, ReadonlyArray<Mark>]>()
  wholes.set(r, own)
  const key = `${scene.width} ${scene.height}`
  const known = own.get(key) ?? [r.whole("sheet", scene), r.whole("frame", scene)] as const
  own.set(key, known)
  return known
}

/**
 * Marks as a finish makes them. The plates of words that follow one another in a group lie under all of them, so that
 * none cuts its neighbour.
 */
const dressed = (r: ReturnType<typeof reader>, all: ReadonlyArray<Mark>): ReadonlyArray<Mark> => {
  const marks: Array<Mark> = []
  let held: Array<Mark> = []
  let group: string | undefined
  const lay = () => {
    marks.push(...held)
    held = []
  }
  for (const m of all) {
    const made = r.of(m)
    if (held.length > 0 && (!isText(m) || m.group !== group)) lay()
    if (isText(m)) {
      group = m.group
      marks.push(...made.slice(0, -1))
      held.push(...made.slice(-1))
    } else marks.push(...made)
  }
  lay()
  return marks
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
  const marks = [...below, ...dressed(r, scene.marks), ...over]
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

/** Whether what a mark stands on was found here, and not said. */
const isFound = ({ on }: Mark): boolean => on !== undefined && !Predicate.isString(on) && on.found === true

const sameMade = (a: Scene.Made, b: Scene.Made): boolean => a.of === b.of && a.light === b.light && a.tone === b.tone

/**
 * The scene with what its words and icons stand on said on each (`on`), where nobody said it: the topmost surface behind
 * them that a finish fills, or that they stand on two at once, or on a picture. Asked each time a look is put on, of all
 * the scene holds.
 */
const grounded = (scene: Scene.Scene, finish: Finish): Scene.Scene => {
  const asks = (m: Mark) => (isText(m) || isIcon(m)) && (m.on === undefined || isFound(m))
  if (!Array.some(scene.marks, asks)) return scene
  const { fills, ground } = readerOf(finish, scene.palette)
  const onto = (o: Mark | undefined): Scene.Made =>
    o === undefined ? { of: SHEET } : isImage(o) ? { of: MIXED } : ground(o)
  return {
    ...scene,
    marks: Array.map(scene.marks, (m, i) => {
      if (!asks(m)) return m
      const [first, ...rest] = Array.map(topsAt(scene, i, fills), onto)
      if (first === undefined) return m
      return { ...m, on: { ...(Array.every(rest, (o) => sameMade(o, first)) ? first : { of: MIXED }), found: true } }
    })
  }
}

/** A mark without what was found that it stands on. */
const ungrounded = (m: Mark): Mark => {
  if (!isFound(m)) return m
  const { on: _, ...rest } = m
  return rest
}

/** A look's finish put on a scene, or taken off it. */
export const wearing = (scene: Scene.Scene, look: Look.Look): Scene.Scene => {
  if (look.finish === undefined) {
    if (scene.finish === undefined) return scene
    const { finish: _, ...bare } = scene
    return { ...bare, marks: Array.map(scene.marks, ungrounded) }
  }
  return { ...grounded(scene, look.finish), finish: look.finish }
}
