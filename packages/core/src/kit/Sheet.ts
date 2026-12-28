/**
 * One drawing's sheet: its words measured once, its marks drawn by part in three layers, the author's layout rules
 * answered in one place, and the scene they make, the title over them and the margin round them. A drawing places
 * its parts from (0, 0); `done` moves them under the title. And `dodge`, the one way a label finds a free spot; items in
 * sections (`runs`, `unused`), the two forms of a type that runs across or down (`wideNarrow`), and a line cut round
 * what crosses it (`pieces`).
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Track from "@effect-diagram/layout/Track"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import type * as Fit from "../Fit.ts"
import { widest } from "../internal/kits/chart.ts"
import { paints } from "../internal/kits/chartPaints.ts"
import type { DrawAttempt } from "../internal/run/diagramTypes.ts"
import * as D from "./Draw.ts"

export type At = readonly [x: number, y: number]
export type Box = D.Box
type Code = Problem.Problem["code"]
type Points = ReadonlyArray<number>

/** Words measured in the font and colour they are set in. Not given: no size, and nothing drawn. */
export interface Words {
  readonly given: boolean
  readonly box: Text.Box
  readonly font: Text.Font
  readonly fill: string
  readonly width: number
  readonly height: number
}

/** What a mark draws: a part by its key, or with an id of its own, a link, the morph key, data row and other parts. */
export type Of = string | undefined | {
  readonly part?: string
  readonly id?: string
  readonly link?: string
  readonly key?: string
  readonly row?: number
  readonly parts?: ReadonlyArray<string>
}

/** How a mark is drawn, past its paint. */
export interface Options {
  readonly role?: Scene.Role
  readonly radius?: number
  readonly label?: string
  readonly closed?: boolean
  readonly anchor?: Scene.Text["anchor"]
  /** Set on a box of the canvas's colour, so it reads over a line or a mark; a number shows that much of the box. */
  readonly halo?: boolean | number
}
/** An arrow's line, when not the look's, and whether it has a head at its first point too, or its points are a cubic's. */
export interface ArrowOptions extends Options {
  readonly both?: boolean
  readonly curve?: boolean
  readonly paint?: Scene.Paint
}

/** What a type says of itself: the rules it honours besides `Nudge` (or why none), its parts, what else a rule may name. */
interface Own {
  readonly honors?: ReadonlyArray<Layout.Tag> | string | undefined
  readonly collections: ReadonlyArray<Part.Keying>
  readonly names?: ReadonlyArray<string> | undefined
  /** The engines a model may name, a type with more than one drawing, this one first. */
  readonly engines?: ReadonlyArray<string> | undefined
  /** Half the margin at a wide size. */
  readonly compact?: boolean | undefined
}

/** The name of a mark that goes with another of its part's: `label#back`. */
const under = (name: string, what: string) => (name === "" ? what : `${name}#${what}`)

/** A mark's id (its part's key, then what it is of the part), its role, what it draws and what it says. */
const base = (of: Of, name: string, plain: Scene.Role, { label, role = plain }: Options) => {
  const tags = Predicate.isString(of) ? { part: of } : of
  const own = tags?.id ?? tags?.part
  const id = own === undefined ? name : name === "" ? own : `${own}#${name}`
  return { ...tags, ...(label === undefined ? {} : { label }), role, id }
}

/** A path through corner points, its corners rounded by up to `radius`. */
export const rounded = (points: ReadonlyArray<At>, radius: number): Array<number> =>
  Array.fromIterable(Layout.rounded(points, radius))

