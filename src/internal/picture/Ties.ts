/**
 * Each mark's tie to what a reader lit on a picture, the step being read and what is pinned, by one rule for every
 * type, which both presenters read. `Paint.lit` holds each tie as a selection its rules read, `Rule.PIN`'s fades or a
 * page's own, and writes the pinned part's tint as its tones, which Paint draws and `Mark.blend` mixes, so the board,
 * a figure, an SVG, a PNG and a test show the same. The board and a figure mark each part's tie to the pin, and the
 * parts pinned and under a mouse, with a class as well, for a page's styles, which draw a mouse's hover.
 *
 * A mark ties to the part of the model it draws by its `of`, and a line to the parts it joins by its `joins`. A pin
 * leaves the marks of its part, the lines that join it, the parts they join and, for a part of a kind, its kind's
 * entry in the legend; a legend's entry for a kind, pinned, the parts of that kind a reader can press, what their
 * lines join and the lines that touch them; a step, the parts its type's `steps` names and the lines between them. A
 * flowchart's pinned node or line, a kind and a step leave what the board left by its graph before it read the marks,
 * but for a line drawn as nothing, which no mark says joins anything, and for the legend, which the graph didn't
 * draw (test/Pin.test.ts).
 *
 * @since 0.1.0
 */
import type { Predicate } from "effect"
import type { Mark, Of } from "../../model/Mark.ts"
import type { Instance } from "../../model/Part.ts"
import type { Held } from "../model/Picks.ts"

/**
 * A part's tie to the pin: the pinned part, one tied to it, one with no tie, or none when nothing is pinned.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Focus = "none" | "focused" | "near" | "far"

/**
 * A part's place in the walk: one of the step being read, one of a step behind it, one ahead, or none when no step is read.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Step = "none" | "on" | "seen" | "off"

/** Whether a path into the model is the prefix itself, or a path inside it. */
export const startsWith = (path: Of, prefix: Of): boolean => prefix.length <= path.length && prefix.every((step, index) => path[index] === step)

/** Whether two paths name the same part of the model, or one names a part inside the other. */
const isWithin = (a: Of, b: Of): boolean => a.length > 0 && b.length > 0 && (startsWith(a, b) || startsWith(b, a))

/** Whether a path names one of the parts, or a part inside one, or one of them is a part inside it. */
const isAmong = (path: Of, parts: ReadonlyArray<Of>): boolean => parts.some((part) => isWithin(path, part))

/** The marks that say what they join: the lines. */
const linesOf = (marks: ReadonlyArray<Mark>): ReadonlyArray<Mark & Readonly<{ joins: ReadonlyArray<Of> }>> =>
  marks.filter((mark): mark is Mark & Readonly<{ joins: ReadonlyArray<Of> }> => mark.joins !== undefined)

/**
 * Each mark's tie to the one pinned, read from the picture's marks alone: the pinned mark; one tied to it by `of`;
 * by `joins`, a line that joins the pinned part, and the parts that line or a pinned line joins, with all their
 * marks; one with no tie; or none when nothing is pinned. A pinned node leaves its lines and the nodes a line
 * away, and a pinned line its two ends, in every type whose lines say what they join.
 *
 * A legend's entry for a kind, a mark whose role is `legend` and that names a `kind`, pins the parts of that kind
 * a reader can press: it leaves them with the entry's own marks, the parts their lines join, and the lines that join
 * one of its parts, and not the parts a line away from one. The tie holds both ways: a pinned part of a kind leaves
 * its kind's entry, with the entry's swatch and words, since the entry says what the part is. Another kind's entry
 * fades, though a line of the part's reaches a part of that kind.
 *
 * NOTE: the other way was the entries of every kind the pin leaves lit, its own and those of the parts a line away.
 * Then the legend would say the kinds of the parts near the pin as well, and a pin on a busy node would leave most of
 * it. To take it, read the kinds of the marks `near` reaches, as `entries` reads the pinned mark's.
 *
 */
