/**
 * Event modeling, the plain drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * Frames are tracks in time order, a line per frame, solved by `Track.solve` with the author's rules as written
 * (targets named by frame numbers or selectors): `Order` sorts frames, `Gap` and `Size` widen them and `Nudge` moves
 * them; the rest come back `unhonored`. Each frame is a card in its lane, by its kind and namespace: UI and
 * automation, command and read model, then events, each group's own lane before one per namespace. A card shows its
 * number, kind and namespace over its name, the data it shows under it (its block's, else its own) and a stripe in
 * its kind's colour; its notes and specifications are cards under it. An arrow runs into each frame from the frames
 * it names, or from the last frame before it in another lane unless it resets; a source not before it draws none,
 * reported `omitted`, as is a data block no frame shows and a note on no frame.
 * The look's rules paint each part's shape, lines and words (the kit's `styled`); what one sets that no mark takes,
 * a text field, shape, line end or icon, comes back `unhonored`.
 *
 * Forms, widest first; each fills only what the author left unset:
 * - `wide` (`direction: LR`): time across and lanes down, named at the left, the notes in a row under them; an arrow
 *   runs along the lane it leaves and turns into the card it feeds, or the other way where a card stands in that lane.
 * - `narrow` (`direction: TB`): time down, a card per row stepped in by its lane (the steps a third of the room at
 *   most, none when that leaves them under a grid step), the lanes named over the cards; neighbours are joined
 *   straight, and other arrows run on rails at the left.
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as D from "@effect-diagram/core/kit/Draw"
import * as K from "@effect-diagram/core/kit/Order"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Track from "@effect-diagram/layout/Track"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import type { EventModeling, Kind, Specification } from "./model.ts"

const GROUP: Record<Kind, number> = { ui: 0, processor: 0, command: 1, readmodel: 1, event: 2 }
const LANES = [["UI/Automation", "UI/A: "], ["Command/Read Model", "C/RM: "], ["Events", "Stream: "]]
const NAMES: Record<Kind, string> = {
  ui: "UI",
  processor: "automation",
  command: "command",
  readmodel: "read model",
  event: "event"
}
const TINT: Record<Kind, number> = { ui: 7, processor: 6, command: 4, readmodel: 2, event: 0 }
const split = (entity: string) => {
  const p = String.split(entity, ".")
  return p.length === 2 ? { ns: p[0] ?? "", name: p[1] ?? "" } : { name: entity }
}
const spec = (s: Specification) =>
  Array.join(
    Array.flatMap([["Given", s.given], ["When", s.when ?? []], ["Then", s.then]] as const, ([w, l]) =>
      l.length === 0 ? [] : [`${w} ${Array.join(Array.map(l, (x) => x.name), ", ")}`]),
    "\n"
  )

/**
 * The lanes top down, each frame's lane, the arrows as [source, frame] indexes, and each source not before its frame
 * as [frame, the source's index in its sources].
 */
const resolve = (model: EventModeling) => {
  const lanes: Array<{ readonly key: string; readonly group: number; readonly name: string; readonly own: boolean }> =
    []
  const keyOf = Array.map(model.frames, (f) => {
    const { ns } = split(f.entity)
    const group = GROUP[f.kind]
    const key = `${group}:${ns ?? ""}`
    const [own = "", prefix = ""] = LANES[group] ?? []
    if (!Array.some(lanes, (l) => l.key === key)) {
      lanes.push({ key, group, name: ns === undefined ? own : prefix + ns, own: ns === undefined })
    }
    return key
  })
  lanes.sort((a, b) => a.group - b.group || globalThis.Number(b.own) - globalThis.Number(a.own))
  const laneOf = Array.map(keyOf, (k) => Option.getOrElse(Array.findFirstIndex(lanes, (l) => l.key === k), () => -1))
  const arrows: Array<readonly [number, number]> = []
  const later: Array<readonly [number, number]> = []
  const join = (j: number, i: number) => Array.some(arrows, ([a, b]) => a === j && b === i) || arrows.push([j, i])
  for (const [i, f] of model.frames.entries()) {
    for (const [k, s] of (f.sources ?? []).entries()) {
      const j = Array.findFirstIndex(model.frames, (g) => g.id === s)
      if (Option.isNone(j)) continue
      if (j.value < i) join(j.value, i)
      else later.push([i, k])
    }
    let j = i - 1
    while (j >= 0 && laneOf[j] === laneOf[i]) j--
    if ((f.sources ?? []).length === 0 && f.reset !== true && j >= 0) join(j, i)
  }
  return { lanes, laneOf, arrows, later }
}

