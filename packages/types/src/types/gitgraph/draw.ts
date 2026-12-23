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
import * as K from "@effect-diagram/core/kit/Order"
import * as S from "@effect-diagram/core/kit/Sheet"
import type * as Part from "@effect-diagram/doc/Part"
import type * as Track from "@effect-diagram/layout/Track"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as String from "effect/String"
import type { Commit, GitGraph } from "./model.ts"
import { lint, plan } from "./plan.ts"

const collections: ReadonlyArray<Part.Keying> = [{ key: "branches", id: "id" }, { key: "commits", id: "id" }]

const labelOf = ({ id, label = id, message }: Commit) =>
  Array.join(Array.filter([label ?? "", message ?? ""], String.isNonEmpty), " ")
const tagsOf = ({ parent, pick, tags }: Commit) =>
  tags ?? (pick === undefined ? [] : [`cherry-pick:${pick}${parent === undefined ? "" : `|parent:${parent}`}`])

export const describe = ({ branches, commits, title }: GitGraph): string => {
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

export const drawing: Diagram.Drawing<GitGraph> = (model, attempt) => {
  const s = S.sheet("gitGraph", model, attempt, { honors: ["Order", "Size", "Gap"], collections })
  const { g, m } = s
  const { direction } = attempt.settings
  const stacked = direction === "TB" || direction === "BT"
  const parallel = model.parallelCommits === true && !stacked
  const { keys, lanes, parents, tips } = plan(model)
  const R = 2 * g
  const named = new Map(Array.map(model.branches, (b) => [b.id, b.name ?? b.id]))
  const names = model.showBranches === false ? [] : lanes
  const lane = (id: string) => `branches/${id}`

  /** A branch's name or a tag in a small box: its size, and what draws it. */
  const chip = (part: string, text: string, tip = false) => {
    const words = s.words(text, "caption", { fill: tip ? "accentText" : "text" })
    const paint = tip ? { fill: "accentTint", stroke: "accentLine" } : { fill: "subtle", stroke: "border" }
    const width = words.width + 2 * g
    const height = words.height + g
    const draw = (id: string, name: string, [x, y]: S.At) => {
      const box = { ...paint, strokeWidth: m.stroke.border }
      s.rect({ part, id }, `${name}#box`, [x, y, width, height], box, { role: "label", radius: 2 })
      s.text({ part, id }, name, words, [x + g, y + g / 2])
    }
    return { width, height, draw }
  }
  // Each commit's time, its place, or with `parallelCommits` the one after its latest parent's; a graph with no commit
  // has one row, for its branches' names.
  const time: Array<number> = []
  Array.forEach(
    parents,
    (from, i) => time.push(parallel ? 1 + Math.max(-1, ...Array.map(from, (q) => time[q] ?? -1)) : i)
  )
  const times = Array.makeBy(Math.max(1, ...Array.map(time, Number.increment)), (t) => `t${t}`)
  if (direction === "BT") times.reverse()
  const commits: ReadonlyArray<Commit | undefined> = model.commits.length === 0 ? [undefined] : model.commits
  const rows = Array.map(commits, (c, i) => {
    const part = `commits/${keys[i]}`
    const tipped = stacked ? Array.filter(names, (id) => Math.max(0, tips.get(id) ?? 0) === i) : []
    const chips = [
      ...Array.map(tipped, (id) => chip(lane(id), named.get(id) ?? id, true)),
      ...Array.map(c === undefined ? [] : tagsOf(c), (tag) => chip(part, tag))
    ]
    const before = Number.sumAll(Array.map(chips, (k) => k.width + g))
    // The rail wraps a label to what the room leaves right of the lanes and of its chips.
    const left = Math.max(6 * m.type.caption.size, s.room - lanes.length * (2 * R + g) - before)
    const text = c === undefined || model.showCommitLabel === false ? "" : labelOf(c)
    const label = s.words(text || undefined, "caption", {
      fill: "text2",
      width: stacked ? left : undefined,
      breaks: true
    })
    return { part, c, chips, before, label, on: { lane: lane(c?.branch ?? ""), time: `t${time[i] ?? 0}` } }
  })
  const on = (l: string, t: string) => (stacked ? { x: { on: l }, y: { on: t } } : { x: { on: t }, y: { on: l } })
  const beside = R / 2 + g
  const heads = Array.map(names, (id) => [lane(id), s.words(named.get(id) ?? id, "body", { weight: 600 })] as const)
  const items: ReadonlyArray<Track.Item> = [
    ...Array.flatMap(lanes, (id) => [
      { id: `${lane(id)}/from`, ...on(lane(id), times[0] ?? ""), width: 0, height: 0 },
      { id: `${lane(id)}/to`, ...on(lane(id), times.at(-1) ?? ""), width: 0, height: 0 }
    ]),
    ...Array.map(stacked ? [] : heads, ([id, { height, width }]) => ({
      id: `${id}/name`,
      x: { on: "names" },
      y: { on: id },
      width,
      height
    })),
    ...Array.flatMap(rows, ({ before, c, chips, label, on: { lane, time }, part }): Array<Track.Item> => {
      const dot = c === undefined ? [] : [{ id: part, ...on(lane, time), width: 2 * R, height: 2 * R }]
      if (stacked) {
        const height = Math.max(label.height, ...Array.map(chips, (k) => k.height))
        const x = { on: "text", side: "after", gap: 0 } as const
        const row = { id: `${part}/text`, x, y: { on: time }, width: before + label.width, height }
        return height === 0 ? dot : [...dot, row]
      }
      const under = { x: { on: time }, y: { on: lane, side: "after", gap: beside } } as const
      const over = { x: { on: time }, y: { on: lane, side: "before", gap: beside } } as const
      const width = Math.max(0, ...Array.map(chips, (k) => k.width))
      const height = Number.sumAll(Array.map(chips, (k) => k.height + 2))
      return [
        ...dot,
        ...(label.given ? [{ id: `${part}/label`, ...under, width: label.width, height: label.height }] : []),
        ...(chips.length > 0 ? [{ id: `${part}/tags`, ...over, width, height }] : [])
      ]
    })
  ]
  const tracks = stacked
    ? { x: [...Array.map(lanes, lane), "text"], y: times, gap: { x: g, y: g } }
    : { x: names.length > 0 ? ["names", ...times] : times, y: Array.map(lanes, lane), gap: { x: 2 * g, y: 2 * g } }
  const at = s.solve(tracks, items)
  const dotOf = (i: number): S.At => {
    const [x, y] = at(rows[i]?.part ?? "")
    return [x + R, y + R]
  }

  for (const id of Array.map(lanes, lane)) {
    const [x0, y0] = at(`${id}/from`)
    const [x1, y1] = at(`${id}/to`)
    const run = stacked ? [x0, y0, x0, y1 + 2 * R] : [x0, y0, x1 + 2 * R, y0]
    const dashed = { stroke: "border", strokeWidth: m.stroke.grid, dash: [2, 4] }
    s.under.path(id, "lane", D.poly(run), dashed, { role: "lane" })
  }
  Array.forEach(stacked ? [] : heads, ([id, words]) => {
    const [x, y] = at(`${id}/name`)
    s.text(id, "name", words, [x, y])
  })
  /** The commits whose label a line down a column passes: under the dot it leaves (a branch) or enters (a merge). */
  const crossed = new Set<number>()
  Array.forEach(rows, ({ c, part }, i) => {
    if (c === undefined) return
    const [x, y] = dotOf(i)
    // From a parent along its lane into a merge, else across at the parent's time (a branch, a pick).
    Array.forEach(parents[i] ?? [], (q, k) => {
      const [px, py] = dotOf(q)
      const along = k === 1 && c.merge !== undefined
      if (along ? py > y : y > py) crossed.add(along ? i : q)
      const turn: ReadonlyArray<S.At> = px === x || py === y ? [] : along !== stacked ? [[x, py]] : [[px, y]]
      const line = { stroke: "edge", strokeWidth: m.stroke.edge }
      s.under.path(part, `from${k}`, S.rounded([[px, py], ...turn, [x, y]], R), line)
    })
    const colour = `categorical.${lanes.indexOf(c.branch) % 8}`
    const ring = c.kind !== "highlight" && (c.kind !== undefined || c.merge !== undefined)
    const r = ring ? R - g / 2 : R
    const paint = ring ? { fill: "canvas", stroke: colour, strokeWidth: g } : { fill: colour }
    s.rect(part, "dot", [x - r, y - r, 2 * r, 2 * r], paint, { radius: c.kind === "highlight" ? 2 : r })
    if (c.kind !== "reverse") return
    const [a, b] = [R / 2, -R / 2]
    const strokes = [D.poly([x + b, y + b, x + a, y + a]), D.poly([x + b, y + a, x + a, y + b])]
    s.paths(part, "cross", strokes, { stroke: "text", strokeWidth: m.stroke.edge }, { role: "node" })
  })
  Array.forEach(rows, ({ before, chips, label, part }, i) => {
    const [x, y, wide] = at(`${part}/${stacked ? "text" : "tags"}`)
    let next = stacked ? x : y
    Array.forEach(chips, ({ draw, height, width }, j) => {
      draw(part, `chip${j}`, stacked ? [next, y] : [x + (wide - width) / 2, next])
      next += stacked ? width + g : height + 2
    })
    const [lx, ly] = at(`${part}/label`)
    if (stacked) s.text(part, "label", label, [x + before, y + g / 2])
    else s.text(part, "label", label, [lx, ly], { halo: parallel || crossed.has(i) })
  })
  // The lanes' ends reach into the margin.
  const ends = Array.map(items, ({ id }) => at(id))
  const plot = [
    0,
    0,
    Math.max(0, ...Array.map(ends, ([x, , w]) => x + w)),
    Math.max(0, ...Array.map(ends, ([, y, , h]) => y + h))
  ] as const
  return s.done(describe(model), { gap: 4 * g, plot })
}

/** Names the branches that only commits name. */
const derive = (model: GitGraph): GitGraph => {
  const known = new Set(Array.map(model.branches, (b) => b.id))
  const rest = Array.dedupe(Array.map(model.commits, (c) => c.branch))
  const extra = Array.filter(rest, (id) => !known.has(id))
  return extra.length === 0
    ? model
    : { ...model, branches: [...model.branches, ...Array.map(extra, (id) => ({ id }))] }
}

export const drawable: Diagram.Drawable<GitGraph> = {
  name: "gitGraph",
  describe,
  drawing,
  forms: /*#__PURE__*/ K.wideNarrow(),
  engines: [],
  lint: [lint],
  collections,
  derive
}
