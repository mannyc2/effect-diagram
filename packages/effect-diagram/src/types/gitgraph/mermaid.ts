/**
 * Mermaid `gitGraph` as a Grammar table: the header and its direction (`gitGraph TB:`), `commit`, `branch`,
 * `checkout` or `switch`, `merge` and `cherry-pick` with their `id:`, `msg:`, `tag:`, `type:`, `order:` and
 * `parent:`, replayed as Mermaid does: a branch starts at the head of the branch checked out, and checks itself out.
 * Front matter `config.gitGraph` gives `mainBranchName`, `mainBranchOrder`, `showBranches`, `showCommitLabel` and
 * `parallelCommits`; labels are drawn level, so `rotateCommitLabel: true` comes back `lossy`. A checkout of a name
 * no branch has reads as the main branch under `mainBranchName` (front matter, read after the lines) when anything
 * is made on it; one with nothing made on it is `gitGraph/refused`, as Mermaid refuses a branch not made.
 *
 * The writer replays the model: each branch is made right after the commit it starts from.
 *
 * @since 1.0.0
 */
import type * as Grammar from "../../Grammar.ts"
import * as G from "../../Grammar.ts"
import * as K from "../../internal/order.ts"
import * as Mermaid from "../../Mermaid.ts"
import type * as Problem from "../../Problem.ts"
import { GitGraph as Type } from "./index.ts"
import type { Branch, Commit, GitGraph } from "./model.ts"
import { plan } from "./plan.ts"

type Mut<T> = { -readonly [K in keyof T]: T[K] }
type P = Grammar.Pattern<GitGraph>
/**
 * The branch checked out, each branch's id by name, each commit's by Mermaid id (the latest), what has a head, and
 * the names that are the main branch: a checkout of a name no branch has is `mainBranchName`, read after the lines;
 * `unmade` keeps each such name's first checkout.
 */
type State = { current: string; branches: Map<string, string>; commits: Map<string, string> } & {
  headed: Set<string>
  main: Set<string>
  unmade: Map<string, { readonly name: string; readonly span: Problem.Span }>
}

const st = (cx: Grammar.Context<GitGraph>): State => {
  const s = cx.state["gitGraph"]
  if (isState(s)) return s
  const [branches, main] = [new Map([["main", "main"]]), new Set(["main"])]
  const fresh: State = { current: "main", branches, commits: new Map(), headed: new Set(), main, unmade: new Map() }
  cx.state["gitGraph"] = fresh
  return fresh
}
const isState = (u: unknown): u is State => typeof u === "object" && u !== null && "headed" in u
/** A branch as counted: each name of the main branch as the main branch. */
const key = (s: State, id: string | undefined) => (id !== undefined && s.main.has(id) ? "main" : id)

const ID = /^[\p{L}\p{N}_.][\p{L}\p{N}_.-]*$/u
const KEYWORDS = /^(commit|branch|checkout|switch|merge|cherry-pick|gitGraph|title|acc\w+|NORMAL|REVERSE|HIGHLIGHT)$/
const slug = (t: string) => (ID.test(t) ? t : t.replace(/[^\p{L}\p{N}_.-]+/gu, "-").replace(/^-+|-+$/g, "") || "x")
/** An id of its own for `text`: the text when it is one and free, else a slug numbered past those taken. */
const fresh = (text: string, taken: ReadonlyArray<{ readonly id?: string | undefined }>) => {
  let id = slug(text)
  for (let n = 2; taken.some((e) => e.id === id); n++) id = `${slug(text)}-${n}`
  return id
}
const TOKEN = /\s*(?:(\w+)\s*:\s*)?("[^"]*"|[^\s":]+)/y
/** A line's words after its keyword: `[key, value, quoted]`, a bare word or string keyed "". */
const tokens = (rest: string): Array<readonly [string, string, boolean]> => {
  const out: Array<readonly [string, string, boolean]> = []
  TOKEN.lastIndex = 0
  let end = 0
  for (let t = TOKEN.exec(rest); t !== null; t = TOKEN.exec(rest)) {
    const raw = t[2] ?? ""
    out.push([t[1] ?? "", raw.replace(/^"([\s\S]*)"$/, "$1"), raw.startsWith("\"")])
    end = TOKEN.lastIndex
  }
  if (rest.slice(end).trim() !== "") throw new Error(`cannot read "${rest.slice(end).trim()}"`)
  return out
}
const KINDS: Record<string, Commit["kind"] | null> = { NORMAL: null, REVERSE: "reverse", HIGHLIGHT: "highlight" }

