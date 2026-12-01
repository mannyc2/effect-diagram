/**
 * Mermaid's `gitGraph` text as a git graph, and a graph back as Mermaid. Reading takes `gitGraph`, with `LR`, `TB`
 * or `BT` and a colon after it for a direction, a `title` line, and the steps `commit`, `branch`, `checkout` or
 * `switch`, `merge` and `cherry-pick` with their `id:`, `msg:`, `tag:`, `type:`, `order:` and `parent:`. The
 * config's `gitGraph` section gives `mainBranchName`, `mainBranchOrder`, `showBranches`, `showCommitLabel`,
 * `rotateCommitLabel` and `parallelCommits`. The steps are replayed as Mermaid does, and one it refuses, such as
 * checking out a branch that doesn't exist, is refused at its line. `accTitle` and `accDescr` are read and left out.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/git/parser.ts, src/diagrams/git/db.ts), Copyright (c) 2026
 * kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Option, Result, Schema } from "effect"
import * as Problem from "../model/Problem.ts"
import * as Reader from "../internal/model/Reader.ts"
import { type Branch, type Checkout, type CherryPick, type Commit, type Direction, type Kind, type Merge, type Model, type Op, resolve, type as gitGraph } from "../types/GitGraph.ts"
import * as T from "../internal/mermaid/Tokenizer.ts"
import { LANGIUM_TITLE, detect, read as readSource, titled } from "./Source.ts"
import * as ConfigSection from "./ConfigSection.ts"
import * as Grammar from "./Grammar.ts"

const enum K {
  cherryPick,
  gitGraphColon,
  highlight,
  gitGraph,
  checkout,
  reverse,
  parent,
  commit,
  normal,
  branch,
  order,
  switch,
  type,
  merge,
  msg,
  tag,
  id,
  lr,
  tb,
  bt,
  colon,
  accDescr,
  accTitle,
  title,
  int,
  string,
  newline,
  whitespace,
  yaml,
  directive,
  comment,
  reference
}

const REFERENCE: T.TokenType = { name: "REFERENCE", pattern: /\w([-./\w]*[-\w])?/y }
const NAME = [REFERENCE]

/** A keyword that is the start of a longer name is part of that name: `commits` is a branch. */
const word = (name: string): T.TokenType => ({ name, pattern: name, longer: NAME })

