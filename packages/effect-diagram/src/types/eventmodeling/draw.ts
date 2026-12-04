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
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import { counted, keysOf, pointer } from "../../internal/keys.ts"
import * as K from "../../internal/order.ts"
import * as Run from "../../internal/run.ts"
import type * as Layout from "../../Layout.ts"
import type * as Problem from "../../Problem.ts"
import type * as Scene from "../../Scene.ts"
import type * as Track from "../../Track.ts"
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
  const p = entity.split(".")
  return p.length === 2 ? { ns: p[0] ?? "", name: p[1] ?? "" } : { name: entity }
}
const spec = (s: Specification) =>
  ([["Given", s.given], ["When", s.when ?? []], ["Then", s.then]] as const).flatMap(([w, l]) =>
    l.length === 0 ? [] : [`${w} ${l.map((x) => x.name).join(", ")}`]
  ).join("\n")

/**
 * The lanes top down, each frame's lane, the arrows as [source, frame] indexes, and each source not before its frame
 * as [frame, the source's index in its sources].
 */
const resolve = (model: EventModeling) => {
  const lanes: Array<{ readonly key: string; readonly group: number; readonly name: string; readonly own: boolean }> =
    []
  const keyOf = model.frames.map((f) => {
    const [{ ns }, group] = [split(f.entity), GROUP[f.kind]]
    const [key, [own = "", prefix = ""] = []] = [`${group}:${ns ?? ""}`, LANES[group]]
    if (!lanes.some((l) => l.key === key)) {
      lanes.push({ key, group, name: ns === undefined ? own : prefix + ns, own: ns === undefined })
    }
    return key
  })
  lanes.sort((a, b) => a.group - b.group || Number(b.own) - Number(a.own))
  const laneOf = keyOf.map((k) => lanes.findIndex((l) => l.key === k))
  const [arrows, later]: [Array<readonly [number, number]>, Array<readonly [number, number]>] = [[], []]
  const join = (j: number, i: number) => arrows.some(([a, b]) => a === j && b === i) || arrows.push([j, i])
  for (const [i, f] of model.frames.entries()) {
    for (const [k, s] of (f.sources ?? []).entries()) {
      const j = model.frames.findIndex((g) => g.id === s)
      if (j >= 0 && j < i) join(j, i)
      else if (j >= i) later.push([i, k])
    }
    let j = i - 1
    while (j >= 0 && laneOf[j] === laneOf[i]) j--
    if ((f.sources ?? []).length === 0 && f.reset !== true && j >= 0) join(j, i)
  }
  return { lanes, laneOf, arrows, later }
}

const fontsOf = (m: Diagram.Context["look"]["metrics"]) =>
  ({ name: K.fontOf(m, "label", 600), small: K.fontOf(m, "caption"), lane: K.fontOf(m, "caption", 600) }) as const

/** A frame's caption, name and data, each measured on one line, and its card's width across: its words', 6 to 12 em. */
const texts = (
  model: EventModeling,
  f: EventModeling["frames"][number],
  measure: ReturnType<typeof K.measurer>,
  fonts: ReturnType<typeof fontsOf>
) => {
  const [{ ns, name }, data, em] = [split(f.entity), model.data ?? [], fonts.name.size]
  const block = data.findIndex((d) => d.id === f.ref)
  const said = data[block]?.value ?? f.data
  const caption = `${f.id} · ${NAMES[f.kind]}${ns === undefined ? "" : ` · ${ns}`}`
  const [c, n, d] = [measure(caption, fonts.small), measure(name, fonts.name), measure(said ?? "", fonts.small)]
  const across = Math.min(12 * em, Math.max(6 * em, c.box.width, n.box.width, d.box.width))
  return { name, block, said, caption, c, n, d, across }
}