/** Draws marks into one layer. */
export const painter = (m: Look.Metrics, out: Array<Scene.Mark>) => {
  const rect = (of: Of, name: string, [x, y, width, height]: Box, paint: Scene.Paint, o: Options = {}) => {
    out.push({ _tag: "Rect", ...base(of, name, "node", o), x, y, width, height, paint, radius: o.radius ?? 0 })
  }
  /** One path of several runs. */
  const paths = (of: Of, name: string, runs: ReadonlyArray<Points>, paint: Scene.Paint, o: Options = {}) => {
    const outline = Scene.cubicOutline(Array.map(runs, (points) => ({ points, closed: o.closed ?? false })))
    out.push({ _tag: "Path", ...base(of, name, "edge", o), outline, paint })
  }
  const path = (of: Of, name: string, points: Points, paint: Scene.Paint, o: Options = {}) =>
    paths(of, name, [points], paint, o)
  return {
    rect,
    path,
    paths,
    /** A circle, or an ellipse with an `ry` of its own. */
    circle: (
      of: Of,
      name: string,
      [cx, cy, rx, ry = rx]: readonly [...At, rx: number, ry?: number],
      paint: Scene.Paint,
      o: Options = {}
    ) => {
      out.push({ _tag: "Ellipse", ...base(of, name, "node", o), cx, cy, rx, ry, paint })
    },
    text: (of: Of, name: string, w: Words, [x, top]: At, o: Options = {}) => {
      if (!w.given) return
      const { anchor = "start", halo = false } = o
      const { ascent, lines, widths } = w.box
      if (w.height > 0 && halo !== false && halo !== 0) {
        const shown = globalThis.Number(halo)
        const paint = shown < 1 ? { fill: "canvas", opacity: shown } : { fill: "canvas" }
        rect(of, under(name, "back"), D.textBox(w.box, x, top, anchor), paint, { role: "label", radius: 3 })
      }
      const set = { x, y: top + ascent, lines, widths, font: w.font, anchor, paint: { fill: w.fill } }
      out.push({ _tag: "Text", ...base(of, name, "label", o), ...set })
    },
    /** A line through points, its corners rounded, a head at its last point, and at its first when `both`. */
    arrow: (of: Of, name: string, points: ReadonlyArray<At>, o: ArrowOptions = {}) => {
      const paint = { stroke: "edge", ...o.paint, strokeWidth: o.paint?.strokeWidth ?? m.stroke.edge }
      const long = m.arrowhead.lengthPerStroke * paint.strokeWidth
      const half = m.arrowhead.halfWidthPerStroke / m.arrowhead.lengthPerStroke
      const unit = D.poly([0, 0.5 - half, 1, 0.5, 0, 0.5 + half])
      const heads: Array<Array<number>> = []
      /** The line cut short at its last point, for the head there. */
      const headed = (line: ReadonlyArray<At>): ReadonlyArray<At> => {
        const [x, y] = line.at(-1) ?? [0, 0]
        const [x0, y0] = line.at(-2) ?? [x, y]
        const far = Math.hypot(x - x0, y - y0) || 1
        const ux = (x - x0) / far
        const uy = (y - y0) / far
        heads.push(Geometry.placeMarker(unit, x, y, ux, uy, long))
        return [...line.slice(0, -1), [x - ux * long, y - uy * long]]
      }
      const cut = o.both === true ? headed(Array.reverse(headed(points))) : headed(points)
      path(of, name, o.curve ? Array.flatten(cut) : rounded(cut, o.radius ?? 2 * m.space.grid), paint, o)
      Array.forEach(heads, (head, i) => {
        path(of, under(name, i === 0 ? "head" : "tail"), head, { fill: paint.stroke }, { ...o, closed: true })
      })
    }
  }
}

/** A side's length as a `Size` has it, and that rule: it is told where the side cannot be so long. */
interface Side {
  readonly px: number
  readonly by: Layout.Asked
}
/** What the `Size`s of one thing have asked so far: its width, the least it may be, and its height. */
interface Sides {
  readonly least: number
  readonly width?: Side | undefined
  readonly height?: Side | undefined
}
const UNSIZED: Sides = { least: 0 }

