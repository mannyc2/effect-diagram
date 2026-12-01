/**
 * A git graph: the steps that make a history, in order, as Mermaid's `gitGraph` writes them. Each step is a
 * commit on the current branch, a new branch, a checkout of another, a merge of one into the current one, or a
 * cherry-pick of a commit onto it. `resolve` replays the steps into commits with their parents and branches,
 * which is what is drawn: one lane to a branch, a dot to a commit, a line from each commit to its parents.
 *
 * A commit's marks are named by its id (`commit:<id>`, `commit:<id>:label`), a line by its two commits
 * (`edge:<parent>><commit>`), a lane by its branch (`lane:<branch>`) and a tag by its words. A commit with no id is
 * named by the id Mermaid makes for it from how many commits came before, which its label shows, so it alone is
 * named by its place.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/git/db.ts, src/diagrams/git/render.ts), Copyright (c) 2026
 * kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Option, Schema } from "effect"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Entities from "../internal/text/Entities.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import type { Mark, Of, Picture, Segment, Words } from "../model/Mark.ts"
import { r } from "../model/Mark.ts"
import * as Paint from "../picture/Paint.ts"
import * as Parts from "../internal/picture/Parts.ts"
import * as Frame from "../internal/kit/Frame.ts"
import * as Text from "../internal/kit/Text.ts"
import * as Problem from "../model/Problem.ts"
import * as Type from "../draw/Type.ts"
import * as Forming from "../internal/draw/Forming.ts"

export { Sized as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const Kind = Schema.Literals(["normal", "reverse", "highlight"])
  const Tags = Schema.Array(Schema.String.annotate(Part.named("tag", { key: "value" }))).annotate({ description: "Labels drawn on the commit, such as v1.0.0" })
  const Commit = Schema.Struct({
    op: Schema.Literal("commit"),
    id: Schema.optionalKey(Schema.String.annotate({ description: "What the commit is called. Numbered when empty or left out" })),
    message: Schema.String.annotate({ description: "A note kept with the commit, shown when a reader points at it. Empty for none" }),
    kind: Schema.optionalKey(Kind.annotate({ description: "How the commit is drawn: normal, reverse or highlight" })),
    tags: Tags
  }).annotate({ ...Part.named("commit", { steps: true }), title: "Commit", description: "A commit on the current branch" })
  const Branch = Schema.Struct({
    op: Schema.Literal("branch"),
    name: Schema.String.annotate({ description: "The new branch's name. It is checked out at once" }),
    order: Schema.optionalKey(Schema.Int.annotate({ description: "Where the branch's lane falls among the others, lowest first. 0 when left out" }))
  }).annotate({ ...Part.named("branch"), title: "Branch", description: "A new branch from the current commit, which becomes the current branch" })
  const Checkout = Schema.Struct({
    op: Schema.Literal("checkout"),
    branch: Schema.String.annotate({ description: "The branch to go back to, which must exist" })
  }).annotate({ ...Part.named("checkout"), title: "Checkout", description: "Makes another branch the current one" })
  const Merge = Schema.Struct({
    op: Schema.Literal("merge"),
    branch: Schema.String.annotate({ description: "The branch merged into the current one" }),
    id: Schema.optionalKey(Schema.String.annotate({ description: "What the merge commit is called. Numbered, and its id not drawn, when left out" })),
    kind: Schema.optionalKey(Kind.annotate({ description: "How the merge is drawn, in place of a merge's own mark" })),
    tags: Tags
  }).annotate({ ...Part.named("merge"), title: "Merge", description: "Merges a branch into the current one, with a commit that has both as parents" })
  const CherryPick = Schema.Struct({
    op: Schema.Literal("cherryPick"),
    id: Schema.String.annotate({ description: "The id of the commit copied onto the current branch" }),
    parent: Schema.optionalKey(Schema.String.annotate({ description: "For a merge commit, the id of the parent the copy is made against" })),
    tags: Schema.Array(Schema.String.annotate(Part.named("tag", { key: "value" }))).annotate({ description: "Labels for the copy. When empty it is labelled cherry-pick:<id>" })
  }).annotate({ ...Part.named("cherry-pick"), title: "CherryPick", description: "Copies a commit from another branch onto the current one" })
  const Op = Schema.Union([Commit, Branch, Checkout, Merge, CherryPick]).annotate({ title: "Op", description: "One step of the history" })
  return Schema.Struct({
    title: Schema.String.annotate({ description: "The graph's name. Empty for none" }),
    direction: Schema.Literals(["LR", "TB", "BT"]).annotate({ description: "Left to right, top to bottom, or bottom to top" }),
    mainBranchName: Schema.String.annotate({ description: "What the first branch is called. main by default" }),
    mainBranchOrder: Schema.Finite.annotate({ description: "Where the first branch's lane falls among the others. 0 by default" }),
    showBranches: Schema.Boolean.annotate({ description: "Whether each lane has its branch's name" }),
    showCommitLabel: Schema.Boolean.annotate({ description: "Whether each commit has its id written beside it" }),
    rotateCommitLabel: Schema.Boolean.annotate({ description: "Whether commit ids are written at an angle, which takes less room" }),
    parallelCommits: Schema.Boolean.annotate({ description: "Whether commits on different branches share a position along the lanes instead of taking turns" }),
    ops: Schema.Array(Op).annotate({ description: "The steps of the history, in order" })
  }).annotate({ title: "GitGraph", description: "A git history: commits, branches, merges and cherry-picks" })
})()
export type Model = typeof Model.Type

/**
 * How a commit is drawn: normal, reverse or highlight.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Kind = NonNullable<Commit["kind"]>

/**
 * A commit on the current branch, with its id, its message, how it's drawn and its tags.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Commit = Extract<Op, { op: "commit" }>

/**
 * A new branch from the current commit, which becomes the current branch, with where its lane falls.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Branch = Extract<Op, { op: "branch" }>

/**
 * Makes another branch the current one.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Checkout = Extract<Op, { op: "checkout" }>

/**
 * Merges a branch into the current one, with a commit that has both as parents.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Merge = Extract<Op, { op: "merge" }>

/**
 * Copies a commit from another branch onto the current one.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type CherryPick = Extract<Op, { op: "cherryPick" }>

/**
 * One step of the history: a commit, a branch, a checkout, a merge or a cherry-pick.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Op = Model["ops"][number]

/**
 * The way the lanes run: LR left to right, TB top to bottom, or BT bottom to top.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Direction = Model["direction"]

type Step =
  | Readonly<{ op: "commit"; id?: string; message?: string; kind?: Kind; tags?: ReadonlyArray<string> }>
  | Readonly<{ op: "branch"; name: string; order?: number }>
  | Readonly<{ op: "checkout"; branch: string }>
  | Readonly<{ op: "merge"; branch: string; id?: string; kind?: Kind; tags?: ReadonlyArray<string> }>
  | Readonly<{ op: "cherryPick"; id: string; parent?: string; tags?: ReadonlyArray<string> }>

type Spec = Readonly<Partial<Omit<Model, "ops">> & { ops: ReadonlyArray<Step> }>

/**
 * A history from its steps, with the defaults Mermaid has: left to right, a branch called main, labels shown.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = (spec: Spec): Model => ({
  title: spec.title ?? "",
  direction: spec.direction ?? "LR",
  mainBranchName: spec.mainBranchName ?? "main",
  mainBranchOrder: spec.mainBranchOrder ?? 0,
  showBranches: spec.showBranches ?? true,
  showCommitLabel: spec.showCommitLabel ?? true,
  rotateCommitLabel: spec.rotateCommitLabel ?? true,
  parallelCommits: spec.parallelCommits ?? false,
  ops: spec.ops.map((op): Op => {
    switch (op.op) {
      case "commit":
        return { op: "commit", ...(op.id === undefined ? {} : { id: op.id }), message: op.message ?? "", ...(op.kind === undefined ? {} : { kind: op.kind }), tags: op.tags ?? [] }
      case "branch":
        return { op: "branch", name: op.name, ...(op.order === undefined ? {} : { order: op.order }) }
      case "checkout":
        return { op: "checkout", branch: op.branch }
      case "merge":
        return { op: "merge", branch: op.branch, ...(op.id === undefined ? {} : { id: op.id }), ...(op.kind === undefined ? {} : { kind: op.kind }), tags: op.tags ?? [] }
      case "cherryPick":
        return { op: "cherryPick", id: op.id, ...(op.parent === undefined ? {} : { parent: op.parent }), tags: op.tags ?? [] }
    }
  })
})

// ------------------------------------------------------------------------------------------------ replay

/**
 * Mermaid's numbers for how a commit is drawn.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const NORMAL = 0
/**
 * Mermaid's number for a commit drawn reversed.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const REVERSE = 1
/**
 * Mermaid's number for a commit drawn highlighted.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const HIGHLIGHT = 2
/**
 * Mermaid's number for a merge's commit.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const MERGE = 3
/**
 * Mermaid's number for a commit copied from another branch.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const CHERRY_PICK = 4

const KIND_CODE: Record<Kind, number> = { normal: NORMAL, reverse: REVERSE, highlight: HIGHLIGHT }

/**
 * What `resolve` gives: the commits in the order made, the branches in the order their lanes are drawn, why a step
 * couldn't be made, and the warnings.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Resolved = Readonly<{
  /** The commits in the order made. */
  commits: ReadonlyArray<Placed>
  /** The branches in the order their lanes are drawn. */
  lanes: ReadonlyArray<Lane>
  failure?: Failure
  warnings: ReadonlyArray<Warning>
}>