/** Rails for runs [a, b] (a < b), each the first free since its last run ended; and how many. */
const rails = (runs: ReadonlyArray<readonly [number, number]>) => {
  const [ends, of] = [new Array<number>(), new Array<number>(runs.length)]
  for (const i of runs.map((_, i) => i).sort((p, q) => (runs[p]?.[0] ?? 0) - (runs[q]?.[0] ?? 0))) {
    const [a = 0, b = 0] = runs[i] ?? []
    const k = ends.findIndex((e) => e < a)
    of[i] = k < 0 ? ends.push(b) - 1 : k
    ends[of[i] ?? 0] = b
  }
  return { of, count: ends.length }
}

export const drawing: Diagram.Drawing<EventModeling> = (model, context) => {
  const [m, room, stacked] = [context.look.metrics, context.width, context.settings.direction === "TB"]
  const margin = room !== undefined && room < 600 ? m.space.margin.narrow : m.space.margin.wide
  const [grid, marks, behind] = [m.space.grid, new Array<Scene.Mark>(), new Array<Scene.Mark>()]
  const problems: Array<Problem.Problem> = []
  const [px, py, gap] = [3 * grid, 2 * grid, { x: 4 * grid, y: 6 * grid }]
  const fonts = fontsOf(m)
  const [em, frames, data, measure] = [fonts.name.size, model.frames, model.data ?? [], K.measurer(context.measure)]
  const [title, top] = K.heading(measure, m, model.title, [margin, room], marks)
  const { lanes, laneOf, arrows, later } = resolve(model)
  const [keys, lineOf] = [keysOf(frames, { key: "frames", id: "id" }), (i: number) => `frames/${keys[i]}`]
  const far = arrows.filter(([a, b]) => b - a > 1)
  const rail = rails(far)
  const left = stacked && rail.count > 0 ? (rail.count + 1) * 2 * grid : 0
  const rest = room === undefined ? Infinity : room - 2 * (margin + px + grid) - left
  // Narrow, a lane steps its cards in three grid steps, the steps a third of the room at most, none if under a grid step.
  const most = Math.min(3 * grid, rest / 3 / Math.max(1, lanes.length - 1))
  const step = most < grid ? 0 : most
  const fits = room === undefined ? 16 * em : rest - (lanes.length - 1) * step
  const W = Math.max(6 * em, Math.min(2 * m.label.wrap * em, fits))
  // Wide: each card as wide as its words, from 6 to 12 em; narrow: all the room's.
  const shown = frames.map((f) => {
    const { name, block, said, caption, c, n, d, across } = texts(model, f, measure, fonts)
    const w = stacked ? W : across
    const again = (t: K.Measured, text: string) => (t.box.width <= w ? t : measure(text, t.font, w))
    const [cap, words, more] = [again(c, caption), again(n, name), said === undefined ? undefined : again(d, said)]
    const height = 2 * py + cap.box.height + grid + words.box.height + (more === undefined ? 0 : grid + more.box.height)
    return { cap, words, more, block, w: w + 2 * px, height }
  })
  const notes = [
    ...(model.notes ?? []).map((n, i) => ({ frame: n.frame, part: `notes/#${i}`, text: n.text, fill: "muted" })),
    ...(model.specifications ?? []).map((s, i) => ({
      frame: s.frame,
      part: `specifications/#${i}`,
      text: spec(s),
      fill: "subtle"
    }))
  ].map((n) => {
    const at = frames.findIndex((f) => f.id === n.frame)
    return { ...n, at, words: measure(n.text, fonts.small, (shown[at]?.w ?? 0) - 2 * px) }
  })
  const under = (i: number) => notes.reduce((a, n) => (n.at === i ? a + n.words.box.height + 2 * py + grid : a), 0)
  const items: Array<Track.Item> = []
  const labels = lanes.map((l) => measure(l.name, fonts.lane, stacked ? W : undefined))
  const [lw, heads] = [
    Math.max(0, ...labels.map((l) => l.box.width)) + 2 * px,
    labels.reduce((a, l) => a + l.box.height, 0)
  ]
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
  for (const [i, s] of shown.entries()) {
    const [x, y] = stacked ? [after("list"), after(lineOf(i))] : [{ on: lineOf(i) }, after(`lanes/${laneOf[i] ?? 0}`)]
    items.push({ id: lineOf(i), x, y, width: s.w, height: s.height + (stacked ? under(i) : 0) })
    if (!stacked && under(i) > 0) {
      items.push({ id: `${lineOf(i)}/notes`, x, y: after("notes"), width: s.w, height: under(i) })
    }
  }
  const ids = (id: string) => {
    const i = frames.findIndex((f) => f.id === id)
    return i >= 0 ? [lineOf(i)] : /^frames\//.test(id) ? [id] : []
  }
  const keyed: K.Keyed = [
    ...frames.map((f, i) => ["frames", keys[i] ?? "", f, lineOf(i)] as const),
    ...(model.notes ?? []).map((n, i) => ["notes", `#${i}`, n, `notes/#${i}`] as const),
    ...(model.specifications ?? []).map((n, i) => ["specifications", `#${i}`, n, `specifications/#${i}`] as const)
  ]
  const names = K.namer("eventmodeling", ids, keyed.slice(0, frames.length))
  const tracks: Track.Tracks = stacked
    ? { x: ["list"], y: ["lanes", ...frames.map((_, i) => lineOf(i))], gap: { x: 0, y: gap.y } }
    : { x: ["lanes", ...frames.map((_, i) => lineOf(i))], y: [...lanes.map((_, k) => `lanes/${k}`), "notes"], gap }
  const solve = K.solve(tracks, items, context.settings.rules ?? [], { type: "eventmodeling", names, em })
  const at = (id: string): K.Box => {
    const b = solve.solved.boxes.get(id) ?? { x: 0, y: 0, width: 0, height: 0 }
    return [margin + b.x, top + b.y, b.width, b.height]
  }
  const card = (i: number): K.Box => {
    const [x, y, w] = at(lineOf(i))
    return [x + (stacked ? left + (laneOf[i] ?? 0) * step : 0), y, w, shown[i]?.height ?? 0]
  }
  const [width, height] = [solve.solved.width + (stacked ? left + (lanes.length - 1) * step : 0), solve.solved.height]
  let ly = at("lanes")[1]
  for (const [k, l] of labels.entries()) {
    if (stacked) {
      marks.push(K.text(`lanes/${k}/name`, undefined, "label", l, [margin + left + k * step + px, ly], "text2"))
      ly += l.box.height
      continue
    }
    const [x, y] = at(`lanes/${k}`)
    const h = Math.max(l.box.height + 2 * py, ...shown.map((s, i) => (laneOf[i] === k ? s.height : 0)))
    const lane: K.Box = [x - grid, y - grid, width + 2 * grid, h + 2 * grid]
    behind.push(K.rect(`lanes/${k}`, "lane", undefined, lane, { fill: "subtle" }, m.radius.group))
    marks.push(K.text(`lanes/${k}/name`, undefined, "label", l, [x + px, y + py], "text2"))
  }
  const paint = { fill: "surface", stroke: "border", strokeWidth: m.stroke.border }
  for (const [i, f] of frames.entries()) {
    const [s, part, [x, y, w, h]] = [shown[i], lineOf(i), card(i)]
    if (s === undefined) continue
    marks.push(K.rect(`${part}/box`, "node", part, [x, y, w, h], paint, m.radius.bar))
    marks.push(K.rect(`${part}/kind`, "node", part, [x, y, grid, h], { fill: `categorical.${TINT[f.kind]}` }))
    marks.push(K.text(`${part}/caption`, part, "label", s.cap, [x + px, y + py], "text2"))
    const ny = y + py + s.cap.box.height + grid
    marks.push(K.text(part, part, "label", s.words, [x + px, ny]))
    if (s.more !== undefined) {
      const of = s.block >= 0 ? `data/${data[s.block]?.id}` : part
      marks.push(K.text(`${part}/data`, of, "label", s.more, [x + px, ny + s.words.box.height + grid], "text2"))
    }
    let cy = stacked ? y + h + grid : at(`${part}/notes`)[1]
    for (const n of notes.filter((n) => n.at === i)) {
      const nh = n.words.box.height + 2 * py
      marks.push(K.rect(`${n.part}/box`, "note", n.part, [x, cy, w, nh], { ...paint, fill: n.fill }, m.radius.bar))
      marks.push(K.text(n.part, n.part, "label", n.words, [x + px, cy + py]))
      cy += nh + grid
    }
  }
  // Wide: along the lane it leaves, then into the card, unless a card stands in that lane between them.
  const cx = (b: K.Box) => b[0] + b[2] / 2
  const cy = (b: K.Box) => b[1] + b[3] / 2
  for (const [a, b] of arrows) {
    const [A, B, part, edge] = [card(a), card(b), lineOf(b), (u: number, v: number) => (u < v ? 1 : -1)]
    const [dx, dy] = [edge(cx(A), cx(B)), edge(cy(A), cy(B))]
    const inLane = (lane: number | undefined) =>
      frames.some((_, k) => laneOf[k] === lane && (cx(card(k)) - cx(A)) * (cx(card(k)) - cx(B)) < 0)
    const k = rail.of[far.findIndex(([p, q]) => p === a && q === b)] ?? -1
    const rx = margin + left - (k + 1) * 2 * grid
    // Each card's side and edge toward the other; a straight run between neighbours down, or in one lane across.
    const [ax, bx, ay, by] = [
      dx > 0 ? A[0] + A[2] : A[0],
      dx > 0 ? B[0] : B[0] + B[2],
      dy > 0 ? A[1] + A[3] : A[1],
      dy > 0 ? B[1] : B[1] + B[3]
    ]
    const [sx, sy] = [Math.max(A[0], B[0]) + px, A[1] + Math.min(A[3], B[3]) / 2]
    const pts = stacked
      ? (k < 0 ? [sx, ay, sx, by] : [A[0], cy(A), rx, cy(A), rx, cy(B), B[0], cy(B)])
      : laneOf[a] === laneOf[b]
      ? [ax, sy, bx, sy]
      : inLane(laneOf[a])
      ? [cx(A), ay, cx(A), cy(B), bx, cy(B)]
      : [ax, cy(A), cx(B), cy(A), cx(B), by]
    const [run, head] = K.arrow(m, pts, 2 * grid)
    const id = `${part}/from/${keys[a]}`
    behind.push(K.path(id, "edge", part, run, { stroke: "edge", strokeWidth: m.stroke.edge }))
    behind.push(K.path(`${id}/head`, "edge", part, K.poly(head), { fill: "edge" }, true))
  }
  for (const [i, k] of later) {
    const at = pointer(["frames", keys[i] ?? "", "sources", k])
    problems.push(K.problem("omitted", "warning", at, `frame ${frames[i]?.id} is fed by one not before it: no arrow`))
  }
  for (const [k, d] of data.entries()) {
    if (!shown.some((s) => s.block === k)) {
      problems.push(K.problem("omitted", "info", pointer(["data", d.id]), `data ${d.id} is shown by no frame`))
    }
  }
  for (const n of notes) {
    if (n.at < 0) problems.push(K.problem("omitted", "warning", `/${n.part}`, `${n.part} is on ${n.frame}, no frame`))
  }
  const full = Math.max(width + 2 * grid, title?.box.width ?? 0) + 2 * margin
  const look = K.styled(context.look, "eventmodeling", keyed, model.look?.rules)
  return Run.done(
    K.scene("eventmodeling", [full, top + height + 2 * grid + margin], [...behind, ...marks].flatMap(look.paint), {
      title: model.title,
      description: model.description ?? describe(model),
      given: room,
      engine: "tracks",
      problems: [...solve.problems, ...problems, ...look.problems]
    })
  )
}