const header: P = {
  pattern: "gitGraph{rest:Rest}",
  slots: {},
  read: (m, v) => {
    const d = /^\s*(LR|TB|BT)?\s*:?\s*$/.exec(String(v["rest"] ?? ""))
    if (d === null) throw new Error(`gitGraph takes LR, TB or BT and a colon, not ${String(v["rest"]).trim()}`)
    return d[1] === "LR" || d[1] === "TB" || d[1] === "BT" ? { ...m, layout: { ...m.layout, direction: d[1] } } : m
  }
}

const branchLine = (m: GitGraph, s: State, words: ReturnType<typeof tokens>): GitGraph => {
  const [[, name = ""] = [], ...rest] = words
  if (s.branches.has(name)) throw new Error(`branch ${name} exists already; check it out to go back to it`)
  const b: Mut<Branch> = { id: fresh(name, m.branches) }
  if (b.id !== name) b.name = name
  for (const [k, value] of rest) {
    if (k !== "order" || !/^\d+$/.test(value)) throw new Error(`branch takes order: and a whole number, not ${k}`)
    b.order = Number(value)
  }
  if (s.headed.has(key(s, s.current) ?? "")) {
    s.headed.add(b.id)
    Object.assign(b, { from: s.current, at: m.commits.filter((c) => key(s, c.branch) === key(s, s.current)).length })
  }
  s.branches.set(name, b.id)
  s.current = b.id
  return { ...m, branches: [...m.branches, b] }
}

const commitLine = (m: GitGraph, s: State, kw: string, words: ReturnType<typeof tokens>): GitGraph => {
  const c: Mut<Commit> = { branch: s.current }
  const [tags, ref]: [Array<string>, (text: string) => string] = [[], (text) => s.commits.get(text) ?? slug(text)]
  let [text, kind]: [string | undefined, Commit["kind"]] = [undefined, undefined]
  for (const [k, value, quoted] of words) {
    if (kw === "merge" && k === "" && c.merge === undefined) c.merge = s.branches.get(value) ?? slug(value)
    else if (k === "tag") tags.push(value)
    else if (k === "id" && kw === "cherry-pick") c.pick = ref(value)
    else if (k === "id") text = value
    else if (k === "parent" && kw === "cherry-pick") c.parent = ref(value)
    else if (k === "type" && kw !== "cherry-pick" && KINDS[value] !== undefined) kind = KINDS[value] ?? undefined
    else if (kw === "commit" && (k === "msg" || (k === "" && quoted))) c.message = value
    else throw new Error(`${kw} takes no ${k === "" ? value : `${k}: ${value}`}`)
  }
  if (kind !== undefined) c.kind = kind
  if (tags.length > 0) c.tags = tags
  if (text !== undefined) {
    c.id = fresh(text, m.commits)
    if (c.id !== text) c.label = text
    s.commits.set(text, c.id)
  }
  s.headed.add(key(s, s.current) ?? "")
  return { ...m, commits: [...m.commits, c] }
}

const step: P = {
  pattern: "{kw}{rest:Rest}",
  slots: { kw: { _tag: "Word", of: ["commit", "branch", "checkout", "switch", "merge", "cherry-pick"] } },
  read: (m, v, cx) => {
    const [s, kw, words] = [st(cx), String(v["kw"]), tokens(String(v["rest"] ?? ""))]
    if (kw === "branch") return branchLine(m, s, words)
    if (kw !== "checkout" && kw !== "switch") return commitLine(m, s, kw, words)
    const [[k = "", name = ""] = [], ...more] = words
    if (k !== "" || more.length > 0 || name === "") throw new Error(`${kw} takes one branch name`)
    s.current = s.branches.get(name) ?? slug(name)
    if (!s.branches.has(name)) s.main.add(s.current)
    if (!s.branches.has(name) && !s.unmade.has(s.current)) s.unmade.set(s.current, { name, span: cx.span })
    return m
  }
}