/**
 * A commit as the history placed it: its id, message, how it's drawn, tags, parents and branch, and the step that
 * made it.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Placed = Readonly<{
  id: string
  message: string
  seq: number
  /** 0 normal, 1 reverse, 2 highlight, 3 merge, 4 cherry-pick. */
  type: number
  tags: ReadonlyArray<string>
  parents: ReadonlyArray<string>
  branch: string
  /** How a merge was asked to be drawn. */
  customType?: number
  customId?: boolean
  /** The step that made it. */
  op: number
}>

/**
 * A branch's lane: its name and the step that made the branch.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Lane = Readonly<{ name: string; /** The step that made the branch, or -1 for the main one. */ op: number }>

/**
 * Why a step of the history can't be made, at that step, with its fix.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Failure = Readonly<{ op: number; code: string; what: string; why: string; fix: string; change?: Problem.Problem["change"] }>

/**
 * Something about a step of the history the graph can be drawn with, at that step, with its fix.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Warning = Readonly<{ op: number; code: string; what: string; why: string; fix: string }>

const SALT = 0x9e3779b1

/**
 * Replays the steps. Where one can't be made, the commits so far are kept and `failure` says why.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const resolve = (model: Model): Resolved => {
  const commits = new Map<string, Placed>()
  const branches = new Map<string, string | null>([[model.mainBranchName, null]])
  const orders = new Map<string, Readonly<{ order: number | undefined; op: number }>>([[model.mainBranchName, { order: model.mainBranchOrder, op: -1 }]])
  const warnings: Array<Warning> = []
  let current = model.mainBranchName
  let seq = 0
  let at = 0

  const nextId = (): string => {
    for (let salt = seq + 1; ; salt += SALT) {
      const id = `${seq}-${(Math.imul(salt, SALT) >>> 0).toString(16).padStart(8, "0").slice(0, 7)}`
      if (!commits.has(id)) return id
    }
  }
  const fail = (code: string, what: string, why: string, fix: string, change?: Problem.Problem["change"]): Failure => ({
    op: at,
    code,
    what,
    why,
    fix,
    ...(change === undefined ? {} : { change })
  })
  const stop = (code: string, what: string, why: string, fix: string, change?: Problem.Problem["change"]): Resolved =>
    finish(commits, orders, warnings, fail(code, what, why, fix, change))
  const add = (commit: Placed): void => {
    commits.set(commit.id, commit)
    branches.set(current, commit.id)
  }
  /** The last commit on a branch: none while the branch has no commit, or where no branch has the name. */
  const last = (branch: string): Placed | undefined => {
    const id = branches.get(branch)
    return id === null || id === undefined ? undefined : commits.get(id)
  }
  const checkout = (branch: string): Failure | undefined => {
    if (!branches.has(branch)) {
      const near = Problem.closest(branch, [...branches.keys()])
      return fail(
        "gitgraph-checkout",
        `The step checks out the branch "${branch}", which doesn't exist yet`,
        `Only the branches made so far can be checked out, and these are ${Problem.quoted([...branches.keys()])}`,
        Option.match(near, { onNone: () => `Make it first with \`branch ${branch}\``, onSome: (name) => `Check out "${name}", or make "${branch}" first with \`branch ${branch}\`` }),
        Option.match(near, { onNone: () => undefined, onSome: (name) => Problem.set(`ops[${at}].branch`, name) })
      )
    }
    current = branch
    return undefined
  }

  for (let index = 0; index < model.ops.length; index++) {
    const op = model.ops[index]
    if (op === undefined) continue
    at = index
    const tip = last(current)
    switch (op.op) {
      case "commit": {
        const id = op.id === undefined || op.id === "" ? nextId() : op.id
        const commit: Placed = {
          id,
          message: op.message,
          seq: seq++,
          type: op.kind === undefined ? NORMAL : KIND_CODE[op.kind],
          tags: [...op.tags],
          parents: tip === undefined ? [] : [tip.id],
          branch: current,
          op: index
        }
        if (commits.has(commit.id)) {
          warnings.push({ op: index, code: "gitgraph-duplicate-id", what: `Another commit is already called "${commit.id}"`, why: "The later commit replaces the earlier one in the drawing, and a merge or cherry-pick by that id means the later", fix: "Give the commit an id of its own, or leave the id out" })
        }
        add(commit)
        break
      }
      case "branch": {
        if (branches.has(op.name)) {
          return stop(
            "gitgraph-branch-exists",
            `The step makes the branch "${op.name}", which already exists`,
            "A branch is made once, and then checked out to go back to it",
            `Use a new name, or write \`checkout ${op.name}\` to go back to it`
          )
        }
        branches.set(op.name, tip !== undefined ? tip.id : null)
        orders.set(op.name, { order: op.order ?? 0, op: index })
        const failed = checkout(op.name)
        if (failed !== undefined) return finish(commits, orders, warnings, failed)
        break
      }
      case "checkout": {
        const failed = checkout(op.branch)
        if (failed !== undefined) return finish(commits, orders, warnings, failed)
        break
      }
      case "merge": {
        const other = op.branch
        const currentCommit = tip
        const otherCommit = last(other)
        const into = `into "${current}"`
        if (currentCommit !== undefined && currentCommit.branch === other) {
          return stop("gitgraph-merge", `The step merges "${other}" ${into}, and the last commit on "${current}" is on "${other}"`, "A branch can't be merged into itself", `Check out the branch to merge into first, with \`checkout <branch>\``)
        }
        if (current === other) return stop("gitgraph-merge", `The step merges the branch "${other}" into itself`, "A branch can't be merged into itself", "Check out another branch first, then merge")
        if (currentCommit === undefined) return stop("gitgraph-merge", `The step merges "${other}" ${into}, and "${current}" has no commits`, "There is nothing to merge into", `Make a commit on "${current}" first`)
        if (!branches.has(other)) {
          const near = Problem.closest(other, [...branches.keys()])
          return stop(
            "gitgraph-merge",
            `The step merges the branch "${other}", which doesn't exist`,
            `Only the branches made so far can be merged, and these are ${Problem.quoted([...branches.keys()])}`,
            Option.match(near, { onNone: () => "Merge a branch that exists", onSome: (name) => `Merge "${name}"` }),
            Option.match(near, { onNone: () => undefined, onSome: (name) => Problem.set(`ops[${at}].branch`, name) })
          )
        }
        if (otherCommit === undefined) return stop("gitgraph-merge", `The step merges "${other}", which has no commits`, "There is nothing to merge", `Make a commit on "${other}" first`)
        if (currentCommit === otherCommit) return stop("gitgraph-merge", `The step merges "${other}" ${into}, and both have the same last commit`, "There is nothing to merge", "Make a commit on one of them first")
        if (op.id !== undefined && commits.has(op.id)) {
          return stop("gitgraph-merge", `The step merges with the id "${op.id}", which another commit has`, "Every commit has an id of its own", "Use a different id, or leave it out", Problem.remove(`ops[${at}].id`))
        }
        add({
          id: op.id || nextId(),
          message: `merged branch ${other} into ${current}`,
          seq: seq++,
          parents: [currentCommit.id, otherCommit.id],
          branch: current,
          type: MERGE,
          ...(op.kind === undefined ? {} : { customType: KIND_CODE[op.kind] }),
          customId: op.id !== undefined && op.id !== "",
          tags: [...op.tags],
          op: index
        })
        break
      }
      case "cherryPick": {
        const picked = commits.get(op.id)
        if (picked === undefined) {
          const near = Problem.closest(op.id, [...commits.keys()])
          return stop(
            "gitgraph-cherry-pick",
            `The step cherry-picks "${op.id}", which isn't a commit made so far`,
            "A cherry-pick copies a commit that exists, by its id",
            Option.match(near, { onNone: () => "Give the id of an earlier commit", onSome: (name) => `Use "${name}"` }),
            Option.match(near, { onNone: () => undefined, onSome: (name) => Problem.set(`ops[${at}].id`, name) })
          )
        }
        // An empty parent is none, as Mermaid reads it.
        const parent = op.parent === "" ? undefined : op.parent
        if (parent !== undefined && !picked.parents.includes(parent)) {
          // One that names no commit is changed to the nearest of the picked commit's parents. One that names a
          // commit names something, so it is left for the writer to say which parent they meant.
          const near = commits.has(parent) ? Option.none() : Problem.closest(parent, picked.parents)
          return stop(
            "gitgraph-cherry-pick",
            `The step names "${op.parent}" as the parent of "${picked.id}", and it isn't one`,
            `The parents of "${picked.id}" are ${Problem.quoted(picked.parents)}`,
            Option.match(near, { onNone: () => "Name one of its parents, or leave `parent` out", onSome: (name) => `Use "${name}"` }),
            Option.match(near, { onNone: () => undefined, onSome: (name) => Problem.set(`ops[${at}].parent`, name) })
          )
        }
        if (picked.type === MERGE && parent === undefined) {
          return stop("gitgraph-cherry-pick", `The step cherry-picks the merge commit "${picked.id}" without saying which parent`, "A merge has two parents, and a cherry-pick copies the changes against one of them", `Add \`parent\`, one of ${Problem.quoted(picked.parents)}`)
        }
        if (picked.branch === current) {
          return stop("gitgraph-cherry-pick", `The step cherry-picks "${picked.id}", which is already on "${current}"`, "A commit is copied from another branch", "Check out the branch to copy it onto first")
        }
        if (tip === undefined) {
          return stop("gitgraph-cherry-pick", `The step cherry-picks onto "${current}", which has no commits`, "A copy needs a commit to follow", `Make a commit on "${current}" first`)
        }
        add({
          id: nextId(),
          message: `cherry-picked ${picked.message} into ${current}`,
          seq: seq++,
          parents: [tip.id, picked.id],
          branch: current,
          type: CHERRY_PICK,
          tags: op.tags.length > 0 ? op.tags.filter(Boolean) : [`cherry-pick:${picked.id}${picked.type === MERGE ? `|parent:${op.parent}` : ""}`],
          op: index
        })
        break
      }
    }
  }
  return finish(commits, orders, warnings, undefined)
}