export const focusOf = (marks: ReadonlyArray<Mark>, pinned: Mark | undefined): ((mark: Mark) => Focus) => {
  if (pinned === undefined) return () => "none"
  const lines = linesOf(marks)
  const kind = pinned.role === "legend" ? pinned.kind : undefined
  if (kind === undefined) {
    const tied = lines.filter((line) => isAmong(pinned.of, [line.of, ...line.joins]))
    const entries = pinned.kind === undefined ? [] : marks.flatMap((mark) => (mark.role === "legend" && mark.kind === pinned.kind ? [mark.of] : []))
    const near = [pinned.of, ...tied.flatMap((line) => [line.of, ...line.joins]), ...entries]
    return (mark) => (mark.id === pinned.id ? "focused" : isAmong(mark.of, near) ? "near" : "far")
  }
  const parts = [pinned.of, ...marks.flatMap((mark) => (mark.kind === kind && mark.press === true ? [mark.of] : []))]
  const near = lines.flatMap((line) => (isAmong(line.of, parts) ? line.joins : line.joins.some((part) => isAmong(part, parts)) ? [line.of] : []))
  return (mark) => (isAmong(mark.of, parts) ? "focused" : isAmong(mark.of, near) ? "near" : "far")
}

/**
 * Each mark's place in the walk at a step, counted from 0, of the steps given, each the parts it is about, by the
 * marks alone: one of the step's parts, or a line between two of them; one of a step before it, or a line between
 * two parts of one step before it; one a reader can press, or of any step, that neither names; or none, where no
 * step is read or none has that number.
 *
 */
export const stepOf = (marks: ReadonlyArray<Mark>, steps: ReadonlyArray<ReadonlyArray<Of>>, step: number | undefined): ((mark: Mark) => Step) => {
  const current = step === undefined ? undefined : steps[step]
  if (current === undefined) return () => "none"
  const lines = linesOf(marks)
  const lit = (parts: ReadonlyArray<Of>): ReadonlyArray<Of> => [...parts, ...lines.flatMap((line) => (line.joins.every((part) => isAmong(part, parts)) ? [line.of] : []))]
  const on = lit(current)
  const seen = steps.slice(0, step).flatMap(lit)
  const fading = [...marks.flatMap((mark) => (mark.press === true ? [mark.of] : [])), ...steps.flat()]
  return (mark) => (isAmong(mark.of, on) ? "on" : isAmong(mark.of, seen) ? "seen" : isAmong(mark.of, fading) ? "off" : "none")
}

/**
 * Whether a mark draws the part pinned and the part under a mouse, which each take a tint of their own: the pin's in
 * the foreground, which `Paint.lit` writes into the marks, and a mouse's, which a page's styles draw.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Tint = Readonly<{ pinned: boolean; hovered: boolean }>

/** A path into the model as one value, for a set. */
const keyOf = (of: Of): string => JSON.stringify(of)

/**
 * The part each mark draws, as one value, which a pin or a mouse takes whole: its `of`; its line's, for what is drawn
 * of a line, such as its words, so a line's path, its heads and its words are one part; or, for a part's words, the
 * part's. A part's words are drawn by words alone at the part's path and a name more, a node's `label` or a mind map
 * branch's `text`, and the part by a mark of its own. Words at a place in a list, as a Wardley map's stages are, at
 * a path a mark that says no words draws too, as a sankey's node is at its link's `source`, or at a name in a part
 * no mark draws, as a quadrant chart's axis's two ends are, are parts of their own, and so is a branch under a
 * branch. Undefined for a mark of no part, which is its own.
 */