/**
 * A branch's `at` left out where it is the default: all `from` had when the branch's own first commit was made. A
 * checkout of a name no branch has, with nothing made on it, is said: Mermaid refuses it.
 */
const finish = (m: GitGraph, cx: Grammar.Context<GitGraph>): GitGraph => {
  const made = new Set([...m.commits.flatMap((c) => [c.branch, c.merge]), ...m.branches.map((b) => b.from)])
  for (const [id, { name, span }] of st(cx).unmade) {
    const message = `checkout ${name} names no branch made before it, and nothing is made on it: Mermaid refuses it`
    if (!made.has(id)) cx.report({ ...K.problem("gitGraph/refused", "warning", "", message), span })
  }
  return finished(m, cx)
}
const finished = (m: GitGraph, cx: Grammar.Context<GitGraph>): GitGraph => ({
  ...m,
  branches: m.branches.map((b) => {
    const [s, own] = [st(cx), m.commits.findIndex((c) => c.branch === b.id)]
    const n = m.commits.filter((c, i) => key(s, c.branch) === key(s, b.from) && (own < 0 || i < own)).length
    if (b.at !== n) return b
    const { at: _, ...rest } = b
    return rest
  })
})

const quote = (t: string, report: Grammar.Report) => {
  if (t.includes("\"")) report(K.problem("lossy", "info", "", `Mermaid holds no " in ${t}; ' stands in`))
  return `"${t.replace(/"/g, "'").replace(/\s*\n\s*/g, " ")}"`
}

/** The model replayed: each branch made right after the commit it starts from, each commit on its branch. */
const rows = (m: GitGraph, report: Grammar.Report): ReadonlyArray<Grammar.Row<GitGraph>> => {
  const p = plan(m)
  const out: Array<Grammar.Row<GitGraph>> = []
  const lossy = (message: string) => report(K.problem("lossy", "info", "", message))
  const q = (t: string) => quote(t, report)
  const byId = new Map(m.branches.map((b) => [b.id, b]))
  const nameOf = (id: string) => {
    const n = byId.get(id)?.name ?? id
    return /^\w([-./\w]*[-\w])?$/.test(n) && !KEYWORDS.test(n) ? n : q(n)
  }
  const textOf = (id: string) => q(m.commits.find((c) => c.id === id)?.label ?? id)
  const put = (kw: string, rest: string) => out.push({ pattern: step, values: { kw, rest } })
  const main = m.branches[0]?.id ?? "main"
  const [made, count] = [new Set([main]), new Map<string, number>()]
  let current = main
  const go = (id: string) => {
    if (id !== current) put("checkout", ` ${nameOf(id)}`)
    current = id
  }
  const make = (b: Branch, from: string) => {
    if (slug(b.name ?? b.id) !== b.id) lossy(`branch ${b.id} reads back as ${slug(b.name ?? b.id)}, from its name`)
    made.add(b.id)
    go(from)
    put("branch", ` ${nameOf(b.id)}${b.order === undefined ? "" : ` order: ${b.order}`}`)
    current = b.id
    after(b.id, 0)
  }
  const after = (from: string | undefined, n: number) => {
    for (const b of m.branches) {
      if (!made.has(b.id) && b.from === from && (from === undefined || p.at.get(b.id) === n)) make(b, from ?? main)
    }
  }
  after(undefined, 0)
  after(main, 0)
  m.commits.forEach((c) => {
    if (!made.has(c.branch)) {
      lossy(`branch ${c.branch} is made where its first commit is`)
      make(byId.get(c.branch) ?? { id: c.branch }, current)
    }
    go(c.branch)
    if (c.label !== undefined && slug(c.label) !== c.id) {
      lossy(`commit ${c.id ?? c.label} reads back as ${slug(c.label)}`)
    }
    const [id, tags] = [c.label ?? c.id, (c.tags ?? []).map((t) => ` tag: ${q(t)}`).join("")]
    const [own, kind] = [
      id === undefined ? "" : ` id: ${q(id)}`,
      c.kind === undefined ? "" : ` type: ${c.kind.toUpperCase()}`
    ]
    if (c.merge !== undefined) put("merge", ` ${nameOf(c.merge)}${own}${tags}${kind}`)
    else if (c.pick !== undefined) {
      put("cherry-pick", ` id: ${textOf(c.pick)}${c.parent === undefined ? "" : ` parent: ${textOf(c.parent)}`}${tags}`)
    } else put("commit", `${own}${c.message === undefined ? "" : ` msg: ${q(c.message)}`}${kind}${tags}`)
    if ((c.merge ?? c.pick) !== undefined && (c.message !== undefined || (c.pick !== undefined && own + kind !== ""))) {
      lossy(
        `Mermaid's ${c.merge === undefined ? "cherry-pick" : "merge"} holds no message, and a cherry-pick no id or type`
      )
    }
    count.set(c.branch, (count.get(c.branch) ?? 0) + 1)
    after(c.branch, count.get(c.branch) ?? 0)
  })
  for (const b of m.branches) {
    if (made.has(b.id)) continue
    lossy(`branch ${b.id} is made after the last commit: what it starts from comes later`)
    make(b, current)
  }
  const d = m.layout?.direction
  return [{ pattern: header, values: { rest: d === "TB" || d === "BT" || d === "LR" ? ` ${d}:` : "" }, children: out }]
}