/** The author's rules as a type answers them: each one's targets as part keys, those it cannot honour or meet said. */
const answered = (
  type: string,
  model: unknown,
  { engine, rules: given = [] }: Layout.Settings,
  own: Own,
  em: number
) => {
  const rules = Layout.asked(given)
  const { engines = [], honors = [], names = [] } = own
  const parts = Array.flatMap(
    own.collections,
    (c) => Array.map(Part.keyed(model, c), ([id, e]) => [c.key, id, e, Part.key({ collection: c.key, id })] as const)
  )
  const known = new Set([type, "title", ...names, ...Array.map(parts, (p) => p[3])])
  const targets = (t: Layout.Targets) => D.targetsOf(t, parts, type)
  const problems: Array<Problem.Problem> = []
  /** The rules the drawing has taken something from. */
  const used = new Set<Layout.Rule>()
  if (engine !== undefined && !engines.includes(engine)) {
    const message = `a ${type} has its own layout, not ${engine}`
    problems.push(Problem.removable("unknown-engine", "/layout/engine", message))
  }
  const honored: ReadonlyArray<Layout.Tag> = Predicate.isString(honors) ? [] : ["Nudge", ...honors]
  // One word on a rule not kept; a name of it that is no part here (`misnamed`) is said beside that, not for it.
  const say = (code: Code, { pointer: at = Layout.RULES }: Layout.Asked, message: string) => {
    if (!Array.some(problems, (p) => p.at === at && p.code !== "dangling-ref")) {
      problems.push(Problem.removable(code, at, message))
    }
  }
  const miss = (code: Code, rule: Layout.Asked, why: string) => say(code, rule, `the ${rule._tag} rule is not ${why}`)
  const asked = Array.flatMap(rules, (rule) => {
    const keys = Layout.namesOf(rule, targets)
    const can = honored.includes(rule._tag)
    if (can && Array.some(keys, (k) => known.has(k))) {
      problems.push(...D.misnamed(rule, parts, (id) => known.has(id)))
      return [{ rule, keys }]
    }
    if (can) miss("unmet", rule, "met: it names no part")
    else if (!Predicate.isString(honors)) {
      miss("unhonored", rule, `honoured: this form of a ${type} honours ${Array.join(honored, ", ")}`)
    } else say("unhonored", rule, `a ${type} places its parts itself and honours no ${rule._tag} rule: ${honors}`)
    return []
  })
  /** The rules of a tag that name all of these. */
  const of = <T extends Layout.Tag>(tag: T, ...named: ReadonlyArray<string>) =>
    Array.flatMap(asked, ({ keys, rule }) => {
      if (!Predicate.isTagged(rule, tag) || !Array.every(named, (k) => keys.includes(k))) return []
      used.add(rule)
      return [{ rule, keys }]
    })
  /** A rule's number within what a drawing can take, which is said when it was not. */
  const held = (rule: Layout.Asked, v: number, [lo, hi]: At) => {
    const h = Number.clamp(v, { minimum: lo, maximum: hi })
    if (h !== v) miss("unmet", rule, `met: ${v} is held to ${h}`)
    return h
  }
  /** How far the author's nudges move something, in px. */
  const nudge = (target: string): At => {
    // Asked of every part drawn, and most drawings have no rules.
    if (asked.length === 0) return [0, 0]
    const by = Array.map(of("Nudge", target), ({ rule }) => {
      const { dx = 0, dy = 0 } = rule
      return [held(rule, dx, [-50, 50]) * em, held(rule, dy, [-50, 50]) * em] as const
    })
    return [Number.sumAll(Array.map(by, ([dx]) => dx)), Number.sumAll(Array.map(by, ([, dy]) => dy))]
  }
  const points: Record<string, Scene.Point> = {}
  return {
    problems,
    points,
    nudge,
    /** Says why a rule is not met, unless it is said already. */
    unmet: (rule: Layout.Rule, why: string) => miss("unmet", rules[given.indexOf(rule)] ?? rule, `met: ${why}`),
    /** Says each rule that changed nothing, once all is drawn. */
    idle: () =>
      Array.forEach(asked, ({ rule }) => {
        if (!used.has(rule)) miss("unmet", rule, "met: it names nothing it can change here")
      }),
    /** Where a part goes, its named point: where the drawing puts it, moved by the author's nudges, with all its marks. */
    put: (part: string, [x, y]: At): At => {
      const [dx, dy] = nudge(part)
      points[part] = { x: x + dx, y: y + dy }
      return [x + dx, y + dy]
    },
    /**
     * How large something is: what the author's `Size`s of it say, else its own size, a width of at most `widest`. They
     * are read in turn, as the engines read them: a later `width` drops the `minWidth` before it, and a later `aspect`
     * makes the height anew. A side no rule gives keeps the shape, or its own length when the sides are `free`; an
     * `aspect` sets the height its rule leaves out, and a `minWidth` is what it is at least, with room for it or not. A
     * side out of bounds is said of the rule that gives it.
     */
    size: (
      target: string,
      [w, h]: At,
      [lo, hi, widest = hi]: readonly [lo: number, hi: number, widest?: number] = [0, 4000],
      free = false
    ): At =>
      Array.match(Array.map(of("Size", target), (a) => a.rule), {
        onEmpty: () => [w, h],
        onNonEmpty: (sizes) => {
          const across: At = [Math.min(lo, widest), widest]
          const { height, least, width } = Array.reduce(sizes, UNSIZED, (was, rule): Sides => {
            const { aspect = 0, minWidth = 0 } = rule
            const sized = rule.width === undefined
              ? { least: Math.max(was.least, minWidth), width: was.width }
              : { least: minWidth, width: { px: rule.width, by: rule } }
            if (rule.height !== undefined) return { ...sized, height: { px: rule.height, by: rule } }
            if (!(aspect > 0)) return { ...sized, height: was.height }
            const from = sized.width ?? { px: w, by: rule }
            const wide = Math.max(Number.clamp(from.px, { minimum: across[0], maximum: across[1] }), sized.least)
            return { least: sized.least, width: from, height: { px: wide / aspect, by: rule } }
          })
          const last = Array.lastNonEmpty(sizes)
          const wide = width ?? { px: free || height === undefined ? w : (w * height.px) / h, by: height?.by ?? last }
          const tall = height ?? { px: free || width === undefined ? h : (h * width.px) / w, by: width?.by ?? last }
          return [Math.max(held(wide.by, wide.px, across), least), held(tall.by, tall.px, [lo, hi])]
        }
      }),
    /** The room between two things: the largest the author's `Gap`s ask, else `own`. */
    gap: (from: string, to: string, own: number): number =>
      Array.match(of("Gap", from, to), {
        onEmpty: () => own,
        onNonEmpty: (gaps) =>
          Array.max(Array.map(gaps, ({ rule }) => held(rule, rule.min, [0, 100 * em])), Order.Number)
      }),
    /** A list as the author's `Order` rules have it: by value, largest first, by label, or those a rule names first. */
    order: <A extends { readonly part: string; readonly label: string; readonly value: number }>(
      list: ReadonlyArray<A>
    ): ReadonlyArray<A> =>
      Array.reduce(of("Order"), list, (now, { keys, rule: { by } }) =>
        by === "value"
          ? Array.sortWith(now, (a) => -a.value, Order.Number)
          : by === "label"
          ? Array.sortWith(now, (a) => a.label, String.localeCompare)
          : Array.sortWith(now, (a) => keys.indexOf(a.part) >>> 0, Order.Number)),
    /**
     * Items placed on tracks as the author's rules have them (`Order`, `Size`, `Gap`, and `Nudge` unless the drawing
     * moves its parts itself): each one's box.
     */
    solve: (tracks: Track.Tracks, items: ReadonlyArray<Track.Item>, nudged = true) => {
      const taken = Array.filter(Array.map(asked, (a) => a.rule), (r) => nudged || !Layout.isNudge(r))
      const { boxes, unhonored, unmet } = Track.solve(tracks, items, taken, { names: targets, em })
      Array.forEach(taken, (r) => used.add(r))
      Array.forEach(unhonored, ({ rule }) => miss("unhonored", rule, "one tracks honour"))
      Array.forEach(unmet, ({ rule }) => miss("unmet", rule, "met: it names no parts it can use"))
      return (id: string): Box => {
        const b = boxes.get(id)
        return b === undefined ? [0, 0, 0, 0] : [b.x, b.y, b.width, b.height]
      }
    }
  }
}