const finish = (
  commits: Map<string, Placed>,
  orders: Map<string, Readonly<{ order: number | undefined; op: number }>>,
  warnings: ReadonlyArray<Warning>,
  failure: Failure | undefined
): Resolved => {
  // A branch made without an order sorts by creation among those of order zero, as in Mermaid.
  const lanes = [...orders]
    .map(([name, { order, op }], i) => ({ name, op, order: order ?? parseFloat(`0.${i}`) }))
    .sort((a, b) => a.order - b.order)
    .map(({ name, op }): Lane => ({ name, op }))
  return {
    commits: [...commits.values()].sort((a, b) => a.seq - b.seq),
    lanes,
    warnings,
    ...(failure === undefined ? {} : { failure })
  }
}

// ------------------------------------------------------------------------------------------------ check

const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const found: Array<Problem.Problem> = []
  const resolved = resolve(model)
  if (model.ops.length === 0 || (resolved.commits.length === 0 && resolved.failure === undefined)) {
    found.push(Problem.make({
      code: "gitgraph-empty",
      severity: "warning",
      path: "ops",
      what: "The history has no commits",
      why: "There is nothing to draw but the branch lanes",
      fix: "Add commit steps"
    }))
  }
  if (resolved.failure !== undefined) {
    const { op, code, what, why, fix, change } = resolved.failure
    found.push(Problem.make({ code, path: `ops[${op}]`, what, why, fix, ...(change === undefined ? {} : { change }) }))
  }
  for (const { op, code, what, why, fix } of resolved.warnings) found.push(Problem.make({ code, severity: "warning", path: `ops[${op}].id`, what, why, fix }))
  model.ops.forEach((op, index) => {
    if (op.op === "branch" && op.order !== undefined && !Number.isInteger(op.order)) {
      found.push(Problem.make({
        code: "gitgraph-order",
        path: `ops[${index}].order`,
        what: `The branch "${op.name}" has the order ${op.order}, which isn't a whole number`,
        why: "Mermaid reads an order as a whole number",
        fix: "Use a whole number, such as 1",
        change: Problem.set(`ops[${index}].order`, Math.round(op.order))
      }))
    }
  })
  return found
}

