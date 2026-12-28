/**
 * GitGraph. Branches are lanes and commits (their distance from the root with `parallelCommits`) are times, both
 * tracks, so lanes and times sit as far apart as their words need. A commit is a dot in its lane's colour: a merge is
 * a ring, a reversal a ring crossed, a highlight a square. Forms:
 * - `wide` (`direction: LR`): lanes across and time to the right, branch names at the left, a commit's label under its
 *   dot and its tags over it, as Mermaid draws it.
 * - `narrow` (`direction: TB`, or `BT` newest first): lanes down and a row a commit, its branch names (at each
 *   branch's tip), tags and label in a column at the right, as `git log --graph` prints it.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as D from "@effect-diagram/core/kit/Draw"
import * as S from "@effect-diagram/core/kit/Sheet"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import type * as Model from "./model.ts"
import { lint, plan } from "./plan.ts"
import * as T from "./tracks.ts"

const collections = [{ key: "branches", id: "id" }, { key: "commits", id: "id" }]

const labelOf = ({ id, label = id, message }: Model.Commit) =>
  Array.join(Array.filter([label ?? "", message ?? ""], String.isNonEmpty), " ")
const tagsOf = ({ parent, pick, tags }: Model.Commit) =>
  tags ?? (pick === undefined ? [] : [`cherry-pick:${pick}${parent === undefined ? "" : `|parent:${parent}`}`])

const describe = ({ branches, commits, title }: Model.GitGraph): string => {
  const merges = Array.countBy(commits, (c) => c.merge !== undefined)
  return D.says({
    title,
    kind: "git graph",
    counts: [[commits.length, "commit", "commits"]],
    within: [branches.length, "branch", "branches"],
    detail: merges === 0 ? "" : `, ${D.counted(merges, "merge", "merges")} among them`,
    items: Array.map(branches, (b) => b.name ?? b.id)
  })
}

/** Each commit's time: its place, or with `parallel` the one after its latest parent's. */
const timesOf = (parents: ReadonlyArray<ReadonlyArray<number>>, parallel: boolean) => {
  const time: Array<number> = []
  Array.forEach(parents, (from, i) => {
    time.push(parallel ? 1 + Math.max(-1, ...Array.map(from, (q) => time[q] ?? -1)) : i)
  })
  return time
}

/** The graph as it is drawn: its times, its lanes (those with their names, unless hidden), and each commit on both. */
const graphOf = (model: Model.GitGraph, parallel: boolean) => {
  const { keys, lanes, parents, tips } = plan(model)
  const time = timesOf(parents, parallel)
  const nameOf = (id: string) => Option.getOrUndefined(Array.findFirst(model.branches, (b) => b.id === id))?.name ?? id
  const named = Array.map(
    lanes,
    (id) => ({ part: `branches/${id}`, name: nameOf(id), tip: Math.max(0, tips.get(id) ?? 0) })
  )
  return {
    times: Array.makeBy(Math.max(1, ...Array.map(time, Number.increment)), (t) => `t${t}`),
    lanes: Array.map(named, (l) => l.part),
    named: model.showBranches === false ? [] : named,
    commits: Array.map(model.commits, (c, i) => ({
      c,
      part: `commits/${keys[i]}`,
      lane: `branches/${c.branch}`,
      time: `t${time[i]}`,
      colour: `categorical.${lanes.indexOf(c.branch) % 8}`,
      parents: parents[i] ?? [],
      said: model.showCommitLabel === false ? "" : labelOf(c)
    }))
  }
}
type Graph = ReturnType<typeof graphOf>
type Commit = Graph["commits"][number]

/** A branch's name or a tag in a small box. */
const chip = (s: S.Sheet, of: S.Of, name: string, said: string, tip = false): T.Piece => {
  const { g, m } = s
  const words = s.words(said, "caption", { fill: tip ? "accentText" : "text" })
  const paint = tip ? { fill: "accentTint", stroke: "accentLine" } : { fill: "subtle", stroke: "border" }
  return {
    width: words.width + 2 * g,
    height: words.height + g,
    draw: ([x, y, ...size]) => {
      const box = { ...paint, strokeWidth: m.stroke.border }
      s.rect(of, `${name}#box`, [x, y, ...size], box, { role: "label", radius: 2 })
      s.text(of, name, words, [x + g, y + g / 2])
    }
  }
}

