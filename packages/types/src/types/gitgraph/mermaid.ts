/**
 * Mermaid `gitGraph`: a history told in order, each `commit`, `merge` and `cherry-pick` on the branch that the last
 * `branch` or `checkout` went to, and what the front matter's `config.gitGraph` says.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Problem from "@effect-diagram/doc/Problem"
import * as F from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { GitGraph } from "./index.ts"
import { type Branch, type Commit, type GitGraph as History, Model } from "./model.ts"
import { plan } from "./plan.ts"

const ID = /^[\p{L}\p{N}_.][\p{L}\p{N}_.-]*$/u
const KEYWORDS = /^(commit|branch|checkout|switch|merge|cherry-pick|gitGraph|title|acc\w+|NORMAL|REVERSE|HIGHLIGHT)$/
const KINDS: Readonly<Record<string, string | undefined>> = {
  NORMAL: undefined,
  REVERSE: "reverse",
  HIGHLIGHT: "highlight"
}
const slug = (t: string) => (ID.test(t) ? t : K.dashSlug(t, "x"))
/** An id for a name as written, and the name itself (`field`) when the id does not say it. */
const idOf = (cx: F.Reading, coll: string, field: string, text: string): F.Fields => {
  const id = F.unique(slug(text), (id) => cx.find(coll, id) !== undefined, "-")
  return id === text ? { id } : { id, [field]: text }
}
/** The part whose name as written is `text`. */
const called = (cx: F.Reading, coll: string, field: string, text: string) =>
  Array.findFirst(cx.parts(coll), (p) => (p[field] ?? p["id"]) === text)
const refTo = (cx: F.Reading, coll: string, field: string, text: string) =>
  Option.match(called(cx, coll, field, text), { onNone: () => slug(text), onSome: F.idOf })

const isName = (v: unknown): v is string => Predicate.isString(v) && String.hasNonWhitespace(v)
const header: F.Piece = {
  re: "gitGraph(?![\\w-])(?:\\s*(LR|TB|BT)(?!\\w))?\\s*:?\\s*(.*)",
  read: (model, [way, rest], cx) => {
    if (rest) cx.fail(`gitGraph takes LR, TB or BT and a colon, not ${rest}`)
    if (way !== undefined) model["layout"] = { direction: way }
    const { config } = cx.front
    const git = Predicate.isObject(config) ? config["gitGraph"] : undefined
    const name = Predicate.isObject(git) ? git["mainBranchName"] : undefined
    model["current"] = cx.add("branches", idOf(cx, "branches", "name", isName(name) ? name : "main"))["id"]
  },
  write: (model) => {
    const { direction: way } = K.layoutOf(model)
    return way === undefined || way === "RL" ? "gitGraph" : `gitGraph ${way}:`
  }
}

/** A word of a line: its key (`tag: "v1"`), its text, and whether that is quoted. */
type Word = readonly [string, string, boolean]
const wordsOf = (rest: string, cx: F.Reading): ReadonlyArray<Word> | undefined => {
  const word = /\s*(?:(\w+)\s*:\s*)?("[^"]*"|[^\s":]+)/g
  const left = String.trim(String.replace(rest, word, ""))
  if (left !== "") return cx.fail(`cannot read "${left}"`)
  return Array.map(
    [...String.matchAll(rest, word)],
    ([, key = "", raw = ""]) => [key, K.unquote(raw, true), String.startsWith(raw, "\"")]
  )
}

const readBranch = ([first, ...rest]: ReadonlyArray<Word>, cx: F.Reading): void => {
  const name = first?.[1] ?? ""
  if (Option.isSome(called(cx, "branches", "name", name))) {
    return cx.fail(`branch ${name} exists already; check it out to go back to it`)
  }
  const branch = idOf(cx, "branches", "name", name)
  for (const [key, value] of rest) {
    if (key !== "order" || !/^\d+$/.test(value)) {
      return cx.fail(`branch takes order: and a whole number, not ${key === "" ? value : key}`)
    }
    branch["order"] = globalThis.Number(value)
  }
  const from = cx.model["current"]
  const at = Array.countBy(cx.parts("commits"), (c) => c["branch"] === from)
  // A branch with no commit, that itself starts from none, has nothing to start this one from.
  if (at > 0 || cx.find("branches", F.str(from))?.["from"] !== undefined) Object.assign(branch, { from, at })
  cx.model["current"] = cx.add("branches", branch)["id"]
}

const readCommit = (kind: string, words: ReadonlyArray<Word>, cx: F.Reading): void => {
  const commit: F.Fields = { branch: cx.model["current"] }
  const picks = kind === "cherry-pick"
  for (const [key, value, quoted] of words) {
    if (kind === "merge" && key === "" && commit["merge"] === undefined) {
      commit["merge"] = refTo(cx, "branches", "name", value)
    } else if (key === "tag") F.merge(commit, { tags: [value] })
    else if (picks && (key === "id" || key === "parent")) {
      commit[key === "id" ? "pick" : key] = refTo(cx, "commits", "label", value)
    } else if (key === "id") Object.assign(commit, idOf(cx, "commits", "label", value))
    else if (!picks && key === "type" && Record.has(KINDS, value)) F.merge(commit, { kind: KINDS[value] })
    else if (kind === "commit" && (key === "msg" || (key === "" && quoted))) commit["message"] = value
    else return cx.fail(`${kind} takes no ${key === "" ? value : `${key}: ${value}`}`)
  }
  cx.add("commits", commit)
}

