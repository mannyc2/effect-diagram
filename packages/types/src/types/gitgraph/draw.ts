/**
 * GitGraph, the plain drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * Lanes and times are tracks: one line per branch and one per commit (per distance from the root with
 * `parallelCommits`), solved by `Track.solve` with the author's rules as written (targets named by branch and
 * commit ids or selectors), so `Order` sorts lanes, `Gap` and `Size` widen them and `Nudge` moves them; the rest
 * come back `unhonored`. A commit is a dot on its lane with its label and tags beside it as items, so lanes and
 * times sit as far apart as their words need.
 * The look's rules paint each part's shape, lines and words (the kit's `styled`); what one sets that no mark takes,
 * a text field, shape, line end or icon, comes back `unhonored`.
 *
 * Forms, widest first; each fills only what the author left unset:
 * - `wide` (`direction: LR`): lanes across and time to the right, branch names at the left, labels under the dots
 *   and tags over them, as Mermaid draws it.
 * - `narrow` (`direction: TB`, or `BT` newest first), gitGraph's rail: lanes down and a row per commit, each row's
 *   branch names (at each branch's tip), tags and label in a column at the right, as `git log --graph` prints it.
 *
 * A dot takes its lane's categorical colour: a merge is a ring, a reversal a ring crossed, a highlight a square.
 * Lines run behind in the edge colour; labels sit on halos, so lines stop short of their words.
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as D from "@effect-diagram/core/kit/Draw"
import * as K from "@effect-diagram/core/kit/Order"
import * as Kernel from "@effect-diagram/doc/Kernel"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Track from "@effect-diagram/layout/Track"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import type { Commit, GitGraph } from "./model.ts"
import { lint, plan } from "./plan.ts"

type Chip = { readonly m: K.Measured; readonly part: string; readonly name: boolean }

const textOf = (c: Commit) =>
  Array.join(Array.filter([c.label ?? c.id, c.message], (t): t is string => t !== undefined && t !== ""), " ")
const tagsOf = (c: Commit) =>
  c.tags ??
    (c.pick === undefined ? [] : [`cherry-pick:${c.pick}${c.parent === undefined ? "" : `|parent:${c.parent}`}`])

/** A line from parent to child: along the parent's lane into a merge, else across at the parent's time (a branch, a pick). */
const link = ([px, py]: readonly [number, number], [cx, cy]: readonly [number, number], alongX: boolean, R: number) => {
  const out = [px, py]
  const r = Math.min(R, Math.abs(cx - px), Math.abs(cy - py))
  if (r <= 0) return D.lines(out, cx, cy)
  const [sx, sy] = [Number.sign(cx - px), Number.sign(cy - py)]
  if (alongX) D.quarter(D.lines(out, cx - sx * r, py), cx, py + sy * r, true)
  else D.quarter(D.lines(out, px, cy - sy * r), px + sx * r, cy, false)
  return D.lines(out, cx, cy)
}

/**
 * Each commit's time, its place, or with `parallelCommits` the one after its latest parent's; and the times'
 * lines, in order (up the page for `BT`).
 */
const timesOf = (
  n: number,
  parents: ReadonlyArray<ReadonlyArray<number>>,
  [parallel, up]: readonly [boolean, boolean]
): readonly [ReadonlyArray<number>, Array<string>] => {
  const time: Array<number> = []
  for (let i = 0; i < n; i++) {
    time[i] = parallel
      ? Math.max(-1, Number.ReducerMax.combineAll(Array.map(parents[i] ?? [], (q) => time[q] ?? -1))) + 1
      : i
  }
  const times = globalThis.Array.from({
    length: Math.max(1, Number.ReducerMax.combineAll(Array.map(time, Number.increment)))
  }, (_, t) => `t${t}`)
  if (up) times.reverse()
  return [time, times]
}