// ------------------------------------------------------------------------------------------------ draw

const DOT = 7
const STEP = 44
const LANE = 44
const CURVE = 36
const GAP = 8
const LABEL_GAP = 20
const TAIL = 20
const NOTCH = 7
const TAG_GAP = 6
const HALF = Math.SQRT1_2

type View = {
  commit: Placed
  index: number
  lane: number
  m: number
  label: Words | undefined
  tags: Array<Words>
  /** Each tag's name in its marks' ids. */
  keys: ReadonlyArray<string>
  /** Each tag's path in its commit's step: its place among the tags written, or `id` for the tag Mermaid makes for a cherry-pick written with none. */
  places: ReadonlyArray<Of>
  lead: number
  half: number
  tagHalf: number
}

const tagWidth = (tag: Words): number => NOTCH + 4 + tag.width + 6

type Laid = Readonly<{ marks: ReadonlyArray<Mark>; width: number; height: number }>

const roundSegment = (segment: Segment): Segment => {
  switch (segment[0]) {
    case "Z":
      return segment
    case "M":
    case "L":
      return [segment[0], r(segment[1]), r(segment[2])]
    case "C":
      return ["C", r(segment[1]), r(segment[2]), r(segment[3]), r(segment[4]), r(segment[5]), r(segment[6])]
  }
}