/** The sheet of one draw of a `type`. */
export const sheet = <M extends { readonly title?: string; readonly description?: string }>(
  type: string,
  model: M,
  { look, measure, settings, width: given }: DrawAttempt,
  own: Own
) => {
  const m = look.metrics
  const g = m.space.grid
  const width = Math.min(given ?? Infinity, m.maxWidth[type] ?? Infinity)
  const margin = D.marginOf(m, width, own.compact !== true)
  const room = width - 2 * margin
  const layers = { under: Array.empty<Scene.Mark>(), marks: Array.empty<Scene.Mark>(), over: Array.empty<Scene.Mark>() }
  const { points, problems, ...answers } = answered(type, model, settings, own, m.font.size)
  const tints = D.tinter(look)
  const ink = paints(look)
  const say = (code: Code, at: string, message: string, more: Partial<Problem.Problem> = {}) =>
    void problems.push(Problem.make(code, at, message, more))
  const words = (
    text: string | undefined,
    step: D.Step,
    o: D.FontStyle & {
      readonly width?: number | undefined
      readonly fill?: string
      /** What wider than the width stays whole and reaches past it: a word, or a piece of one, as at its hyphens. */
      readonly keep?: "words" | "pieces"
      /** How many lines there are at most. */
      readonly rows?: number
    } = {}
  ): Words => {
    const font = D.fontOf(m, step, o)
    const said = text ?? ""
    const { rows, width = Infinity } = o
    const maxWidth = o.keep === "pieces" ? Math.max(width, widest(measure, font, said)) : width
    const box = o.keep === "words"
      ? D.wrapWhole(measure, said, font, width)
      : measure({ text: said, font, maxWidth: maxWidth < Infinity ? maxWidth : undefined, maxLines: rows })
    return {
      given: text !== undefined,
      box,
      font,
      fill: o.fill ?? "text",
      width: text === undefined ? 0 : box.width,
      height: text === undefined ? 0 : box.height
    }
  }
  const title = words(model.title || undefined, "title", { width: room })
  const top = (gap: number) => margin + (title.height === 0 ? 0 : title.height + gap)
  const laid = () => [...layers.under, ...layers.marks, ...layers.over]
  /** Whether a mark counts for the box what is drawn takes: a halo or an empty press target may reach into the margin. */
  const counts = (mark: Scene.Mark) => {
    const { fill = Scene.isRect(mark) ? "none" : undefined, stroke = "none" } = mark.paint ?? {}
    return !String.endsWith(mark.id, "#back") && (fill !== "none" || stroke !== "none")
  }
  return {
    ...answers,
    m,
    g,
    room,
    /** What the title and the margins take of the drawing's width and height. */
    frame: [2 * margin, top(3 * g) + margin] as const,
    /** The title's width. */
    titled: title.width,
    /** A collection's elements, each with its part's key. */
    keyed: <A>(key: string, list: ReadonlyArray<A> = []): Array<[part: string, element: A]> => {
      const keying = Array.findFirst(own.collections, (c) => c.key === key)
      const ids = Part.keysOf(list, Option.getOrElse(keying, () => ({ key })))
      return Array.zip(Array.map(ids, (id) => `${key}/${id}`), list)
    },
    words,
    say,
    ink,
    /** The colour of words on a fill: the look's, or a swatch of the ones that read on it in each scheme. */
    onFill: (fill: string): string => {
      const [token, swatch] = ink.onFill(fill)
      if (swatch !== undefined) tints.palette[token] = swatch
      return token
    },
    ...painter(m, layers.marks),
    under: painter(m, layers.under),
    over: painter(m, layers.over),
    /**
     * What a pointer finds of a part besides its marks: an empty box over `box`, 24 px at least each way, with no paint
     * or with a `paint` that says so.
     */
    press: (of: Of, [x, y, w, h]: Box, role: Scene.Role = "node", paint?: Scene.Paint) => {
      const width = Math.max(24, w)
      const height = Math.max(24, h)
      const at = { x: x + (w - width) / 2, y: y + (h - height) / 2, width, height }
      layers.under.push({ _tag: "Rect", ...base(of, "", role, {}), ...at, ...(paint && { paint }) })
    },
    /** Words one under another in a padded box: its size, and what draws it in a box of at least that. */
    card: (lines: ReadonlyArray<readonly [name: string, words: Words, of?: Of]>, [px, py]: At = [3 * g, 2 * g]) => {
      const shown = Array.filter(lines, ([, w]) => w.height > 0)
      const heights = Number.sumAll(Array.map(shown, ([, w]) => w.height))
      return {
        width: Math.max(0, ...Array.map(shown, ([, w]) => w.width)) + 2 * px,
        height: heights + g * Math.max(0, shown.length - 1) + 2 * py,
        draw: (of: Of, box: Box, paint: Scene.Paint, o: Options = {}) => {
          const pen = painter(m, layers.marks)
          pen.rect(of, "box", box, paint, { radius: m.radius.bar, ...o })
          let y = box[1] + py
          for (const [name, w, whose = of] of shown) {
            pen.text(whose, name, w, [box[0] + px, y])
            y += w.height + g
          }
        }
      }
    },
    /** A legend in `width`: a swatch (or a stroke of a `line`) and its words an item, set as words wrap; moved with its part. */
    legend: (
      items: ReadonlyArray<{
        readonly of: { readonly part: string; readonly key?: string; readonly row?: number }
        readonly text: string
        readonly paint: Scene.Paint
        readonly line?: boolean
      }>,
      width: number
    ) => {
      const flow = D.flowWrap(0, 0, width, 5 * g, g)
      const placed = Array.map(items, (item) => {
        const set = words(item.text, "caption", { fill: "text2", width: Math.max(3 * g, width - 5 * g) })
        const [x, y] = flow.place(5 * g + set.width, set.height)
        return { ...item, set, x, y }
      })
      const draw = ([left, top]: At) =>
        Array.forEach(placed, ({ line, of, paint, set, x, y }) => {
          const pen = painter(m, layers.marks)
          const [dx, dy] = answers.nudge(of.part)
          const at = left + x + dx
          const to = top + y + dy
          const mid = to + m.type.caption.line / 2
          const look = { role: "legend", radius: 2 } as const
          if (line === true) {
            const stroke = { ...paint, strokeWidth: m.stroke.emphasis }
            pen.path(of, "swatch", D.poly([at, mid, at + 3 * g, mid]), stroke, look)
          } else pen.rect(of, "swatch", [at, mid - g, 3 * g, 2 * g], paint, look)
          pen.text(of, "text", set, [at + 5 * g, to], look)
        })
      return { height: flow.bottom(), draw }
    },
    /** An author's CSS colour, or the look's in its place, which is said. */
    colour: (css: string | undefined, none: string, code: Code, at: string): string => {
      if (css === undefined || Look.tint(look, css).problems.length === 0) return css ?? none
      say(code, at, `${css} is not a CSS colour; the look's colour is drawn`)
      return none
    },
    /** An author's CSS colour as a tint of the look's, or the look's in its place, which is said. */
    tint: tints.of,
    /** How far the marks drawn so far reach past the room's width. */
    past: () => Scene.bounds(Array.filter(laid(), counts)).width - room,
    /**
     * The scene: the marks `gap` under the title, inside the margin, with what the sheet found. A drawing with a `plot`,
     * or with a width it has at `least`, keeps that in place: what reaches past it takes the margin first.
     */
    done: (
      describe: string,
      o: {
        readonly gap?: number
        readonly least?: number
        readonly plot?: Box
        readonly points?: Readonly<Record<string, Scene.Point>>
      } = {}
    ): Effect.Effect<Scene.Scene> =>
      Effect.sync(() => {
        const { gap = 3 * g, least = 0 } = o
        const head = Array.empty<Scene.Mark>()
        const [dx, dy] = answers.nudge("title")
        painter(m, head).text(undefined, "title", title, [margin + dx, margin + dy], { role: "title" })
        const marks = laid()
        const drawn = Scene.bounds(Array.filter(marks, counts))
        const all = Scene.bounds(marks)
        const across = least > 0 ? [0, least] as const : [drawn.x, drawn.width] as const
        const [px, py, pw, ph] = o.plot ?? [across[0], drawn.y, across[1], drawn.height]
        const x = Math.min(px, all.x + margin)
        const y = Math.min(py, all.y + gap)
        const right = Math.max(px + pw, all.x + all.width - margin)
        const low = Math.max(py + ph, all.y + all.height - margin)
        answers.idle()
        const inner = Math.max(right - x, title.width)
        const whole = (v: number) => Math.ceil(v - 1e-6)
        // Rounding up takes no drawing past the half pixel over its room that the ladder of forms allows (`Fit`).
        const wide = inner + 2 * margin
        const taken = wide > width && wide <= width + 0.5 ? width : whole(wide)
        const base = Scene.empty(taken, whole(top(gap) + low - y + margin))
        const named = { ...base, marks, points: { ...points, ...o.points } }
        const moved = Scene.translate(named, { x: margin - x, y: top(gap) - y })
        const description = model.description ?? describe
        const layout = [...problems, ...tints.problems]
        const said = {
          type,
          engine: own.engines?.[0] ?? type,
          title: model.title ?? "",
          description,
          layout,
          palette: tints.palette
        }
        return { ...moved, ...said, width: base.width, height: base.height, marks: [...head, ...moved.marks] }
      })
  }
}

