/**
 * GitGraph's graph, plain: lanes in Mermaid's order, where each branch starts, each commit's parents, and the
 * refusals Mermaid makes (a merge with nothing to take in, a cherry-pick of a commit on its own branch or not made
 * yet, a branch starting from a commit made after its own first), and a commit id used twice (`duplicate-id`, a
 * warning: Mermaid keeps only the later commit).
 *
 * @since 1.0.0
 */
import { keysOf, pointer } from "../../internal/keys.ts"
import { problem } from "../../internal/order.ts"
import type * as Problem from "../../Problem.ts"
import type { GitGraph } from "./model.ts"

export type Plan = {
  /** Commit keys: ids, else places (`#3`). */
  readonly keys: ReadonlyArray<string>
  /** Branch ids in lane order, with any a commit names that `branches` leaves out. */
  readonly lanes: ReadonlyArray<string>
  /** Each commit's parents: the one before it on its branch, else where its branch starts; then a merge's. */
  readonly parents: ReadonlyArray<ReadonlyArray<number>>
  /** How many of `from`'s commits each branch with a `from` starts after. */
  readonly at: ReadonlyMap<string, number>
  /** Each lane's last commit, else the commit it starts from, else -1. */
  readonly tips: ReadonlyMap<string, number>
  readonly problems: ReadonlyArray<Problem.Problem>
}

const cache = /*#__PURE__*/ new WeakMap<GitGraph, Plan>()

export const plan = (m: GitGraph): Plan => {
  const known = cache.get(m)
  if (known !== undefined) return known
  const keys = keysOf(m.commits, { key: "commits", id: "id" })
  const byId = new Map(m.branches.map((b) => [b.id, b]))
  const ids = [...new Set([...m.branches.map((b) => b.id), ...m.commits.map((c) => c.branch)])]
  const rank = (id: string, i: number) => byId.get(id)?.order ?? i / (ids.length + 1)
  const lanes = ids.map((id, i) => [id, rank(id, i)] as const).sort((a, b) => a[1] - b[1]).map(([id]) => id)
  const history = new Map<string, Array<number>>(ids.map((id) => [id, []]))
  m.commits.forEach((c, i) => history.get(c.branch)?.push(i))
  const problems: Array<Problem.Problem> = []
  const drop = (at: string, message: string) =>
    problems.push(problem(`gitGraph/refused`, "warning", at, message, { fix: [{ op: "remove", path: at }] }))
  const at = new Map<string, number>()
  for (const b of m.branches) {
    if (b.from === undefined) continue
    const [own, from] = [history.get(b.id)?.[0] ?? Infinity, history.get(b.from) ?? []]
    const n = b.at ?? from.filter((i) => i < own).length
    at.set(b.id, n)
    if (n !== 0 && !((from[n - 1] ?? Infinity) < own)) {
      drop(
        pointer(["branches", b.id, "at"]),
        `branch ${b.id} starts after commit ${n} of ${b.from}, made after its own`
      )
    }
  }
  const startOf = (id: string, seen: Set<string>): number => {
    const [b, n] = [byId.get(id), at.get(id)]
    if (b?.from === undefined || n === undefined || seen.has(id)) return -1
    seen.add(id)
    return n === 0 ? startOf(b.from, seen) : history.get(b.from)?.[n - 1] ?? -1
  }
  const tip = new Map<string, number>()
  const head = (id: string) => tip.get(id) ?? startOf(id, new Set())
  const parents: Array<ReadonlyArray<number>> = []
  const named = new Map<string, string>()
  m.commits.forEach((c, i) => {
    const [own, path] = [head(c.branch), pointer(["commits", keys[i] ?? String(i)])]
    const ps = own >= 0 ? [own] : []
    const other = c.merge === undefined ? -1 : head(c.merge)
    if (c.merge !== undefined && (c.merge === c.branch || own < 0 || other < 0 || other === own)) {
      drop(`${path}/merge`, `commit ${keys[i]} merges ${c.merge} into ${c.branch}: there is nothing to merge`)
    } else if (other >= 0) ps.push(other)
    const j = c.pick === undefined ? -1 : keys.indexOf(c.pick)
    const picks = j >= 0 && j < i && m.commits[j]?.branch !== c.branch && own >= 0
    if (c.pick !== undefined && !picks) {
      drop(`${path}/pick`, `commit ${keys[i]} picks ${c.pick}, which is no earlier commit on another branch`)
    } else if (picks && (m.commits[j]?.merge !== undefined) !== (c.parent !== undefined)) {
      const message = `commit ${keys[i]} picks ${c.pick}: a parent is named for a merge, and only for one`
      if (c.parent === undefined) problems.push(problem(`gitGraph/refused`, "warning", path, message))
      else drop(`${path}/parent`, message)
    } else if (c.parent !== undefined && !(picks && parents[j]?.includes(keys.indexOf(c.parent)))) {
      drop(`${path}/parent`, `commit ${keys[i]} takes ${c.parent}, no parent of a commit it picks`)
    }
    if (picks) ps.push(j)
    parents.push(ps)
    tip.set(c.branch, i)
    // Mermaid's id is the label where there is one: Mermaid keeps only the later commit of an id, unsaid.
    const said = c.label ?? c.id
    const first = said === undefined ? undefined : named.get(said)
    if (said !== undefined && first === undefined) named.set(said, keys[i] ?? String(i))
    else if (first !== undefined) {
      const message = `commit ${keys[i]} has the id ${said}, as commit ${first} does: Mermaid keeps only the later`
      const fix = c.label === undefined ? {} : { fix: [{ op: "remove" as const, path: `${path}/label` }] }
      problems.push(problem("gitGraph/same-id", "warning", path, message, fix))
    }
  })
  const tips = new Map(lanes.map((id) => [id, head(id)]))
  const out: Plan = { keys, lanes, parents, at, tips, problems }
  cache.set(m, out)
  return out
}

/** The plan's problems: what Mermaid refuses to draw. */
export const lint = (model: GitGraph): ReadonlyArray<Problem.Problem> => plan(model).problems