export const drawing: Diagram.Drawing<GitGraph> = (model, context) => {
  const [m, room, dir, p] = [context.look.metrics, context.width, context.settings.direction, plan(model)]
  const margin = D.marginOf(m, room, true)
  const [stacked, grid, n] = [dir === "TB" || dir === "BT", m.space.grid, model.commits.length]
  const [R, pad, marks, behind]: [number, number, Array<Scene.Mark>, Array<Scene.Mark>] = [2 * grid, grid, [], []]
  const fonts = { name: D.fontOf(m, "body", { weight: 600 }), label: D.fontOf(m, "caption") }
  const measure = K.measurer(context.measure)
  const [title, top] = K.heading(measure, m, model.title, [margin, room], marks)
  const show = { names: model.showBranches !== false, labels: model.showCommitLabel !== false }
  const nameOf = (id: string) =>
    Option.match(Array.findFirst(model.branches, (b) => b.id === id), { onNone: () => id, onSome: (b) => b.name ?? id })
  const lane = (id: string) => `branches/${id}`
  const parallel = model.parallelCommits === true && !stacked
  const [time, times] = timesOf(n, p.parents, [parallel, dir === "BT"])
  const on = (l: string, t: string) => (stacked ? { x: { on: l }, y: { on: t } } : { x: { on: t }, y: { on: l } })
  const items: Array<Track.Item> = []
  // The rail wraps a label to what the room leaves right of the lanes (each a dot and a gap) and of its chips.
  const left = room === undefined || !stacked ? undefined : room - 2 * margin - p.lanes.length * (2 * R + grid)
  const rows: Array<{ readonly key: string; readonly lab?: K.Measured; readonly chips: ReadonlyArray<Chip> }> = []
  // A commit's row: the names of the lanes it heads (stacked) and its tags, as chips, then its label, wrapped.
  const rowOf = (i: number) => {
    const [c, key] = [model.commits[i], `commits/${p.keys[i]}`]
    const heads = !stacked || !show.names ? [] : Array.filter(p.lanes, (id) => Math.max(0, p.tips.get(id) ?? 0) === i)
    const chips: Array<Chip> = [
      ...Array.map(heads, (id) => ({ m: measure(nameOf(id), fonts.label), part: lane(id), name: true })),
      ...Array.map(c === undefined ? [] : tagsOf(c), (s) => ({ m: measure(s, fonts.label), part: key, name: false }))
    ]
    const [cw, ch] = [Array.map(chips, (k) => k.m.box.width + 2 * pad), Array.map(chips, (k) => k.m.box.height + pad)]
    const [text, before] = [
      c === undefined || !show.labels ? "" : textOf(c),
      Array.reduce(cw, 0, (a, w) => a + w + grid)
    ]
    const wrap = left === undefined ? undefined : Math.max(6 * fonts.label.size, left - before)
    const lab = text === "" ? undefined : measure(text, fonts.label, wrap)
    rows.push(lab === undefined ? { key, chips } : { key, lab, chips })
    return { c, key, lab, cw, ch, before }
  }
  // Its items: the commit's dot on its lane at its time; its chips and label on the rail beside it (stacked), else
  // the label under the dot and the chips over it.
  const rowItems = (i: number, { c, key, lab, cw, ch, before }: ReturnType<typeof rowOf>) => {
    const t = `t${time[i] ?? 0}`
    if (c !== undefined) items.push({ id: key, ...on(lane(c.branch), t), width: 2 * R, height: 2 * R })
    if (stacked && (cw.length > 0 || lab !== undefined)) {
      const width = before + (lab?.box.width ?? 0)
      const height = Math.max(lab?.box.height ?? 0, Number.ReducerMax.combineAll(ch))
      items.push({ id: `text/${i}`, x: { on: "text", side: "after", gap: 0 }, y: { on: t }, width, height })
    }
    if (stacked || c === undefined) return
    const [y, gap] = [{ on: lane(c.branch), side: "after" as const, gap: R / 2 + grid }, R / 2 + grid]
    if (lab !== undefined) {
      items.push({ id: `${key}/label`, x: { on: t }, y, width: lab.box.width, height: lab.box.height })
    }
    if (cw.length === 0) return
    const height = Array.reduce(ch, 0, (a, h) => a + h + 2)
    items.push({
      id: `${key}/tags`,
      x: { on: t },
      y: { ...y, side: "before", gap },
      width: Number.ReducerMax.combineAll(cw),
      height
    })
  }
  for (let i = 0; i < Math.max(1, n); i++) rowItems(i, rowOf(i))
  const named = new Map(Array.map(p.lanes, (id) => [id, measure(nameOf(id), fonts.name)]))
  if (!stacked && show.names) {
    for (const [id, nm] of named) {
      items.push({
        id: `${lane(id)}/name`,
        x: { on: "names" },
        y: { on: lane(id) },
        ...{ width: nm.box.width, height: nm.box.height }
      })
    }
  }
  const keyed: ReadonlyArray<D.Named> = [
    ...Array.map(
      p.lanes,
      (id) =>
        ["branches", id, Option.getOrUndefined(Array.findFirst(model.branches, (b) => b.id === id)), lane(id)] as const
    ),
    ...Array.map(model.commits, (c, i) => ["commits", p.keys[i] ?? "", c, `commits/${p.keys[i]}`] as const)
  ]
  const names = K.namer("gitGraph", keyed)
  const tracks: Track.Tracks = stacked
    ? { x: [...Array.map(p.lanes, lane), "text"], y: times, gap: { x: grid, y: grid } }
    : { x: show.names ? ["names", ...times] : times, y: Array.map(p.lanes, lane), gap: { x: 2 * grid, y: 2 * grid } }
  const rules = context.settings.rules ?? []
  const { solved, problems } = K.solve(tracks, items, rules, { type: "gitGraph", names, em: fonts.label.size })
  const X = (l: string) => margin + (solved.lines.x.get(l) ?? 0)
  const Y = (l: string) => top + (solved.lines.y.get(l) ?? 0)
  const box = K.boxOf(solved, margin, top)
  const at = (i: number): readonly [number, number] => {
    const [l, t] = [lane(model.commits[i]?.branch ?? ""), `t${time[i] ?? 0}`]
    return stacked ? [X(l), Y(t)] : [X(t), Y(l)]
  }
  const [first, last] = [times[0] ?? "t0", times[times.length - 1] ?? "t0"]
  // Each lane's dashed line, from the first time to past the last, and across, its name before it.
  const laneMarks = (id: string, nm: K.Measured) => {
    const [x0, y0] = stacked ? [X(lane(id)), Y(first)] : [X(first), Y(lane(id))]
    const [x1, y1] = stacked ? [x0, Y(last) + 2 * R] : [X(last) + 2 * R, y0]
    const paint = { stroke: "border", strokeWidth: m.stroke.grid, dash: [2, 4] }
    behind.push(D.path(`${lane(id)}/lane`, "lane", lane(id), D.poly([x0, y0, x1, y1]), paint))
    if (stacked || !show.names) return
    const [bx, by] = box(`${lane(id)}/name`)
    marks.push(K.text(`${lane(id)}/name`, lane(id), "label", nm, [bx, by]))
  }
  for (const [id, nm] of named) laneMarks(id, nm)
  const chip = (k: Chip, id: string, [x, y]: readonly [number, number]) => {
    const [w, h] = [k.m.box.width + 2 * pad, k.m.box.height + pad]
    const paint = k.name ? { fill: "accentTint", stroke: "accentLine" } : { fill: "subtle", stroke: "border" }
    marks.push(D.rect(`${id}/chip`, "label", k.part, [x, y, w, h], { ...paint, strokeWidth: m.stroke.border }, 2))
    marks.push(K.text(id, k.part, "label", k.m, [x + pad, y + pad / 2], k.name ? "accentText" : "text"))
    return w
  }
  const crossed = new Set<number>()
  Array.forEach(model.commits, (c, i) => {
    const [[x, y], part, fill] = [at(i), `commits/${p.keys[i]}`, `categorical.${p.lanes.indexOf(c.branch) % 8}`]
    for (const [k, q] of (p.parents[i] ?? []).entries()) {
      const [along, qy, paint] = [k === 1 && c.merge !== undefined, at(q)[1], {
        stroke: "edge",
        strokeWidth: m.stroke.edge
      }]
      // A line down a column passes the label under the dot it leaves (a branch) or enters (a merge).
      if (!stacked && (along ? qy > y : y > qy)) crossed.add(along ? i : q)
      behind.push(D.path(`${part}/from/${k}`, "edge", part, link(at(q), [x, y], along !== stacked, R), paint))
    }
    const ring = c.kind !== "highlight" && (c.kind !== undefined || c.merge !== undefined)
    const [r, paint] = [ring ? R - pad / 2 : R, ring ? { fill: "canvas", stroke: fill, strokeWidth: pad } : { fill }]
    marks.push(D.rect(`${part}/dot`, "node", part, [x - r, y - r, 2 * r, 2 * r], paint, c.kind === "highlight" ? 2 : r))
    if (c.kind !== "reverse") return
    for (const s of [1, -1]) {
      const pts = D.poly([x - R / 2, y - (s * R) / 2, x + R / 2, y + (s * R) / 2])
      marks.push(D.path(`${part}/cross/${s}`, "node", part, pts, { stroke: "text", strokeWidth: m.stroke.edge }))
    }
  })
  Array.forEach(rows, ({ key, lab, chips }, i) => {
    if (stacked) {
      let [x, y] = box(`text/${i}`)
      for (const [j, k] of chips.entries()) x += chip(k, `${key}/chip/${j}`, [x, y]) + grid
      if (lab !== undefined) marks.push(K.text(`${key}/label`, key, "label", lab, [x, y + pad / 2], "text2"))
      return
    }
    const [lx, ly] = box(`${key}/label`)
    if (lab !== undefined && (parallel || crossed.has(i))) {
      const opt = { fill: "text2", px: 2, py: 0, radius: 2, backId: `${key}/label/halo` }
      marks.push(...D.halo(`${key}/label`, key, lab.box, lab.font, [lx, ly], opt))
    } else if (lab !== undefined) marks.push(K.text(`${key}/label`, key, "label", lab, [lx, ly], "text2"))
    const [tx, ty, tw] = box(`${key}/tags`)
    let y = ty
    for (const [j, k] of chips.entries()) {
      chip(k, `${key}/chip/${j}`, [tx + (tw - k.m.box.width - 2 * pad) / 2, y])
      y += k.m.box.height + pad + 2
    }
  })
  const size = [Math.max(solved.width, title?.box.width ?? 0) + 2 * margin, top + solved.height + margin] as const
  const desc = model.description ?? describe(model)
  return Kernel.done(
    K.finish("gitGraph", context, size, [...behind, ...marks], model, desc, problems, K.boxesOf(solved, margin, top))
  )
}