/** What `sheet` gives a drawing. */
export type Sheet = ReturnType<typeof sheet>

/** The ways a label may lie from what it names: the sides first, below before above, or the corners first, up right. */
// dprint-ignore: eight ways a list
export const SIDES_FIRST: ReadonlyArray<At> = [[0, 1], [0, -1], [1, 0], [-1, 0], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]
// dprint-ignore: eight ways a list
export const CORNERS_FIRST: ReadonlyArray<At> = [[1, -1], [1, 1], [-1, -1], [-1, 1], [1, 0], [-1, 0], [0, -1], [0, 1]]

/** A label's spots round a box, `gap` from it, then a line further. */
export const round = ([x, y, w, h]: Box, l: Words, gap: number, ways = SIDES_FIRST): Array<Box> =>
  Array.flatMap([gap, 2 * gap + l.height], (d) =>
    Array.map(ways, ([ux, uy]) => [
      x + w / 2 + ux * (w / 2 + d) - (l.width * (1 - Math.sign(ux))) / 2,
      y + h / 2 + uy * (h / 2 + d) - (l.height * (1 - Math.sign(uy))) / 2,
      l.width,
      l.height
    ]))

/**
 * Where each label goes, in turn: the first of its spots, each moved to lie within the box (an only one stays where
 * it was put), that is over the fewest words, then the fewest marks and lines, then the least of the marks; and what it is
 * over there, a word counted as
 * 100, a mark or a line as 1.
 */
