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
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

const opt = Schema.optionalKey

export const Branch = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    /** The name as written, when it is no id. */
    name: opt(Schema.String),
    /** Lanes sort by order; a branch without one sorts as 0.1, 0.2, ... in the order branches are listed. */
    order: opt(Schema.Finite),
    from: opt(Part.ref("branches")),
    at: opt(Schema.Int)
  }).annotate({ identifier: "Branch" }))()

export const Commit = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: opt(Part.Id),
    /** Mermaid's id as written, when it is no id. */
    label: opt(Schema.String),
    branch: Part.ref("branches", { parent: true }),
    message: opt(Schema.String),
    kind: opt(Schema.Literals(["reverse", "highlight"])),
    tags: opt(Schema.Array(Schema.String)),
    merge: opt(Part.ref("branches")),
    pick: opt(Part.ref("commits")),
    parent: opt(Part.ref("commits"))
  }).annotate({ identifier: "Commit" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    /** Branch names drawn (default true). */
    showBranches: opt(Schema.Boolean),
    /** Commit labels drawn (default true). */
    showCommitLabel: opt(Schema.Boolean),
    /** Commits as far from the root share a column (wide only). */
    parallelCommits: opt(Schema.Boolean),
    branches: Part.collection(Branch, { role: "group", label: "name" }),
    commits: Part.collection(Commit, { role: "item", label: "label", order: true })
  }).check(Part.acyclic("branches", "from")).annotate({ identifier: "GitGraph", title: "Git graph" }))()

export type GitGraph = typeof Model.Type
export type Branch = typeof Branch.Type
export type Commit = typeof Commit.Type