const drawGitConnectors = (
  views: ReadonlyArray<View>,
  byId: ReadonlyMap<string, View>,
  parallelCommits: boolean,
  laneCount: number,
  crossAt: (lane: number) => number,
  lo: ReadonlyArray<number>,
  hi: ReadonlyArray<number>,
  move: (m: number, c: number) => Segment,
  line: (m: number, c: number) => Segment,
  curve: (m1: number, c1: number, m2: number, c2: number, m3: number, c3: number) => Segment
): ReadonlyArray<Mark> => {
  const marks: Array<Mark> = []
  const taken: Array<Array<number>> = Array.from({ length: laneCount }, () => [])
  for (const view of views) taken[view.lane]?.push(view.m)
  if (parallelCommits) for (const list of taken) list.sort((a, b) => a - b)
  const busy = (lane: number, from: number, to: number): boolean => {
    const list = taken[lane] ?? []
    let low = 0
    let high = list.length
    while (low < high) {
      const mid = (low + high) >> 1
      if ((list[mid] ?? 0) <= from) low = mid + 1
      else high = mid
    }
    return low < list.length && (list[low] ?? 0) < to
  }
  for (const view of views) {
    const { commit } = view
    const c2 = crossAt(view.lane)
    const m2 = view.m
    commit.parents.forEach((parentId, j) => {
      const parent = byId.get(parentId)
      if (parent === undefined || parent === view) return
      const c1 = crossAt(parent.lane)
      const m1 = parent.m
      const merged = j > 0 && commit.type === MERGE
      const picked = j > 0 && !merged
      let segments: Array<Segment>
      if (parent.lane === view.lane) segments = [move(m1, c1), line(m2, c2)]
      else {
        segments = [move(m1, c1)]
        if (m2 <= m1) {
          const mid = (m1 + m2) / 2
          segments.push(curve(mid, c1, mid, c2, m2, c2))
        } else if (!merged && !busy(view.lane, m1, m2)) {
          const s = Math.min(CURVE, m2 - m1)
          segments.push(curve(m1 + s / 2, c1, m1 + s / 2, c2, m1 + s, c2), line(m2, c2))
        } else {
          const to = parent.lane < view.lane && m2 - view.lead > m1 ? m2 - view.lead : m2
          let s = Math.min(CURVE, to - m1)
          let along = c1
          if (!merged || busy(parent.lane, m1, m2)) {
            along = c1 > c2 ? c2 + (hi[view.lane] ?? DOT) + GAP / 2 : c2 - (lo[view.lane] ?? DOT) - GAP / 2
            s = Math.min(CURVE, (to - m1) / 2)
            segments.push(curve(m1 + s / 2, c1, m1 + s / 2, along, m1 + s, along))
          }
          segments.push(line(to - s, along), curve(to - s / 2, along, to - s / 2, c2, to, c2))
          if (to < m2) segments.push(line(m2, c2))
        }
      }
      marks.push({
        id: `edge:${Parts.escaped(parentId)}>${Parts.escaped(commit.id)}`,
        role: merged ? "merge-edge" : picked ? "pick-edge" : "edge",
        // A line from the commit before on the branch is there for the steps' order; a merge's or a cherry-pick's
        // other line is its step's, which names the branch or the commit it comes from.
        of: j === 0 ? ["ops"] : ["ops", commit.op],
        shape: { type: "path", segments: segments.map(roundSegment) },
        stroke: Paint.series(merged ? parent.lane : view.lane),
        strokeWidth: 2,
        ...(picked ? { dash: "dashed" as const } : {})
      })
    })
  }
  return marks
}

