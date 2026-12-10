/**
 * GitGraph, the model Schema: branches, and the commits made on them in order.
 *
 * Collections are flat: `branches` (lanes; the first is the main one) and `commits` (in the order they are made). A
 * branch starts from another (`from`) after that branch's first `at` commits, by default all it has when the
 * branch's own first commit is made; at 0 it starts where `from` starts, and with no `from` it starts from nothing.
 * A commit's parents are the commit before it on its branch (or the commit its branch starts from) and, for a
 * merge, the last commit of the branch it takes in (`merge`). A cherry-pick copies the commit `pick` names, and for
 * a merge the change from its `parent`.
 *
 * Ids are Mermaid's where they are ids. A Mermaid commit id or branch name that is not (`feat(api): x`,
 * `feature/login`) is kept as `label` or `name` beside an id made from it.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

export const Branch = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    /** The name as written, when it is no id. */
    name: M.str,
    /** Lanes sort by order; a branch without one sorts in the order branches are listed. */
    order: M.opt(Schema.Finite),
    from: M.optRef("branches"),
    at: M.optInt(0)
  }, "Branch"))()

export const Commit = /*#__PURE__*/ (() =>
  M.struct({
    id: M.idOpt,
    /** Mermaid's id as written, when it is no id. */
    label: M.str,
    branch: Part.ref("branches", { parent: true }),
    message: M.str,
    kind: M.optLit(["reverse", "highlight"]),
    tags: M.strs,
    merge: M.optRef("branches"),
    pick: M.optRef("commits"),
    parent: M.optRef("commits")
  }, "Commit"))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    /** Branch names drawn (default true). */
    showBranches: M.bool,
    /** Commit labels drawn (default true). */
    showCommitLabel: M.bool,
    /** Commits as far from the root share a column (wide only). */
    parallelCommits: M.bool,
    branches: Part.collection(Branch, { role: "group", label: "name" }),
    commits: Part.collection(Commit, { role: "item", label: "label", order: true })
  }, { identifier: "GitGraph", title: "Git graph" }).check(Part.acyclic("branches", "from")))()

export interface GitGraph extends M.Of<typeof _Model> {}
export type Branch = typeof Branch.Type
export type Commit = typeof Commit.Type
export const Model: Schema.Codec<GitGraph, unknown> = _Model