/** A commit's dot: a ring for a merge or a reversal, which is crossed, a square for a highlight. */
const dot = ({ g, m, paths, rect }: S.Sheet, { c: { kind, merge }, colour, part }: Commit): T.Piece => {
  const R = 2 * g
  const ring = kind !== "highlight" && (kind !== undefined || merge !== undefined)
  const r = ring ? R - g / 2 : R
  const paint = ring ? { fill: "canvas", stroke: colour, strokeWidth: g } : { fill: colour }
  return {
    width: 2 * R,
    height: 2 * R,
    draw: ([left, top]) => {
      const x = left + R
      const y = top + R
      rect(part, "dot", [x - r, y - r, 2 * r, 2 * r], paint, { radius: kind === "highlight" ? 2 : r })
      if (kind !== "reverse") return
      const strokes = [D.poly([x - g, y - g, x + g, y + g]), D.poly([x - g, y + g, x + g, y - g])]
      paths(part, "cross", strokes, { stroke: "text", strokeWidth: m.stroke.edge }, { role: "node" })
    }
  }
}
const dots = (s: S.Sheet, t: T.Tracks, commits: ReadonlyArray<Commit>) =>
  Array.forEach(commits, (c) => t.put(c.part, dot(s, c), { on: c.time }, { on: c.lane }))

/** Down the page, a row: the branches it is the tip of, then its commit's tags and its label in the room they leave. */
const rowOf = (s: S.Sheet, tips: Graph["named"], c: Commit | undefined, room: number) => {
  const { g, m } = s
  const part = c?.part ?? "commits/undefined"
  const chips = [
    ...Array.map(tips, (lane, j) => chip(s, { part: lane.part, id: part }, `chip${j}`, lane.name, true)),
    ...Array.map(c ? tagsOf(c.c) : [], (tag, j) => chip(s, part, `chip${tips.length + j}`, tag))
  ]
  const width = Math.max(6 * m.type.caption.size, room - Number.sumAll(Array.map(chips, (k) => k.width + g)))
  const label = T.text(s, part, "label", s.words(c?.said || undefined, "caption", { fill: "text2", width }))
  const { height } = T.row([...chips, label], g)
  return {
    ...T.row([...chips, { ...label, draw: ([x, y, ...size]) => label.draw([x, y + g / 2, ...size]) }], g),
    height
  }
}

const narrow = (s: S.Sheet, { commits, lanes, named, times }: Graph): T.Tracks => {
  const { g } = s
  const t = T.tracks(s, { down: true, along: times, across: [...lanes, "text"], gap: [g, g] })
  dots(s, t, commits)
  // A graph with no commit has one row, for its branches' names.
  for (const i of Array.range(0, Math.max(0, commits.length - 1))) {
    const row = rowOf(s, Array.filter(named, ({ tip }) => tip === i), commits[i], s.room - lanes.length * 5 * g)
    if (row.height > 0) t.put(`row${i}`, row, { on: commits[i]?.time ?? "t0" }, { on: "text", side: "after" })
  }
  return t
}

const wide = (s: S.Sheet, { commits, lanes, named, times }: Graph, halo: (c: Commit) => boolean): T.Tracks => {
  const { g } = s
  const along = named.length > 0 ? ["names", ...times] : times
  const t = T.tracks(s, { down: false, along, across: lanes, gap: [2 * g, 2 * g] })
  for (const { name, part } of named) {
    t.put(`${part}/name`, T.text(s, part, "name", s.words(name, "body", { weight: 600 })), { on: "names" }, {
      on: part
    })
  }
  dots(s, t, commits)
  for (const c of commits) {
    const tags = Array.map(tagsOf(c.c), (tag, j) => chip(s, c.part, `chip${j}`, tag))
    const words = s.words(c.said || undefined, "caption", { fill: "text2" })
    const label = T.text(s, c.part, "label", words, () => ({ halo: halo(c) }))
    t.put(`${c.part}/tags`, T.column(tags, 2), { on: c.time }, { on: c.lane, side: "before", gap: 2 * g + 2 })
    t.put(`${c.part}/label`, label, { on: c.time }, { on: c.lane, side: "after", gap: 2 * g })
  }
  return t
}