export const dodge = (
  labels: ReadonlyArray<ReadonlyArray<Box>>,
  [px, py, pw, ph]: Box,
  { lines = [], marks = [] }: { readonly marks?: ReadonlyArray<Box>; readonly lines?: ReadonlyArray<D.Seg> }
): Array<readonly [spot: Box, over: number]> => {
  const words: Array<Box> = []
  return Array.map(labels, (spots) => {
    let best: Box = [0, 0, 0, 0]
    let least = Infinity
    for (const [x, y, w, h] of spots) {
      const s: Box = spots.length === 1
        ? [x, y, w, h]
        : [D.clamp(x, px, px + pw - w), D.clamp(y, py, py + ph - h), w, h]
      let cost = 100 * Array.countBy(words, (b) => D.meets(s, b)) + Array.countBy(lines, (l) => D.crosses(l, s))
      for (const b of marks) if (D.meets(s, b)) cost += 1 + D.overlapArea(s, b) / (1000 * w * h)
      if (cost < least) {
        best = s
        least = cost
      }
      if (cost === 0) break
    }
    words.push(best)
    return [best, Math.floor(least)] as const
  })
}

/** The least box round all of these; round none, an empty one at the origin. */
export const hull = (boxes: ReadonlyArray<Box>): Box => {
  if (boxes.length === 0) return [0, 0, 0, 0]
  const x = Number.ReducerMin.combineAll(Array.map(boxes, ([left]) => left))
  const y = Number.ReducerMin.combineAll(Array.map(boxes, ([, top]) => top))
  const right = Number.ReducerMax.combineAll(Array.map(boxes, ([left, , w]) => left + w))
  const low = Number.ReducerMax.combineAll(Array.map(boxes, ([, top, , h]) => top + h))
  return [x, y, right - x, low - y]
}