const partsOf = (marks: ReadonlyArray<Mark>): ((mark: Mark) => string | undefined) => {
  const lines = new Set(linesOf(marks).flatMap((line) => (line.of.length === 0 ? [] : [keyOf(line.of)])))
  const drawn = new Set(marks.flatMap((mark) => (mark.of.length === 0 ? [] : [keyOf(mark.of)])))
  // The paths a mark that says no words draws: no part's words, though words are drawn there too.
  const unsaid = new Set(marks.flatMap((mark) => (mark.words !== undefined || mark.of.length === 0 ? [] : [keyOf(mark.of)])))
  const known = new Map<string, string | undefined>()
  return (mark) => {
    if (known.has(mark.id)) return known.get(mark.id)
    // The paths that lead to the mark's own, the shortest first: a line's, where one of them is.
    const leading = Array.from({ length: Math.max(0, mark.of.length - 1) }, (_, at) => keyOf(mark.of.slice(0, at + 1)))
    // For words alone at a name, the part whose words they are: the path one name out, where a mark draws it.
    const owner = typeof mark.of.at(-1) === "string" && !unsaid.has(keyOf(mark.of)) ? leading.at(-1) : undefined
    const part = mark.of.length === 0 ? undefined : leading.find((path) => lines.has(path)) ?? (owner !== undefined && drawn.has(owner) ? owner : keyOf(mark.of))
    known.set(mark.id, part)
    return part
  }
}

/**
 * Each mark's tint, for the marks pinned and under a mouse, by their ids: every mark of the same part takes it, as
 * the user's figure rule of Nov 9 asks, a pinned part with a look of its own and a mouse's hover a tint apart. A
 * node's outline drawn in several marks, a cylinder's body and its lid, takes it whole, with its words, so a part
 * far from the pin shows its words with it under a mouse. A node has one card, the mark its outline is drawn in
 * first, so no card's state changes: a page's card is the pinned one's as it was.
 *
 * NOTE: the other way for a part's words was every mark at the part's path and a name more, words or not. Then a
 * mark that says no words, such as a kanban card's priority's bar, which names a kind of its own, would take a mouse
 * and the pin's look with the card, and a sankey's node, drawn at its link's `source`, would be its link's. To take
 * it, drop `unsaid` from `partsOf`'s owner.
 *
 * NOTE: the other rule was every mark whose `of` is the pinned mark's alone. A line's words draw a part inside the
 * line's, `["edges", 0, "label"]`, so a press on them would tint them and not the line. `partsOf` is the one place to
 * change it: return `keyOf(mark.of)` to take it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const tints = (marks: ReadonlyArray<Mark>, lit: Readonly<{ pin?: string | undefined; hover?: string | undefined }>): ((mark: Mark) => Tint) => {
  const part = partsOf(marks)
  const takes = (id: string | undefined): ((mark: Mark) => boolean) => {
    const target = id === undefined ? undefined : marks.find((mark) => mark.id === id)
    if (target === undefined) return () => false
    const whole = part(target)
    return (mark) => mark.id === target.id || (whole !== undefined && part(mark) === whole)
  }
  const pinned = takes(lit.pin)
  const hovered = takes(lit.hover)
  return (mark) => ({ pinned: pinned(mark), hovered: hovered(mark) })
}

/** The tones a part's lines are drawn in, which a pin draws in the foreground. */
const LINE_TONES: ReadonlySet<string> = new Set(["line", "line-faint"])

const foreground = <T>(tone: T): T | "fg" => (typeof tone === "string" && LINE_TONES.has(tone) ? "fg" : tone)

/** Whether a tone is one of the series, which the types draw their kinds in: a part's colour of its own. */
const isSeries = (tone: Mark["stroke"]): boolean => typeof tone === "string" && tone.startsWith("series-")