const drawGitCommits = (
  views: ReadonlyArray<View>,
  vertical: boolean,
  flip: boolean,
  rotate: boolean,
  px: (m: number, c: number) => number,
  py: (m: number, c: number) => number,
  crossAt: (lane: number) => number,
  grow: (x0: number, y0: number, x1: number, y1: number) => void
): ReadonlyArray<Mark> => {
  const marks: Array<Mark> = []
  for (const view of views) {
    const { commit, label, tags, keys, places } = view
    const x = px(view.m, crossAt(view.lane))
    const y = py(view.m, crossAt(view.lane))
    const type = commit.customType ?? commit.type
    const color = Paint.series(view.lane)
    const of: Of = ["ops", commit.op]
    grow(x - DOT - 1, y - DOT - 1, x + DOT + 1, y + DOT + 1)
    // A commit's message is drawn nowhere, so an icon in it has no drawing, and its words leave the icon out.
    const message = Label.withIcons(commit.message)
    const title = commit.type < MERGE && message !== "" ? Entities.decode(message) : commit.type === MERGE ? Entities.decode(message) : undefined
    const id = `commit:${Parts.escaped(commit.id)}`
    const kind = ["normal", "reverse", "highlight", "merge", "cherry-pick"][type] ?? "normal"
    if (type === HIGHLIGHT) {
      marks.push({ id, role: "commit", of, kind, shape: { type: "box", x: r(x - DOT - 1), y: r(y - DOT - 1), width: 2 * DOT + 2, height: 2 * DOT + 2, radius: 2 }, fill: color, stroke: "none", ...(title === undefined ? {} : { title }) })
    } else if (type === MERGE) {
      marks.push({ id, role: "commit", of, kind, shape: { type: "ellipse", cx: r(x), cy: r(y), rx: DOT - 1, ry: DOT - 1 }, fill: "bg", stroke: color, strokeWidth: 2, ...(title === undefined ? {} : { title }) })
      marks.push({ id: `${id}:core`, role: "commit-core", of, kind, shape: { type: "ellipse", cx: r(x), cy: r(y), rx: 2.5, ry: 2.5 }, fill: color, stroke: "none" })
    } else {
      marks.push({ id, role: "commit", of, kind, shape: { type: "ellipse", cx: r(x), cy: r(y), rx: DOT, ry: DOT }, fill: color, stroke: "none", ...(title === undefined ? {} : { title }) })
      if (type === REVERSE) {
        marks.push({ id: `${id}:mark`, role: "commit-mark", of, shape: { type: "path", segments: [["M", r(x - 3), r(y - 3)], ["L", r(x + 3), r(y + 3)], ["M", r(x - 3), r(y + 3)], ["L", r(x + 3), r(y - 3)]] }, stroke: "bg", strokeWidth: 1.5 })
      } else if (type === CHERRY_PICK) {
        marks.push({ id: `${id}:mark`, role: "commit-mark", of, shape: { type: "path", segments: [["M", r(x - 2.6), r(y + 1)], ["L", r(x + 0.8), r(y - 4.2)], ["L", r(x + 2.6), r(y + 1)]] }, stroke: "bg", strokeWidth: 1 })
        marks.push({ id: `${id}:left`, role: "commit-mark", of, shape: { type: "ellipse", cx: r(x - 2.6), cy: r(y + 2.2), rx: 1.8, ry: 1.8 }, fill: "bg", stroke: "none" })
        marks.push({ id: `${id}:right`, role: "commit-mark", of, shape: { type: "ellipse", cx: r(x + 2.6), cy: r(y + 2.2), rx: 1.8, ry: 1.8 }, fill: "bg", stroke: "none" })
      }
    }
    if (label !== undefined) {
      const w = label.width
      const h = label.height
      const back = (cx: number, cy: number): Mark["shape"] => ({ type: "box", x: r(cx - w / 2 - 2), y: r(cy - h / 2 + 2), width: r(w + 4), height: r(h - 4), radius: 3 })
      if (rotate) {
        const k = (HALF * h) / 2
        const ax = vertical ? x - DOT - 3 - k : x + 3
        const ay = vertical ? y : y + DOT + 3 + k
        const reach = HALF * w + k
        grow(ax - reach, flip ? ay - reach : ay - k, ax + k, flip ? ay + k : ay + reach)
        const turn = { angle: flip ? 45 : -45, x: r(ax), y: r(ay) }
        marks.push({ id: `${id}:label-back`, role: "commit-label-back", of: [...of, "id"], shape: back(ax - w / 2, ay), fill: "bg", stroke: "none", turn })
        marks.push({ ...Text.mark(`${id}:label`, "commit-label", [...of, "id"], label, { x: ax - w / 2, middle: ay }), turn })
      } else {
        const cx = vertical ? x - DOT - 6 - w / 2 : x
        const cy = vertical ? y : y + DOT + 6 + h / 2
        grow(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)
        marks.push({ id: `${id}:label-back`, role: "commit-label-back", of: [...of, "id"], shape: back(cx, cy), fill: "bg", stroke: "none" })
        marks.push(Text.mark(`${id}:label`, "commit-label", [...of, "id"], label, { x: cx, middle: cy }))
      }
    }
    let offset = DOT + TAG_GAP
    for (let t = vertical ? 0 : tags.length - 1; t >= 0 && t < tags.length; t += vertical ? 1 : -1) {
      const tag = tags[t]
      if (tag === undefined) continue
      const w = tagWidth(tag)
      const h = tag.height
      const left = vertical ? x + offset : x - w / 2
      const cy = vertical ? y : y - offset - h / 2
      offset += vertical ? w + 4 : h + 3
      grow(left, cy - h / 2, left + w, cy + h / 2)
      marks.push({
        id: `${id}:tag:${keys[t]}`,
        role: "tag",
        of: [...of, ...(places[t] ?? [])],
        shape: { type: "path", segments: [["M", r(left), r(cy)], ["L", r(left + NOTCH), r(cy - h / 2)], ["L", r(left + w), r(cy - h / 2)], ["L", r(left + w), r(cy + h / 2)], ["L", r(left + NOTCH), r(cy + h / 2)], ["Z"]] },
        fill: "raised",
        stroke: "line"
      })
      marks.push(Text.mark(`${id}:tag:${keys[t]}:label`, "tag-label", [...of, ...(places[t] ?? [])], tag, { x: left + NOTCH + 4 + tag.width / 2, middle: cy }))
    }
  }
  return marks
}