const FLAGS = ["showBranches", "showCommitLabel", "parallelCommits"] as const

/** Renames the main branch, and every reference to it, for `mainBranchName`: front matter is read after the lines. */
const rename = (m: GitGraph, name: string): GitGraph => {
  const [old, id] = [m.branches[0]?.id, slug(name)]
  const to = (x: string) => (x === old ? id : x)
  return {
    ...m,
    branches: m.branches.map((b, i) => {
      const own = i > 0 ? b : { ...b, id, ...(id === name ? {} : { name }) }
      return b.from === undefined ? own : { ...own, from: to(b.from) }
    }),
    commits: m.commits.map((c) => ({
      ...c,
      branch: to(c.branch),
      ...(c.merge === undefined ? {} : { merge: to(c.merge) })
    }))
  }
}

const readFront = (m: GitGraph, path: string, value: unknown): GitGraph | undefined => {
  const key = path.replace(/^config\.gitGraph\./, "")
  const flag = FLAGS.find((k) => k === key)
  if (flag !== undefined && typeof value === "boolean") return Object.assign({}, m, { [flag]: value })
  if (key === "rotateCommitLabel" && value === false) return m
  const [main, ...rest] = m.branches
  if (key === "mainBranchOrder" && typeof value === "number" && main !== undefined) {
    return { ...m, branches: [{ ...main, order: value }, ...rest] }
  }
  return key === "mainBranchName" && typeof value === "string" && value.trim() !== "" ? rename(m, value) : undefined
}

const writeFront = (m: GitGraph) => {
  const main = m.branches[0]
  const config: Record<string, unknown> = {}
  if (main !== undefined && (main.name ?? main.id) !== "main") config["mainBranchName"] = main.name ?? main.id
  if (main?.order !== undefined) config["mainBranchOrder"] = main.order
  for (const k of FLAGS) if (m[k] !== undefined) config[k] = m[k]
  return K.front(m, ["LR", "TB", "BT"], Object.keys(config).length === 0 ? undefined : { gitGraph: config })
}

export const grammar = /*#__PURE__*/ (() =>
  G.make<GitGraph>({
    keyword: "gitGraph",
    empty: () => ({ branches: [{ id: "main" }], commits: [] }),
    patterns: [header, ...K.titles<GitGraph>(), step],
    finish,
    readFront,
    writeFront,
    rows
  }))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Type, grammar)