/**
 * The lines from the commits to their parents, along and across: into a merge along the parent's lane, else across at
 * the parent's time (a branch, a pick). `over` is the commit whose label one down a column passes, under the dot it
 * leaves or enters.
 */
const linksOf = (commits: ReadonlyArray<Commit>, at: ReadonlyArray<S.At>) =>
  Array.flatMap(commits, (commit, i) =>
    Array.map(commit.parents, (q, k) => {
      const from: S.At = at[q] ?? [0, 0]
      const to: S.At = at[i] ?? [0, 0]
      const merges = k === 1 && commit.c.merge !== undefined
      const corner: S.At = merges ? [to[0], from[1]] : [from[0], to[1]]
      const points: ReadonlyArray<S.At> = from[0] === to[0] || from[1] === to[1] ? [from, to] : [from, corner, to]
      const [end, other, over] = merges ? [from, to, commit] : [to, from, commits[q]]
      return { part: commit.part, name: `from${k}`, points, over: end[1] > other[1] ? over : undefined }
    }))

const drawing: Diagram.Drawing<Model.GitGraph> = (model, attempt) => {
  const s = S.sheet("gitGraph", model, attempt, { honors: ["Order", "Size", "Gap"], collections })
  const { g, m } = s
  const { direction } = attempt.settings
  const down = direction === "TB" || direction === "BT"
  const parallel = model.parallelCommits === true && !down
  const graph = graphOf(model, parallel)
  if (direction === "BT") graph.times.reverse()
  const passed = new Set<Commit | undefined>()
  const t = down ? narrow(s, graph) : wide(s, graph, (c) => parallel || passed.has(c))
  const at = t.solve()
  const ends = [at.along(graph.times[0] ?? ""), at.along(graph.times.at(-1) ?? "")] as const
  for (const lane of graph.lanes) {
    const run = [t.page([ends[0], at.across(lane)]), t.page([ends[1] + 4 * g, at.across(lane)])]
    const dashed = { stroke: "border", strokeWidth: m.stroke.grid, dash: [2, 4] }
    s.under.path(lane, "lane", D.poly(Array.flatten(run)), dashed, { role: "lane" })
  }
  const line = { stroke: "edge", strokeWidth: m.stroke.edge }
  const dotted = Array.map(graph.commits, ({ part }) => {
    const [x, y] = at.box(part)
    return t.page([x + 2 * g, y + 2 * g])
  })
  for (const { name, over, part, points } of linksOf(graph.commits, dotted)) {
    passed.add(over)
    s.under.path(part, name, S.rounded(Array.map(points, t.page), 2 * g), line)
  }
  at.draw()
  // The lanes' ends reach into the margin.
  const reach = Array.map(
    Array.cartesian(ends, graph.lanes),
    ([a, lane]): S.Box => [...t.page([a, at.across(lane)]), 0, 0]
  )
  return s.done(describe(model), { gap: 4 * g, plot: S.hull([[0, 0, 0, 0], ...reach, at.hull()]) })
}

/** Names the branches that only commits name. */
const derive = (model: Model.GitGraph): Model.GitGraph => {
  const known = new Set(Array.map(model.branches, (b) => b.id))
  const rest = Array.dedupe(Array.map(model.commits, (c) => c.branch))
  const extra = Array.filter(rest, (id) => !known.has(id))
  return extra.length === 0
    ? model
    : { ...model, branches: [...model.branches, ...Array.map(extra, (id) => ({ id }))] }
}

export const drawable: Diagram.Drawable<Model.GitGraph> = {
  name: "gitGraph",
  describe,
  drawing,
  forms: /*#__PURE__*/ S.wideNarrow(),
  engines: [],
  lint: [lint],
  collections,
  derive
}