/** The pair of forms of a type that runs across, or down: `wide`, then `narrow`; neither has anything to tighten. */
export const wideNarrow = <M>(): ReadonlyArray<Fit.Form<M>> => [
  { name: "wide", settings: () => ({ direction: "LR" }), tight: false },
  { name: "narrow", settings: () => ({ direction: "TB" }), tight: false }
]

/** Runs of neighbouring items in one section, each with its line (`sections/<id>`, numbered after the first run). */
export const runs = (
  of: ReadonlyArray<string | undefined>
): Array<{ section: string; line: string; at: Array<number> }> => {
  const out: Array<{ section: string; line: string; at: Array<number> }> = []
  for (const [i, section] of of.entries()) {
    const last = out.at(-1)
    const again = Array.some(out, (r) => r.section === section)
    if (section === undefined) continue
    if (last?.section === section && last.at.at(-1) === i - 1) last.at.push(i)
    else out.push({ section, line: `sections/${section}${again ? `/${i}` : ""}`, at: [i] })
  }
  return out
}

/** Each section no item is in: `omitted`, since nothing of it is drawn. */
export const unused = (
  sections: ReadonlyArray<{ readonly id: string; readonly name: string }> | undefined,
  items: ReadonlyArray<{ readonly section?: string | undefined }>
): Array<Problem.Problem> =>
  Array.flatMap(sections ?? [], (s) =>
    Array.some(items, (i) => i.section === s.id)
      ? []
      : [Problem.make("omitted", `/sections/${s.id}`, `section ${s.name} holds nothing, so it is not drawn`)])

/** Pieces of the run `a` to `b` left after cutting out `cuts` (each `[from, to]`), the tiny ones dropped. */
export const pieces = (
  a: number,
  b: number,
  cuts: ReadonlyArray<readonly [number, number]>
): Array<readonly [number, number]> => {
  const out: Array<readonly [number, number]> = []
  let at = a
  for (const [u, v] of [...cuts].sort((p, q) => p[0] - q[0])) {
    if (v <= at) continue
    if (u > at) out.push([at, Math.min(u, b)])
    at = Math.max(at, v)
    if (at >= b) break
  }
  if (at < b) out.push([at, b])
  return Array.filter(out, ([u, v]) => v - u > 0.5)
}