/** What is not drawn: an arrow from a frame not before its own, data no frame shows, a note on no frame. */
const omitted = (
  model: EventModeling,
  keys: ReadonlyArray<string>,
  later: ReadonlyArray<readonly [number, number]>,
  [shown, notes]: readonly [
    ReadonlyArray<{ readonly block: number }>,
    ReadonlyArray<{ readonly at: number; readonly part: string; readonly frame: string }>
  ]
): Array<Problem.Problem> => {
  const problems: Array<Problem.Problem> = []
  for (const [i, k] of later) {
    const at = Part.pointer(["frames", keys[i] ?? "", "sources", k])
    problems.push(Problem.make("omitted", at, `frame ${model.frames[i]?.id} is fed by one not before it: no arrow`))
  }
  for (const [k, d] of (model.data ?? []).entries()) {
    if (!Array.some(shown, (s) => s.block === k)) {
      problems.push(Problem.make("omitted", Part.pointer(["data", d.id]), `data ${d.id} is shown by no frame`))
    }
  }
  for (const n of notes) {
    if (n.at < 0) problems.push(Problem.make("omitted", `/${n.part}`, `${n.part} is on ${n.frame}, no frame`))
  }
  return problems
}

const fontsOf = (m: Diagram.DrawEnv["look"]["metrics"]) =>
  ({
    name: D.fontOf(m, "label", { weight: 600 }),
    small: D.fontOf(m, "caption"),
    lane: D.fontOf(m, "caption", { weight: 600 })
  }) as const

/** A frame's caption, name and data, each measured on one line, and its card's width across: its words', 6 to 12 em. */
const texts = (
  model: EventModeling,
  f: EventModeling["frames"][number],
  measure: ReturnType<typeof K.measurer>,
  fonts: ReturnType<typeof fontsOf>
) => {
  const { ns, name } = split(f.entity)
  const data = model.data ?? []
  const em = fonts.name.size
  const block = Option.getOrElse(Array.findFirstIndex(data, (d) => d.id === f.ref), () => -1)
  const said = data[block]?.value ?? f.data
  const caption = `${f.id} · ${NAMES[f.kind]}${ns === undefined ? "" : ` · ${ns}`}`
  const c = measure(caption, fonts.small)
  const n = measure(name, fonts.name)
  const d = measure(said ?? "", fonts.small)
  const across = Math.min(12 * em, Math.max(6 * em, c.box.width, n.box.width, d.box.width))
  return { name, block, said, caption, c, n, d, across }
}