/** Alt text: the title, the counts, the lanes. */
export const describe = (model: EventModeling): string => {
  const head = model.title === undefined ? "An event model" : `${model.title}: an event model`
  const lanes = resolve(model).lanes.map((l) => l.name)
  return `${head} of ${counted(model.frames.length, "frame", "frames")} in ${counted(lanes.length, "lane", "lanes")}${
    lanes.length > 0 ? ` (${lanes.slice(0, 8).join(", ")})` : ""
  }.`
}

/**
 * What the wide form needs, before a card is wrapped or a note measured: the lanes' names and the cards across as the
 * drawing solves them, the title, and the smallest text it draws. Unknown (0) under layout rules or a direction down
 * the page.
 */
const wide = (model: EventModeling, context: Diagram.Context): Fit.Need => {
  const [m, room, { rules = [], direction }] = [context.look.metrics, context.width, context.settings]
  if (rules.length > 0 || direction === "TB") return { width: 0, smallestText: 0 }
  const [margin, grid, measure, fonts] = [
    room !== undefined && room < 600 ? m.space.margin.narrow : m.space.margin.wide,
    m.space.grid,
    K.measurer(context.measure),
    fontsOf(m)
  ]
  const [title] = K.heading(measure, m, model.title, [margin, room], [])
  const [{ lanes, laneOf }, keys] = [resolve(model), keysOf(model.frames, { key: "frames", id: "id" })]
  const lw = Math.max(0, ...lanes.map((l) => measure(l.name, fonts.lane).box.width)) + 6 * grid
  const items = [
    ...lanes.map((_, k): Track.Item => ({
      id: `lanes/${k}`,
      x: { on: "lanes" },
      y: { on: `lanes/${k}` },
      width: lw,
      height: 0
    })),
    ...model.frames.map((f, i): Track.Item => ({
      id: `frames/${keys[i]}`,
      x: { on: `frames/${keys[i]}` },
      y: { on: `lanes/${laneOf[i] ?? 0}` },
      width: texts(model, f, measure, fonts).across + 6 * grid,
      height: 0
    }))
  ]
  const x = ["lanes", ...model.frames.map((_, i) => `frames/${keys[i]}`)]
  const tracks = { x, y: [...lanes.map((_, k) => `lanes/${k}`), "notes"], gap: { x: 4 * grid, y: 6 * grid } }
  const { solved } = K.solve(tracks, items, [], { type: "eventmodeling" })
  const sizes = [
    ...(title?.box.lines.some((l) => l !== "") === true ? [title.font.size] : []),
    ...(model.frames.length > 0 ? [fonts.small.size] : []),
    ...(model.frames.some((f) => /[^\n]/.test(split(f.entity).name)) ? [fonts.name.size] : [])
  ]
  // As the scene rounds it.
  const width = Math.ceil(Math.max(solved.width + 2 * grid, title?.box.width ?? 0) + 2 * margin)
  return { width, smallestText: sizes.length === 0 ? 0 : Math.min(...sizes) }
}

/** Across, then down; neither has anything to tighten. */
export const forms: ReadonlyArray<Fit.Form<EventModeling>> = [
  { name: "wide", settings: () => ({ direction: "LR" }), tight: false, needs: wide },
  { name: "narrow", settings: () => ({ direction: "TB" }), tight: false }
]

/** None: frames lay out on tracks. */
export const engines: ReadonlyArray<Layout.Engine> = []

/** The Schema-free members: `Diagram.draw(drawable)` draws with them. */
export const drawable: Diagram.Drawable<EventModeling> = { name: "eventmodeling", drawing, forms, engines }