const lay = (model: Model, resolved: Resolved, direction: Direction, size: number, measure: Type.Drawing["measure"], room: number | undefined): Laid => {
  const small = Math.max(10, Math.round(size * 0.8))
  const medium = Math.max(10, Math.round(size * 0.9))
  const vertical = direction !== "LR"
  const flip = direction === "BT"
  const rotate = model.rotateCommitLabel
  const laneOf = new Map(resolved.lanes.map((lane, index) => [lane.name, index] as const))
  const laneCount = resolved.lanes.length
  const text = (value: string, at: number, weight?: number): Words => Label.layout(Parts.plain(value), { size: at, measure, align: "middle", ...(weight === undefined ? {} : { weight }) })
  const names = resolved.lanes.map((lane) => (model.showBranches ? text(lane.name, medium) : text("", medium)))
  const blank = (words: Words): boolean => !words.lines.some((line) => line.runs.some((run) => run.text !== ""))

  const views: Array<View> = []
  const byId = new Map<string, View>()
  for (const commit of resolved.commits) {
    const labelled = model.showCommitLabel && commit.type !== CHERRY_PICK && (commit.type !== MERGE || commit.customId === true)
    const tags: Array<Words> = []
    const said: Array<string> = []
    const places: Array<Of> = []
    // Each tag drawn is found among its step's, in their order, past a blank one that draws nothing.
    const step = model.ops[commit.op]
    const written = step !== undefined && "tags" in step ? step.tags : []
    let from = 0
    for (const tag of commit.tags) {
      const words = text(tag, small)
      if (!blank(words)) {
        const at = written.indexOf(tag, from)
        if (at >= 0) from = at + 1
        tags.push(words)
        said.push(tag)
        places.push(at < 0 ? ["id"] : ["tags", at])
      }
    }
    const label = labelled ? text(commit.id, small) : undefined
    const view: View = { commit, index: views.length, lane: laneOf.get(commit.branch) ?? 0, m: 0, label: label === undefined || blank(label) ? undefined : label, tags, keys: Parts.named(said), places, lead: 0, half: DOT, tagHalf: 0 }
    views.push(view)
    byId.set(commit.id, view)
  }

  const lo = new Array<number>(laneCount).fill(DOT)
  const hi = new Array<number>(laneCount).fill(DOT)
  for (const view of views) {
    let tagsMain = 0
    let tagsCross = 0
    for (const tag of view.tags) {
      const w = tagWidth(tag)
      if (vertical) {
        tagsMain = Math.max(tagsMain, tag.height)
        tagsCross += w + 4
      } else {
        tagsMain = Math.max(tagsMain, w)
        tagsCross += tag.height + 3
      }
    }
    let labelMain = 0
    let labelCross = 0
    if (view.label !== undefined) {
      if (rotate) labelCross = 3 + HALF * (view.label.width + view.label.height)
      else {
        labelMain = vertical ? view.label.height : view.label.width
        labelCross = 6 + (vertical ? view.label.width : view.label.height)
      }
    }
    view.half = Math.max(DOT, tagsMain / 2, labelMain / 2)
    view.tagHalf = tagsMain / 2
    const tagSide = DOT + (view.tags.length > 0 ? TAG_GAP + tagsCross : 0)
    const labelSide = DOT + labelCross
    lo[view.lane] = Math.max(lo[view.lane] ?? DOT, vertical ? labelSide : tagSide)
    hi[view.lane] = Math.max(hi[view.lane] ?? DOT, vertical ? tagSide : labelSide)
  }
  if (!vertical) {
    for (const view of views) {
      if (view.tagHalf === 0) continue
      for (const id of view.commit.parents) {
        const parent = byId.get(id)
        if (parent !== undefined && parent.lane < view.lane) view.lead = view.tagHalf + 4
      }
    }
  }
  const space = (p: View, k: View): number => Math.max(STEP, p.half + k.half + GAP, k.lead > 0 ? p.half + CURVE + k.lead : 0)
  views.forEach((view, k) => {
    const before = views[k - 1]
    if (!model.parallelCommits) {
      view.m = before === undefined ? 0 : before.m + space(before, view)
      return
    }
    let m = 0
    for (const id of view.commit.parents) {
      const parent = byId.get(id)
      if (parent === undefined || parent.index >= k) continue
      m = Math.max(m, parent.m + space(parent, view))
    }
    view.m = m
  })
  const end = views.reduce((most, view) => Math.max(most, view.m), 0)

  const cross = new Array<number>(laneCount).fill(0)
  for (let i = 0; i < laneCount; i++) {
    const name = names[i]
    const reach = name === undefined || blank(name) ? 0 : vertical ? name.width / 2 + 8 : name.height / 2 + 2
    lo[i] = Math.max(lo[i] ?? DOT, reach)
    hi[i] = Math.max(hi[i] ?? DOT, reach)
    if (i > 0) cross[i] = (cross[i - 1] ?? 0) + Math.max(LANE, (hi[i - 1] ?? DOT) + (lo[i] ?? DOT) + GAP)
  }
  const crossAt = (lane: number): number => cross[lane] ?? 0

  const px = (m: number, c: number): number => (vertical ? c : m)
  const py = (m: number, c: number): number => (vertical ? (flip ? -m : m) : c)
  const marks: Array<Mark> = []
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const grow = (x0: number, y0: number, x1: number, y1: number): void => {
    minX = Math.min(minX, x0)
    minY = Math.min(minY, y0)
    maxX = Math.max(maxX, x1)
    maxY = Math.max(maxY, y1)
  }
  const pt = (m: number, c: number): readonly [number, number] => [px(m, c), py(m, c)]
  const move = (m: number, c: number): Segment => ["M", ...pt(m, c)]
  const line = (m: number, c: number): Segment => ["L", ...pt(m, c)]
  const curve = (m1: number, c1: number, m2: number, c2: number, m3: number, c3: number): Segment => ["C", ...pt(m1, c1), ...pt(m2, c2), ...pt(m3, c3)]

  // Lanes and their names.
  resolved.lanes.forEach((lane, i) => {
    const name = names[i] ?? text("", medium)
    const color = Paint.series(i)
    const c = crossAt(i)
    const named = model.showBranches && !blank(name)
    const w = name.width + 16
    const h = name.height + 4
    const from = named ? -LABEL_GAP - (vertical ? h : w) : -LABEL_GAP
    const centre = from + (vertical ? h : w) / 2
    const cx = px(centre, c)
    const cy = py(centre, c)
    grow(px(-LABEL_GAP, c), py(-LABEL_GAP, c), px(-LABEL_GAP, c), py(-LABEL_GAP, c))
    grow(px(end + TAIL, c), py(end + TAIL, c), px(end + TAIL, c), py(end + TAIL, c))
    const of: Of = lane.op < 0 ? ["mainBranchName"] : ["ops", lane.op]
    const id = `lane:${Parts.escaped(lane.name)}`
    marks.push({ id, role: "lane", of, shape: { type: "path", segments: [move(-LABEL_GAP, c), line(end + TAIL, c)] }, stroke: color, strokeWidth: 1.5, dash: "dotted" })
    if (named) {
      grow(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)
      marks.push({ id: `${id}:name`, role: "branch", of, shape: { type: "box", x: r(cx - w / 2), y: r(cy - h / 2), width: r(w), height: r(h), radius: 4 }, fill: color, stroke: "none" })
      marks.push(Text.mark(`${id}:label`, "branch-label", lane.op < 0 ? ["mainBranchName"] : ["ops", lane.op, "name"], name, { x: cx, middle: cy, ink: "bg" }))
    }
  })
  marks.push(...drawGitConnectors(views, byId, model.parallelCommits, laneCount, crossAt, lo, hi, move, line, curve))
  marks.push(...drawGitCommits(views, vertical, flip, rotate, px, py, crossAt, grow))

  if (minX > maxX) grow(0, 0, 0, 0)
  const title = Frame.title(model.title, { size, measure, width: Math.max(room === undefined ? 320 : room - 2 * Frame.PAD, 160) })
  const titleH = title?.height ?? 0
  const inner = Math.max(maxX - minX, title?.words.width ?? 0)
  const width = Math.ceil(inner + 2 * Frame.PAD)
  const height = Math.ceil(maxY - minY + titleH + 2 * Frame.PAD)
  const dx = Frame.PAD - minX + (inner - (maxX - minX)) / 2
  const dy = Frame.PAD + titleH - minY
  const out = marks.map((mark) => Parts.moved(mark, dx, dy))
  out.unshift(...Frame.marks(title, width))
  return { marks: out, width, height }
}