export const drawing: Diagram.Drawing<EventModeling> = (model, context) => {
  const m = context.look.metrics
  const room = context.width
  const stacked = context.settings.direction === "TB"
  const margin = D.marginOf(m, room, true)
  const grid = m.space.grid
  const board = D.board()
  const px = 3 * grid
  const py = 2 * grid
  const gap = { x: 4 * grid, y: 6 * grid }
  const fonts = fontsOf(m)
  const em = fonts.name.size
  const frames = model.frames
  const data = model.data ?? []
  const measure = K.measurer(context.measure)
  const [title, top] = K.heading(measure, m, model.title, [margin, room], board.marks)
  const { lanes, laneOf, arrows, later } = resolve(model)
  const keys = Part.keysOf(frames, { key: "frames", id: "id" })
  const lineOf = (i: number) => `frames/${keys[i]}`
  const far = Array.filter(arrows, ([a, b]) => b - a > 1)
  const rail = D.packLanes1D(far, 1)
  const left = stacked && rail.count > 0 ? (rail.count + 1) * 2 * grid : 0
  const rest = room === undefined ? Infinity : room - 2 * (margin + px + grid) - left
  // Narrow, a lane steps its cards in three grid steps, the steps a third of the room at most, none if under a grid step.
  const most = Math.min(3 * grid, rest / 3 / Math.max(1, lanes.length - 1))
  const step = most < grid ? 0 : most
  const fits = room === undefined ? 16 * em : rest - (lanes.length - 1) * step
  const W = Number.clamp(fits, { minimum: 6 * em, maximum: Math.max(6 * em, 2 * m.label.wrap * em) })
  // Wide: each card as wide as its words, from 6 to 12 em; narrow: all the room's.
  const shown = Array.map(frames, (f) => {
    const { name, block, said, caption, c, n, d, across } = texts(model, f, measure, fonts)
    const w = stacked ? W : across
    const again = (t: K.Measured, text: string) => (t.box.width <= w ? t : measure(text, t.font, w))
    const cap = again(c, caption)
    const words = again(n, name)
    const more = said === undefined ? undefined : again(d, said)
    const height = 2 * py + cap.box.height + grid + words.box.height + (more === undefined ? 0 : grid + more.box.height)
    return { cap, words, more, block, w: w + 2 * px, height }
  })
  const notes = Array.map([
    ...Array.map(model.notes ?? [], (n, i) => ({ frame: n.frame, part: `notes/#${i}`, text: n.text, fill: "muted" })),
    ...Array.map(model.specifications ?? [], (s, i) => ({
      frame: s.frame,
      part: `specifications/#${i}`,
      text: spec(s),
      fill: "subtle"
    }))
  ], (n) => {
    const at = Option.getOrElse(Array.findFirstIndex(frames, (f) => f.id === n.frame), () => -1)
    return { ...n, at, words: measure(n.text, fonts.small, (shown[at]?.w ?? 0) - 2 * px) }
  })
  const under = (i: number) =>
    Array.reduce(notes, 0, (a, n) => (n.at === i ? a + n.words.box.height + 2 * py + grid : a))
  const items: Array<Track.Item> = []
  const labels = Array.map(lanes, (l) => measure(l.name, fonts.lane, stacked ? W : undefined))
  const lw = Math.max(0, Number.ReducerMax.combineAll(Array.map(labels, (l) => l.box.width))) + 2 * px
  const heads = Number.sumAll(Array.map(labels, (l) => l.box.height))
  const after = (on: string) => ({ on, side: "after" as const })
  // Wide: each lane named at its left; narrow: the names over the cards, as wide, stepped in as the cards are.
  if (stacked && heads > 0) items.push({ id: "lanes", x: after("list"), y: after("lanes"), width: lw, height: heads })
  for (const [k, l] of stacked ? [] : labels.entries()) {
    items.push({
      id: `lanes/${k}`,
      x: { on: "lanes" },
      y: after(`lanes/${k}`),
      width: lw,
      height: l.box.height + 2 * py
    })
  }
  // Each frame's card at its place along, in its lane; narrow, its notes under it, else on the notes' track.
  Array.forEach(shown, (s, i) => {
    const [x, y] = stacked ? [after("list"), after(lineOf(i))] : [{ on: lineOf(i) }, after(`lanes/${laneOf[i] ?? 0}`)]
    items.push({ id: lineOf(i), x, y, width: s.w, height: s.height + (stacked ? under(i) : 0) })
    if (!stacked && under(i) > 0) {
      items.push({ id: `${lineOf(i)}/notes`, x, y: after("notes"), width: s.w, height: under(i) })
    }
  })
  const names = K.namer("eventmodeling", Array.map(frames, (f, i) => ["frames", keys[i] ?? "", f, lineOf(i)] as const))
  const tracks: Track.Tracks = stacked
    ? { x: ["list"], y: ["lanes", ...Array.map(frames, (_, i) => lineOf(i))], gap: { x: 0, y: gap.y } }
    : {
      x: ["lanes", ...Array.map(frames, (_, i) => lineOf(i))],
      y: [...Array.map(lanes, (_, k) => `lanes/${k}`), "notes"],
      gap
    }
  const solve = K.solve(tracks, items, context.settings.rules ?? [], { type: "eventmodeling", names, em })
  const at = K.boxOf(solve.solved, margin, top)
  const card = (i: number): D.Box => {
    const [x, y, w] = at(lineOf(i))
    return [x + (stacked ? left + (laneOf[i] ?? 0) * step : 0), y, w, shown[i]?.height ?? 0]
  }
  const width = solve.solved.width + (stacked ? left + (lanes.length - 1) * step : 0)
  const height = solve.solved.height
  let ly = at("lanes")[1]
  // Each lane's name: narrow, over the cards, stepped in as they are; wide, at its left, on the lane's band.
  Array.forEach(labels, (l, k) => {
    if (stacked) {
      board.marks.push(K.text(`lanes/${k}/name`, undefined, "label", l, [margin + left + k * step + px, ly], "text2"))
      ly += l.box.height
      return
    }
    const [x, y] = at(`lanes/${k}`)
    const h = Math.max(
      l.box.height + 2 * py,
      Number.ReducerMax.combineAll(Array.map(shown, (s, i) => (laneOf[i] === k ? s.height : 0)))
    )
    const lane: D.Box = [x - grid, y - grid, width + 2 * grid, h + 2 * grid]
    board.under.push(D.rect(`lanes/${k}`, "lane", undefined, lane, { fill: "subtle" }, m.radius.group))
    board.marks.push(K.text(`lanes/${k}/name`, undefined, "label", l, [x + px, y + py], "text2"))
  })
  const paint = { fill: "surface", stroke: "border", strokeWidth: m.stroke.border }
  // Each card: its box and its kind's stripe, its caption, name and data, then its notes under it.
  Array.forEach(frames, (f, i) => {
    const s = shown[i]
    const part = lineOf(i)
    const [x, y, w, h] = card(i)
    if (s === undefined) return
    board.marks.push(D.rect(`${part}/box`, "node", part, [x, y, w, h], paint, m.radius.bar))
    board.marks.push(
      D.rect(`${part}/kind`, "decoration", part, [x, y, grid, h], { fill: `categorical.${TINT[f.kind]}` })
    )
    board.marks.push(K.text(`${part}/caption`, part, "label", s.cap, [x + px, y + py], "text2"))
    const ny = y + py + s.cap.box.height + grid
    board.marks.push(K.text(part, part, "label", s.words, [x + px, ny]))
    if (s.more !== undefined) {
      const of = s.block >= 0 ? `data/${data[s.block]?.id}` : part
      board.marks.push(K.text(`${part}/data`, of, "label", s.more, [x + px, ny + s.words.box.height + grid], "text2"))
    }
    let cy = stacked ? y + h + grid : at(`${part}/notes`)[1]
    for (const n of Array.filter(notes, (n) => n.at === i)) {
      const nh = n.words.box.height + 2 * py
      board.marks.push(
        D.rect(`${n.part}/box`, "note", n.part, [x, cy, w, nh], { ...paint, fill: n.fill }, m.radius.bar)
      )
      board.marks.push(K.text(n.part, n.part, "label", n.words, [x + px, cy + py]))
      cy += nh + grid
    }
  })
  // Wide: along the lane it leaves, then into the card, unless a card stands in that lane between them.
  const cx = (b: D.Box) => b[0] + b[2] / 2
  const cy = (b: D.Box) => b[1] + b[3] / 2
  const arrow = (a: number, b: number) => {
    const A = card(a)
    const B = card(b)
    const part = lineOf(b)
    const edge = (u: number, v: number) => (u < v ? 1 : -1)
    const dx = edge(cx(A), cx(B))
    const dy = edge(cy(A), cy(B))
    const inLane = (lane: number | undefined) =>
      Array.some(frames, (_, k) => laneOf[k] === lane && (cx(card(k)) - cx(A)) * (cx(card(k)) - cx(B)) < 0)
    const k = Option.match(Array.findFirstIndex(far, ([p, q]) => p === a && q === b), {
      onNone: () => -1,
      onSome: (i) => rail.of[i] ?? -1
    })
    const rx = margin + left - (k + 1) * 2 * grid
    // Each card's side and edge toward the other; a straight run between neighbours down, or in one lane across.
    const ax = dx > 0 ? A[0] + A[2] : A[0]
    const bx = dx > 0 ? B[0] : B[0] + B[2]
    const ay = dy > 0 ? A[1] + A[3] : A[1]
    const by = dy > 0 ? B[1] : B[1] + B[3]
    const sx = Math.max(A[0], B[0]) + px
    const sy = A[1] + Math.min(A[3], B[3]) / 2
    const pts = stacked
      ? (k < 0 ? [sx, ay, sx, by] : [A[0], cy(A), rx, cy(A), rx, cy(B), B[0], cy(B)])
      : laneOf[a] === laneOf[b]
      ? [ax, sy, bx, sy]
      : inLane(laneOf[a])
      ? [cx(A), ay, cx(A), cy(B), bx, cy(B)]
      : [ax, cy(A), cx(B), cy(A), cx(B), by]
    const [run, head] = K.arrow(m, pts, 2 * grid)
    const id = `${part}/from/${keys[a]}`
    board.under.push(D.path(id, "edge", part, run, { stroke: "edge", strokeWidth: m.stroke.edge }))
    board.under.push(D.path(`${id}/head`, "edge", part, D.poly(head), { fill: "edge" }, true))
  }
  for (const [a, b] of arrows) arrow(a, b)
  const size = [
    Math.max(width + 2 * grid, title?.box.width ?? 0) + 2 * margin,
    top + height + 2 * grid + margin
  ] as const
  const all = [...solve.problems, ...omitted(model, keys, later, [shown, notes])]
  const desc = model.description ?? describe(model)
  return Kernel.done(
    K.finish(
      "eventmodeling",
      context,
      size,
      D.layered(board),
      model,
      desc,
      all,
      K.boxesOf(solve.solved, margin, top)
    )
  )
}