const readCheckout = (kind: string, [first, ...more]: ReadonlyArray<Word>, cx: F.Reading): void => {
  const [key, name] = first ?? []
  if (key !== "" || !name || more.length > 0) return cx.fail(`${kind} takes one branch name`)
  const known = called(cx, "branches", "name", name)
  cx.model["current"] = Option.match(known, {
    onNone: () => idOf(cx, "branches", "name", name)["id"],
    onSome: F.idOf
  })
  if (Option.isNone(known)) {
    const message = `${kind} ${name} names no branch made before it, nor the main branch: Mermaid refuses it`
    cx.report(Problem.make("gitGraph/refused", "", message))
  }
}

const quoted = (t: string) => `"${String.replace(String.replace(t, /"/g, "'"), /\s*\n\s*/g, " ")}"`
const write = ({ line }: F.Writing, m: History): void => {
  const p = plan(m)
  const byId = new Map(Array.map(m.branches, (b) => [b.id, b]))
  const labels = new Map(Array.map(m.commits, (c) => [c.id, c.label ?? c.id]))
  const nameOf = (id: string) => {
    const name = byId.get(id)?.name ?? id
    return /^\w([-./\w]*[-\w])?$/.test(name) && !KEYWORDS.test(name) ? name : quoted(name)
  }
  const textOf = (id: string) => quoted(labels.get(id) ?? id)
  const main = m.branches[0]?.id ?? "main"
  const made = new Set([main])
  const count = new Map<string, number>()
  let current = main
  const go = (id: string) => {
    if (id !== current) line(`checkout ${nameOf(id)}`)
    current = id
  }
  const make = (b: Branch, from: string) => {
    made.add(b.id)
    go(from)
    line(`branch ${nameOf(b.id)}${b.order === undefined ? "" : ` order: ${b.order}`}`)
    current = b.id
    after(b.id, 0)
  }
  /** Makes the branches that start after the first `n` commits of `from`. */
  const after = (from: string | undefined, n: number) => {
    for (const b of m.branches) {
      if (!made.has(b.id) && b.from === from && (from === undefined || p.at.get(b.id) === n)) make(b, from ?? main)
    }
  }
  const commit = (c: Commit) => {
    const id = c.label ?? c.id
    const own = id === undefined ? "" : ` id: ${quoted(id)}`
    const tags = Array.join(Array.map(c.tags ?? [], (t) => ` tag: ${quoted(t)}`), "")
    const kind = c.kind === undefined ? "" : ` type: ${String.toUpperCase(c.kind)}`
    if (c.merge !== undefined) return line(`merge ${nameOf(c.merge)}${own}${tags}${kind}`)
    if (c.pick !== undefined) {
      const parent = c.parent === undefined ? "" : ` parent: ${textOf(c.parent)}`
      return line(`cherry-pick id: ${textOf(c.pick)}${parent}${tags}`)
    }
    line(`commit${own}${c.message === undefined ? "" : ` msg: ${quoted(c.message)}`}${kind}${tags}`)
  }
  after(undefined, 0)
  after(main, 0)
  for (const c of m.commits) {
    if (!made.has(c.branch)) make(byId.get(c.branch) ?? { id: c.branch }, current)
    go(c.branch)
    commit(c)
    const n = (count.get(c.branch) ?? 0) + 1
    count.set(c.branch, n)
    after(c.branch, n)
  }
  for (const b of m.branches) if (!made.has(b.id)) make(b, current)
}

/** Leaves out where a branch starts when it is after all its parent's commits before its own first: the default. */
const settle = ({ model }: F.Reading): void => {
  delete model["current"]
  const commits = F.partsOf(model, "commits")
  for (const b of F.partsOf(model, "branches")) {
    const own = Array.findFirstIndex(commits, (c) => c["branch"] === b["id"])
    const upTo = Option.getOrElse(own, () => commits.length)
    if (b["at"] === Array.countBy(commits, (c, i) => c["branch"] === b["from"] && i < upTo)) delete b["at"]
  }
}

const isModel = /*#__PURE__*/ Schema.is(Model)
export const grammar: K.Form = {
  keyword: "gitGraph",
  header,
  expects: "commit, branch, checkout, switch, merge or cherry-pick",
  lines: K.lines,
  comments: true,
  directed: ["LR", "TB", "BT"],
  statements: [
    /*#__PURE__*/ K.meta("front"),
    {
      line: { re: "(commit|branch|checkout|switch|merge|cherry-pick)(?:\\s+(.*))?" },
      read: ([kind = "", rest = ""], cx) => {
        const words = wordsOf(rest, cx)
        if (words === undefined) return
        if (kind === "branch") readBranch(words, cx)
        else if (kind === "checkout" || kind === "switch") readCheckout(kind, words, cx)
        else readCommit(kind, words, cx)
      },
      write: (out) => (isModel(out.model) ? write(out, out.model) : undefined),
      done: settle
    }
  ],
  config: {
    section: "gitGraph",
    keys: {
      showBranches: "showBranches",
      showCommitLabel: "showCommitLabel",
      parallelCommits: "parallelCommits",
      rotateCommitLabel: { field: "", of: [[false]] },
      // The header's line has read it.
      mainBranchName: {
        read: (m, v) => (isName(v) ? m : undefined),
        write: (m) => {
          const [{ id = "main", name = id } = {}] = F.partsOf(m, "branches")
          return name === "main" ? undefined : name
        }
      },
      mainBranchOrder: {
        read: (m, v) => {
          const [main, ...rest] = F.partsOf(m, "branches")
          return Predicate.isNumber(v) && main ? { ...m, branches: [{ ...main, order: v }, ...rest] } : undefined
        },
        write: (m) => F.partsOf(m, "branches")[0]?.["order"]
      }
    }
  }
}

export const mermaid = /*#__PURE__*/ Mermaid.make(GitGraph, grammar)
