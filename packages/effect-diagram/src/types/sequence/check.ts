/**
 * Sequence, the model's own checks: what the catalog's generic ones (duplicate ids, references that name no part,
 * a loop of `in`) leave to the type. Errors are one Schema filter, so they arrive with id-pointers and a fix when
 * one is safe; warnings are lint rules.
 *
 * A block holds the steps that follow it and name it in `in`; it ends at the first step that does not. So a step
 * naming a block that ended is a split block; a branch (`else`, `and`, `option`) splits the block that takes it.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as SchemaIssue from "effect/SchemaIssue"
import { isRec, keysOf, pointer, type Rec } from "../../internal/keys.ts"
import type * as Problem from "../../Problem.ts"

/** The steps as plain code keys them: an id, else `from->to`, else the index. */
export const STEPS = { key: "steps", id: "id", ends: ["from", "to"] as const }

/** The kinds of block, and the branch each block that has parts takes. */
export const BLOCKS: ReadonlySet<unknown> = /*#__PURE__*/ new Set([
  "loop",
  "alt",
  "opt",
  "par",
  "critical",
  "break",
  "rect"
])
export const BRANCH: Readonly<Record<string, string>> = { alt: "else", par: "and", critical: "option" }
const BRANCHES: ReadonlySet<unknown> = /*#__PURE__*/ new Set(["else", "and", "option"])

const stepsOf = (input: unknown): ReadonlyArray<Rec> => {
  const s = isRec(input) ? input["steps"] : undefined
  return Array.isArray(s) ? s.filter(isRec) : []
}
const str = (u: unknown): string => (typeof u === "string" ? u : "")

/** Blocks hold the steps right after them, branches sit in the block that takes them, bars end only once begun. */
export const steps = /*#__PURE__*/ Schema.makeFilter((input: unknown) => {
  const list = stepsOf(input)
  const keys = keysOf(list, STEPS)
  const issues: Array<Schema.FilterIssue> = []
  const at = (i: number, field: string) => pointer(["steps", keys[i] ?? String(i), field])
  const fail = (i: number, field: string, code: string, message: string, fix?: Array<unknown>) =>
    issues.push({
      path: ["steps", i, field],
      issue: new SchemaIssue.InvalidValue({ message, "diagram/code": code, ...(fix && { "diagram/fix": fix }) })
    })
  const remove = (i: number, field: string, description: string) => [{ op: "remove", path: at(i, field), description }]
  const blockAt = new Map<string, number>()
  const open: Array<string> = []
  const active = new Map<string, number>()
  const seen = new Set<unknown>()
  const activate = (who: string, by: number) => active.set(who, (active.get(who) ?? 0) + by)
  list.forEach((s, i) => {
    const within = typeof s["in"] === "string" ? s["in"] : undefined
    if (within === undefined) open.length = 0
    else if (open.includes(within)) open.length = open.indexOf(within) + 1
    else {
      const inner = open.at(-1)
      const fix = inner === undefined
        ? remove(i, "in", "takes the step out of any block")
        : [{
          op: "replace",
          path: at(i, "in"),
          value: inner,
          description: `puts the step in ${inner}, the block open here`
        }]
      if (blockAt.has(within)) {
        const message = `the step is in ${within}, which ended before it; a block holds the steps right after it`
        fail(i, "in", "sequence/split-block", message, fix)
      } else fail(i, "in", "sequence/not-a-block", `in names ${within}, which is no block before this step`, fix)
    }
    const [type, id] = [s["type"], s["id"]]
    if (BLOCKS.has(type) && typeof id === "string") {
      blockAt.set(id, i)
      open.push(id)
    } else if (BRANCHES.has(type)) {
      const block = list[blockAt.get(within ?? "") ?? -1]
      const takes = block === undefined ? undefined : BRANCH[str(block["type"])]
      if (block !== undefined && takes !== type) {
        const kind = type === "else" ? "an alt" : type === "and" ? "a par" : "a critical"
        const message = `${str(type)} belongs in ${kind} block; this one is in a ${str(block["type"])}`
        const fix = takes && [{ op: "replace", path: at(i, "type"), value: takes, description: `makes it ${takes}` }]
        fail(i, "type", "sequence/wrong-branch", message, fix || undefined)
      }
    } else if (type === "message") {
      const [from, to] = [str(s["from"]), str(s["to"])]
      if (s["create"] === true && seen.has(to)) {
        const message = `${to} took part before the message that creates it`
        fail(i, "create", "sequence/created-twice", message, remove(i, "create", "no longer creates"))
      }
      if (s["activate"] === true) activate(to, 1)
      if (s["deactivate"] === true && (active.get(from) ?? 0) < 1) {
        const message = `the message ends an activation of ${from}, which has none`
        fail(i, "deactivate", "sequence/inactive", message, remove(i, "deactivate", "ends no activation"))
      } else if (s["deactivate"] === true) activate(from, -1)
      seen.add(from).add(to)
    } else if (type === "activate" || type === "deactivate") {
      const who = str(s["participant"])
      if (type === "activate") activate(who, 1)
      else if ((active.get(who) ?? 0) < 1) {
        fail(i, "participant", "sequence/inactive", `${who} is deactivated with no activation to end`)
      } else activate(who, -1)
      seen.add(who)
    } else if (type === "note") {
      if (s["side"] !== "over" && s["and"] !== undefined) {
        const message = `a note ${str(s["side"])} of a participant takes one; only a note over takes two`
        fail(i, "and", "sequence/note-participants", message, remove(i, "and", "keeps the first participant"))
      }
      seen.add(s["at"]).add(s["and"])
    }
  })
  return issues.length === 0 ? undefined : issues
})

/** Warnings: no participants, `over` on a block that is not a par, a participant destroyed by its own message. */
export const lint = (
  model: { readonly participants: ReadonlyArray<unknown>; readonly steps: ReadonlyArray<object> }
): ReadonlyArray<Problem.Problem> => {
  const out: Array<Problem.Problem> = []
  if (model.participants.length === 0) {
    const message = "the diagram has no participants"
    out.push({ code: "sequence/no-participants", severity: "warning", at: "/participants", message })
  }
  const list = model.steps.filter(isRec)
  const keys = keysOf(list, STEPS)
  list.forEach((s, i) => {
    const at = (field: string) => pointer(["steps", keys[i] ?? String(i), field])
    if (s["over"] === true && s["type"] !== "par") {
      const message = `only a par runs its parts over each other; over on a ${str(s["type"])} is ignored`
      const fix = [{ op: "remove" as const, path: at("over") }]
      out.push({ code: "sequence/over-without-par", severity: "warning", at: at("over"), message, fix })
    }
    if (s["type"] === "message" && s["destroy"] !== undefined && s["from"] === s["to"]) {
      const message = `${str(s["from"])} ends its own life in a message to itself`
      out.push({ code: "sequence/destroyed-by-itself", severity: "warning", at: at("destroy"), message })
    }
  })
  return out
}