/** Alt text: the title, the counts, the lanes. */
export const describe = (model: EventModeling): string => {
  const lanes = Array.map(resolve(model).lanes, (l) => l.name)
  return D.says({
    title: model.title,
    kind: "event model",
    counts: [[model.frames.length, "frame", "frames"]],
    within: [lanes.length, "lane", "lanes"],
    items: lanes
  })
}

/**
 * What the wide form needs, before a card is wrapped or a note measured: the lanes' names and the cards across as the
 * drawing solves them, the title, and the smallest text it draws. Unknown (0) under layout rules or a direction down
 * the page.
 */
const wide = (model: EventModeling, context: Diagram.DrawEnv): Fit.Need => {
  const m = context.look.metrics
  const room = context.width
  const { rules = [], direction } = context.settings
  if (rules.length > 0 || direction === "TB") return { width: 0, smallestText: 0 }
  const margin = D.marginOf(m, room, true)
  const grid = m.space.grid
  const measure = K.measurer(context.measure)
  const fonts = fontsOf(m)
  const [title] = K.heading(measure, m, model.title, [margin, room], [])
  const { lanes, laneOf } = resolve(model)
  const keys = Part.keysOf(model.frames, { key: "frames", id: "id" })
  const lw = Math.max(0, Number.ReducerMax.combineAll(Array.map(lanes, (l) => measure(l.name, fonts.lane).box.width))) +
    6 * grid
  const items = [
    ...Array.map(lanes, (_, k): Track.Item => ({
      id: `lanes/${k}`,
      x: { on: "lanes" },
      y: { on: `lanes/${k}` },
      width: lw,
      height: 0
    })),
    ...Array.map(model.frames, (f, i): Track.Item => ({
      id: `frames/${keys[i]}`,
      x: { on: `frames/${keys[i]}` },
      y: { on: `lanes/${laneOf[i] ?? 0}` },
      width: texts(model, f, measure, fonts).across + 6 * grid,
      height: 0
    }))
  ]
  const x = ["lanes", ...Array.map(model.frames, (_, i) => `frames/${keys[i]}`)]
  const tracks = { x, y: [...Array.map(lanes, (_, k) => `lanes/${k}`), "notes"], gap: { x: 4 * grid, y: 6 * grid } }
  const { solved } = K.solve(tracks, items, [], { type: "eventmodeling" })
  const sizes = [
    ...(title !== undefined && Array.some(title.box.lines, (l) => l !== "") ? [title.font.size] : []),
    ...(model.frames.length > 0 ? [fonts.small.size] : []),
    ...(Array.some(model.frames, (f) => /[^\n]/.test(split(f.entity).name)) ? [fonts.name.size] : [])
  ]
  // As the scene rounds it.
  const width = Math.ceil(Math.max(solved.width + 2 * grid, title?.box.width ?? 0) + 2 * margin)
  return { width, smallestText: sizes.length === 0 ? 0 : Number.ReducerMin.combineAll(sizes) }
}

/** Across, then down; neither has anything to tighten. */
export const forms: ReadonlyArray<Fit.Form<EventModeling>> = /*#__PURE__*/ K.wideNarrow(wide)

/** None: frames lay out on tracks. */
export const engines: ReadonlyArray<Layout.Engine> = []

/** The Schema-free members: `Diagram.draw(drawable)` draws with them. */
export const drawable: Diagram.Drawable<EventModeling> = { name: "eventmodeling", describe, drawing, forms, engines }