const titleOf = (model: Model): string => Prose.titleOf("Git graph", model.title)

/** A git graph written left to right takes its room LR, or TB where only that fits, or where neither does and it's narrower. */
const ACROSS: ReadonlyArray<Forming.Form> = [{ name: "LR", set: {} }, { name: "TB", set: {} }]

/** The git graph's forms by room: as written, and for one written left to right, top to bottom too. */
const formsOf = (model: Model): ReadonlyArray<Forming.Form> => (model.direction === "LR" ? ACROSS : [{ name: model.direction, set: {} }])

const draw = (model: Model, options: Type.Drawing = {}): Picture => {
  const size = options.size ?? 14
  const direction = model.direction === "LR" && options.form === "TB" ? "TB" : model.direction
  const chosen = lay(model, resolve(model), direction, size, options.measure, options.room)
  const picture: Picture = { title: titleOf(model), width: chosen.width, height: chosen.height, marks: chosen.marks }
  return { ...picture, description: describe(model) }
}

// ------------------------------------------------------------------------------------------------ describe

const describe = (model: Model): string => {
  const lines = [Prose.heading(titleOf(model)), ""]
  const resolved = resolve(model)
  if (resolved.commits.length === 0) return `${lines.join("\n")}A history with no commits.\n`
  const { commits, lanes } = resolved
  lines.push(`A history of ${commits.length} ${commits.length === 1 ? "commit" : "commits"} on ${lanes.length} ${lanes.length === 1 ? "branch" : "branches"}: ${lanes.map((lane) => Entities.decode(lane.name)).join(", ")}.`, "")
  for (const commit of commits) {
    const tags = commit.tags.length === 0 ? "" : `, tagged ${commit.tags.map(Entities.decode).join(", ")}`
    const message = Label.withIcons(commit.message)
    const what = commit.type === MERGE ? message : commit.type === CHERRY_PICK ? message : message === "" ? "commit" : `commit "${message}"`
    lines.push(`- ${Entities.decode(`${commit.id}: ${what} on ${commit.branch}`)}${tags}`)
  }
  if (resolved.failure !== undefined) lines.push("", `The history stops at step ${resolved.failure.op + 1}: ${resolved.failure.what}.`)
  return `${lines.join("\n")}\n`
}

/**
 * The git graph as a type: its name, and the functions over its model that title, check, draw and describe it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({
  name: "gitGraph",
  title: titleOf,
  check,
  draw,
  forms: formsOf,
  describe
})