const TOKENS: ReadonlyArray<T.TokenType> = [
  word("cherry-pick"),
  { name: "gitGraph:", pattern: "gitGraph:" },
  word("HIGHLIGHT"),
  { ...T.keyword("gitGraph"), longer: NAME },
  word("checkout"),
  word("REVERSE"),
  { name: "parent:", pattern: "parent:" },
  word("commit"),
  word("NORMAL"),
  word("branch"),
  { name: "order:", pattern: "order:" },
  word("switch"),
  { name: "type:", pattern: "type:" },
  word("merge"),
  { name: "msg:", pattern: "msg:" },
  { name: "tag:", pattern: "tag:" },
  { name: "id:", pattern: "id:" },
  word("LR"),
  word("TB"),
  word("BT"),
  { name: ":", pattern: ":" },
  { ...T.ACC_DESCR, opener: /[\t ]*accDescr\s*{/y },
  T.ACC_TITLE,
  T.titleBefore(String.raw`[-./\w]*[-\w]`),
  { name: "INT", pattern: /0|[1-9][0-9]*(?!\.)/y },
  T.STRING,
  T.NEWLINE,
  T.WHITESPACE,
  T.YAML,
  T.DIRECTIVE,
  T.SINGLE_LINE_COMMENT,
  REFERENCE
]

/** The git graph's section of the config. */
const GITGRAPH = /* @__PURE__ */ ConfigSection.make("gitGraph", {
  mainBranchName: Schema.String,
  mainBranchOrder: Schema.Finite,
  showBranches: Schema.Boolean,
  showCommitLabel: Schema.Boolean,
  rotateCommitLabel: Schema.Boolean,
  parallelCommits: Schema.Boolean
})

const KEYWORDS = new Set(["cherry-pick", "HIGHLIGHT", "gitGraph", "checkout", "REVERSE", "commit", "NORMAL", "branch", "switch", "merge", "LR", "TB", "BT", "title", "accTitle", "accDescr"])

/**
 * Mermaid's `gitGraph`, read into the git graph's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: gitGraph,
  keywords: [["gitGraph", /^\s*gitGraph/]],
  decode: (text) => {
    const source = readSource(text)
    const offsets: Array<number> = []
    if (!Option.exists(detect(text), (found) => found.type === "gitGraph")) {
      return Reader.fail(Problem.make({
        code: "gitgraph-syntax",
        what: "The text doesn't start with `gitGraph`",
        why: Reader.UNREAD,
        fix: "Write `gitGraph` on the first line, after any front matter",
        at: Problem.atOffset(source.original, 0)
      }))
    }
    const parsed = T.stopped(source, "gitgraph-syntax", "Write each step on a line of its own, such as `commit id: \"A\"`, after a line that says `gitGraph`", (src) => {
      const tokens = T.tokenize(src, TOKENS, T.OUTLINE)
      if (Result.isFailure(tokens)) return Result.fail(tokens.failure)
      const r = new T.Cursor(tokens.success, TOKENS, T.OUTLINE)
      const ops: Array<Op> = []
      let direction: Direction = "LR"
      let title = ""
      const endOfLine = (): void => {
        if (r.kind === -1) return
        if (r.kind !== K.newline) {
          r.fail("a line break or the end of input")
          return
        }
        while (r.kind === K.newline) r.i++
      }
      const name = (): string => {
        if (r.kind === K.reference) return r.take()
        if (r.kind === K.string) return T.stringValue(r.take())
        r.fail("a branch name")
        return ""
      }
      const string = (): string => T.stringValue(r.expect(K.string))
      const typeOf = (): Kind => {
        const text = r.take()
        return text === "REVERSE" ? "reverse" : text === "HIGHLIGHT" ? "highlight" : "normal"
      }
      const commitType = (): Kind => {
        if (r.kind !== K.normal && r.kind !== K.reverse && r.kind !== K.highlight) {
          r.fail("NORMAL, REVERSE, or HIGHLIGHT")
          return "normal"
        }
        return typeOf()
      }
      while (r.kind === K.newline) r.i++
      if (!r.accept(K.gitGraphColon)) {
        r.expect(K.gitGraph)
        const next = r.kinds[r.i + 1]
        if ((r.kind === K.lr || r.kind === K.tb || r.kind === K.bt) && next === K.colon) {
          direction = r.kind === K.lr ? "LR" : r.kind === K.tb ? "TB" : "BT"
          r.i += 2
        } else r.accept(K.colon)
      }
      while (r.kind !== -1) {
        switch (r.kind) {
          case K.newline:
            r.i++
            break
          case K.accDescr:
          case K.accTitle:
            r.take()
            endOfLine()
            break
          case K.title:
            title = T.titleValue(r.take())
            endOfLine()
            break
          case K.commit: {
            offsets.push(r.start())
            r.i++
            let id: string | undefined
            let message = ""
            let type: Kind | undefined
            const tags: Array<string> = []
            for (;;) {
              if (r.accept(K.id)) id = string()
              else if (r.accept(K.tag)) tags.push(string())
              else if (r.accept(K.type)) type = commitType()
              else if (r.accept(K.msg) || r.kinds[r.i] === K.string) message = string()
              else break
            }
            endOfLine()
            const op: Commit = { op: "commit", ...(id === undefined ? {} : { id }), message, ...(type === undefined ? {} : { kind: type }), tags }
            ops.push(op)
            break
          }
          case K.branch: {
            offsets.push(r.start())
            r.i++
            const branch = name()
            const op: Branch = { op: "branch", name: branch, ...(r.accept(K.order) ? { order: parseInt(r.expect(K.int)) } : {}) }
            endOfLine()
            ops.push(op)
            break
          }
          case K.merge: {
            offsets.push(r.start())
            r.i++
            const branch = name()
            let id: string | undefined
            let type: Kind | undefined
            const tags: Array<string> = []
            for (;;) {
              if (r.accept(K.id)) id = string()
              else if (r.accept(K.tag)) tags.push(string())
              else if (r.accept(K.type)) type = commitType()
              else break
            }
            endOfLine()
            const op: Merge = { op: "merge", branch, ...(id === undefined ? {} : { id }), ...(type === undefined ? {} : { kind: type }), tags }
            ops.push(op)
            break
          }
          case K.checkout:
          case K.switch: {
            offsets.push(r.start())
            r.i++
            const op: Checkout = { op: "checkout", branch: name() }
            endOfLine()
            ops.push(op)
            break
          }
          case K.cherryPick: {
            offsets.push(r.start())
            r.i++
            let id = ""
            let parent: string | undefined
            const tags: Array<string> = []
            for (;;) {
              if (r.accept(K.id)) id = string()
              else if (r.accept(K.tag)) tags.push(string())
              else if (r.accept(K.parent)) parent = string()
              else break
            }
            endOfLine()
            const op: CherryPick = { op: "cherryPick", id, ...(parent === undefined ? {} : { parent }), tags }
            ops.push(op)
            break
          }
          default:
            r.fail("a statement, a title, or a line break")
        }
      }
      if (r.error !== undefined) return Result.fail(r.error)
      const config = GITGRAPH(source.config)
      return Result.succeed<Model>({
        title: title || source.title || "",
        direction,
        mainBranchName: config.mainBranchName ?? "main",
        mainBranchOrder: config.mainBranchOrder ?? 0,
        showBranches: config.showBranches ?? true,
        showCommitLabel: config.showCommitLabel ?? true,
        rotateCommitLabel: config.rotateCommitLabel ?? true,
        parallelCommits: config.parallelCommits ?? false,
        ops
      })
    })
    if (Result.isFailure(parsed)) return parsed
    const failure = resolve(parsed.success).failure
    if (failure === undefined) return parsed
    return Reader.fail(Problem.make({ code: failure.code, what: failure.what, why: failure.why, fix: failure.fix, at: Problem.atOffset(source.original, offsets[failure.op] ?? 0) }))
  },
  encode: Reader.always((model) => {
    const quote = (value: string): string => `"${value.replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/\n/g, "\\n")}"`
    const branch = (value: string): string => (/^\w([-./\w]*[-\w])?$/.test(value) && !KEYWORDS.has(value) ? value : quote(value))
    const config = [
      model.mainBranchName === "main" ? "" : `    mainBranchName: ${quote(model.mainBranchName)}`,
      model.mainBranchOrder === 0 ? "" : `    mainBranchOrder: ${model.mainBranchOrder}`,
      model.showBranches ? "" : "    showBranches: false",
      model.showCommitLabel ? "" : "    showCommitLabel: false",
      model.rotateCommitLabel ? "" : "    rotateCommitLabel: false",
      model.parallelCommits ? "    parallelCommits: true" : ""
    ].filter((line) => line !== "")
    const title = titled(model.title, LANGIUM_TITLE, config.length === 0 ? [] : ["config:", "  gitGraph:", ...config])
    const lines = [...title.front, model.direction === "LR" ? "gitGraph" : `gitGraph ${model.direction}:`]
    if (title.line !== undefined) lines.push(`  title ${title.line}`)
    const kind = (value: Kind | undefined): string => (value === undefined ? "" : ` type: ${value.toUpperCase()}`)
    const tags = (list: ReadonlyArray<string>): string => list.map((tag) => ` tag: ${quote(tag)}`).join("")
    for (const op of model.ops) {
      switch (op.op) {
        case "commit":
          lines.push(`  commit${op.id === undefined ? "" : ` id: ${quote(op.id)}`}${op.message === "" ? "" : ` msg: ${quote(op.message)}`}${kind(op.kind)}${tags(op.tags)}`)
          break
        case "branch":
          lines.push(`  branch ${branch(op.name)}${op.order === undefined ? "" : ` order: ${op.order}`}`)
          break
        case "checkout":
          lines.push(`  checkout ${branch(op.branch)}`)
          break
        case "merge":
          lines.push(`  merge ${branch(op.branch)}${op.id === undefined ? "" : ` id: ${quote(op.id)}`}${kind(op.kind)}${tags(op.tags)}`)
          break
        case "cherryPick":
          lines.push(`  cherry-pick id: ${quote(op.id)}${op.parent === undefined ? "" : ` parent: ${quote(op.parent)}`}${tags(op.tags)}`)
          break
      }
    }
    return `${lines.join("\n")}\n`
  })
})