/**
 * A mark of the part pinned, as the board drew a pinned edge: its lines' tones in the foreground, a line's path, its
 * heads and its words' plate, and a line at least 2 wide. A line's own colour stays, and so does a series tone, which
 * a flowchart, C4, an agent flow and a Gantt chart draw their kinds in. An outline in one goes at least 2 wide, as a
 * line does, so the pin has a look of its own there too.
 *
 * NOTE: the other way was a page's styles for the pin, on the class the presenters write, as a mouse's hover is.
 * Then a still from `draw --pin` or MCP's `pin` would show the fade with no tint, which a page shows. To take it,
 * leave the marks as they are here and style `.ed-pinned` in board.css, or give `Paint.lit` rules that set a pinned
 * part's tones themselves (`when: "pinned"`), which a page's rules can do now.
 *
 * NOTE: the other way for an outline in a colour of its own was every one `foreground` leaves as it was, a series
 * tone or not. Then a sequence's messages and their heads, drawn in the foreground at 1.25 and 0.5, would go 2 wide
 * where they're pinned. To take it, widen every outline whose tone `foreground` keeps, but none.
 */
export const pinnedLook = (mark: Mark): Mark => {
  const stroke = foreground(mark.stroke)
  const fill = foreground(mark.fill)
  const strokeWidth = mark.joins === undefined && !isSeries(stroke) ? mark.strokeWidth : Math.max(mark.strokeWidth ?? 1, 2)
  return stroke === mark.stroke && fill === mark.fill && strokeWidth === mark.strokeWidth ? mark : { ...mark, stroke, fill, strokeWidth }
}

/**
 * What a reader lit on a picture: the mark pinned, by its id, a legend's entry for a kind among them, and the step being read, counted from 0, of the steps given.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Lit = Readonly<{ pin?: string | undefined; step?: number | undefined; steps?: ReadonlyArray<ReadonlyArray<Of>> | undefined }>

/** Each mark's tie to the pin and its place in the walk, for what a reader lit on these marks: none and none for no mark. */
export const lights = (marks: ReadonlyArray<Mark>, lit: Lit): ((mark: Mark | undefined) => readonly [Focus, Step]) => {
  const focus = focusOf(marks, marks.find((mark) => mark.id === lit.pin))
  const step = stepOf(marks, lit.steps ?? [], lit.step)
  return (mark) => (mark === undefined ? ["none", "none"] : [focus(mark), step(mark)])
}

/** A mark's ties to what a reader lit: to the pin, in the walk, and whether it draws the part pinned. */
type Tie = readonly [focus: Focus, step: Step, pinned: boolean]

/**
 * A picture's marks as the instances `Paint.lit`'s rules read, with no model, and what a reader lit as the selections
 * held over them. Each mark is an instance of its own, of the part its role names, keyed by its id, with its kind
 * among its fields, since a pin and a step tie marks, and two marks of one part can tie apart. The selections: `pin`,
 * the part pinned and the parts tied to it; `pinned`, the part pinned, every mark `tints` takes; `step`, the parts of
 * the step being read; `seen`, those of a step behind it; and `ahead`, those a step is ahead of.
 */
export const lighting = (marks: ReadonlyArray<Mark>, lit: Lit): Readonly<{ instances: ReadonlyArray<Instance>; held: Held & Readonly<{ pinned: Predicate.Predicate<Instance> }> }> => {
  const light = lights(marks, lit)
  const tint = tints(marks, { pin: lit.pin })
  const ties = new Map<Instance, Tie>()
  const instances = marks.map((mark) => {
    const instance: Instance = { part: mark.role, key: mark.id, of: mark.of, fields: mark.kind === undefined ? {} : { kind: mark.kind } }
    ties.set(instance, [...light(mark), tint(mark).pinned])
    return instance
  })
  const holds = (test: (tie: Tie) => boolean): Predicate.Predicate<Instance> => (instance) => {
    const tie = ties.get(instance)
    return tie !== undefined && test(tie)
  }
  return {
    instances,
    held: {
      pin: holds(([focus]) => focus === "focused" || focus === "near"),
      pinned: holds(([, , pinned]) => pinned),
      step: holds(([, step]) => step === "on"),
      seen: holds(([, step]) => step === "seen"),
      ahead: holds(([, step]) => step === "off")
    }
  }
}