/** Alt text: the title, the counts, the branches, the merges. */
export const describe = (model: GitGraph): string => {
  const head = model.title === undefined ? "A git graph" : `${model.title}: a git graph`
  const merges = Array.countBy(model.commits, (c) => c.merge !== undefined)
  const names = Array.join(Array.map(model.branches.slice(0, 6), (b) => b.name ?? b.id), ", ")
  const of = `${D.counted(model.commits.length, "commit", "commits")} on ${
    D.counted(model.branches.length, "branch", "branches")
  }`
  const merged = merges === 0 ? "" : `, ${merges} of them ${merges === 1 ? "a merge" : "merges"}`
  return `${head} of ${of}${names === "" ? "" : ` (${names})`}${merged}.`
}

/** Wide, then the rail; neither has anything to tighten. */
export const forms: ReadonlyArray<Fit.Form<GitGraph>> = /*#__PURE__*/ K.wideNarrow()

/** None: gitGraph lays out on tracks. */
export const engines: ReadonlyArray<Layout.Engine> = []

const derive = (model: GitGraph): GitGraph => {
  const seen = new Set(Array.map(model.branches, (b) => b.id))
  const extra = Array.map(
    Array.filter(Array.dedupe(Array.map(model.commits, (c) => c.branch)), (id) => !seen.has(id)),
    (id) => ({ id })
  )
  return extra.length === 0 ? model : { ...model, branches: [...model.branches, ...extra] }
}

/** The Schema-free members, the lint with them: `Diagram.draw(drawable)` draws with them. */
export const drawable: Diagram.Drawable<GitGraph> = { name: "gitGraph", drawing, forms, engines, lint: [lint], derive }
