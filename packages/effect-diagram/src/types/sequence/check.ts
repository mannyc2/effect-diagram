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
import { isRec, keysOf, pointer, type Rec, tokensOf } from "../../internal/keys.ts"
import type * as Problem from "../../Problem.ts"

/** The steps as plain code keys them: an id, else `from->to`, else the index. */
export const STEPS = { key: "steps", id: "id", ends: ["from", "to"] as const }

/** The kinds of block, and the branch each block that has parts takes. */
export const BLOCKS = /*#__PURE__*/ new Set<unknown>(["loop", "alt", "opt", "par", "critical", "break", "rect"])
export const BRANCH: Readonly<Record<string, string>> = { alt: "else", par: "and", critical: "option" }
const BRANCHES: ReadonlySet<unknown> = /*#__PURE__*/ new Set(["else", "and", "option"])

interface Frame {
  readonly entry: Map<string, number>
  readonly exits: Array<Map<string, number>>
}
const str = (u: unknown): string => (typeof u === "string" ? u : "")
const recAt = (list: ReadonlyArray<unknown>, i: number | undefined): Rec | undefined =>
  i !== undefined && isRec(list[i]) ? list[i] : undefined

/** Blocks hold the steps right after them, branches sit in the block that takes them, bars end only once begun. */
export const steps = /*#__PURE__*/ Schema.makeFilter((input: unknown) => {
  const raw = isRec(input) ? input["steps"] : undefined
  const list: ReadonlyArray<unknown> = Array.isArray(raw) ? raw : []
  const tokens = tokensOf(keysOf(list, STEPS))
  const stepIds = new Set(list.flatMap((s) => (isRec(s) && typeof s["id"] === "string" ? [s["id"]] : [])))
  const issues: Array<Schema.FilterIssue> = []
  const at = (i: number, field: string) => pointer(["steps", tokens[i] ?? i, field])
  const fail = (i: number, field: string, code: string, message: string, fix?: Array<unknown>) =>
    issues.push({
      path: ["steps", i, field],
      issue: new SchemaIssue.InvalidValue({ message, "diagram/code": code, ...(fix && { "diagram/fix": fix }) })
    })
  const remove = (i: number, field: string, description: string) => [{ op: "remove", path: at(i, field), description }]
  const blockAt = new Map<string, number>()
  const open: Array<string> = []
  const frames: Array<Frame> = []
  let active = new Map<string, number>()
  const seen = new Set<string>()
  const activate = (who: string, by: number) => active.set(who, (active.get(who) ?? 0) + by)
  const closeTo = (depth: number) => {
    while (open.length > depth) {
      open.pop()
      const frame = frames.pop()
      if (frame === undefined || frame.exits.length === 0) continue
      const merged = new Map<string, number>()
      for (const m of [...frame.exits, active]) for (const [k, v] of m) if (v > (merged.get(k) ?? 0)) merged.set(k, v)
      active = merged
    }
  }
  list.forEach((s, i) => {
    if (!isRec(s)) return
    const [type, id] = [s["type"], s["id"]]
    const isBranch = BRANCHES.has(type)
    const within = typeof s["in"] === "string" ? s["in"] : undefined
    let outOfBlock = false
    if (within === undefined) closeTo(0)
    else if (open.includes(within)) closeTo(open.indexOf(within) + 1)
    else {
      outOfBlock = true
      const inner = open.at(-1)
      const ok = inner !== undefined && (!isBranch || BRANCH[str(recAt(list, blockAt.get(inner))?.["type"])] === type)
      const fix = ok
        ? [{
          op: "replace",
          path: at(i, "in"),
          value: inner,
          description: `puts the step in ${inner}, the block open here`
        }]
        : isBranch
        ? undefined
        : remove(i, "in", "takes the step out of any block")
      if (blockAt.has(within)) {
        const msg = `the step is in ${within}, which ended before it; a block holds the steps right after it`
        fail(i, "in", "sequence/split-block", msg, fix)
      } else {
        // Leave the fix to `dangling-ref` when `within` names no step, avoiding duplicate conflicting fixes.
        fail(
          i,
          "in",
          "sequence/not-a-block",
          `in names ${within}, which is no block before this step`,
          stepIds.has(within) ? fix : undefined
        )
      }
    }
    if (BLOCKS.has(type) && typeof id === "string") {
      blockAt.set(id, i)
      open.push(id)
      frames.push({ entry: new Map(active), exits: [] })
    } else if (isBranch && !outOfBlock) {
      const bt = str(recAt(list, blockAt.get(within ?? ""))?.["type"])
      const takes = bt === "" ? undefined : BRANCH[bt]
      if (bt !== "" && takes !== type) {
        const kind = type === "else" ? "an alt" : type === "and" ? "a par" : "a critical"
        const msg = `${str(type)} belongs in ${kind} block; this one is in ${/^[aeiou]/.test(bt) ? "an" : "a"} ${bt}`
        const fix = takes && [{ op: "replace", path: at(i, "type"), value: takes, description: `makes it ${takes}` }]
        fail(i, "type", "sequence/wrong-branch", msg, fix || undefined)
      } else if (bt !== "" && frames.at(-1) !== undefined) {
        frames.at(-1)?.exits.push(active)
        active = new Map(frames.at(-1)?.entry)
      }
    } else if (type === "message") {
      const [from, to] = [str(s["from"]), str(s["to"])]
      if (s["create"] === true && (seen.has(to) || from === to)) {
        const msg = from === to ? `${to} cannot create itself` : `${to} took part before the message that creates it`
        fail(i, "create", "sequence/created-twice", msg, remove(i, "create", "no longer creates"))
      }
      if (s["deactivate"] === true && (active.get(from) ?? 0) < 1) {
        fail(
          i,
          "deactivate",
          "sequence/inactive",
          `the message ends an activation of ${from}, which has none`,
          remove(i, "deactivate", "ends no activation")
        )
      } else if (s["deactivate"] === true) activate(from, -1)
      if (s["activate"] === true) activate(to, 1)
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
        const msg = `a note ${str(s["side"])} of a participant takes one; only a note over takes two`
        fail(i, "and", "sequence/note-participants", msg, remove(i, "and", "keeps the first participant"))
      }
      if (typeof s["at"] === "string") seen.add(s["at"])
      if (typeof s["and"] === "string") seen.add(s["and"])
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
    out.push({
      code: "sequence/no-participants",
      severity: "warning",
      at: "/participants",
      message: "the diagram has no participants"
    })
  }
  const tokens = tokensOf(keysOf(model.steps, STEPS))
  model.steps.forEach((s, i) => {
    if (!isRec(s)) return
    const at = (field: string) => pointer(["steps", tokens[i] ?? i, field])
    if (s["over"] === true && s["type"] !== "par") {
      const message = `only a par runs its parts over each other; over on a ${str(s["type"])} is ignored`
      out.push({
        code: "sequence/over-without-par",
        severity: "warning",
        at: at("over"),
        message,
        fix: [{ op: "remove" as const, path: at("over") }]
      })
    }
    if (s["type"] === "message" && s["destroy"] !== undefined && s["from"] === s["to"]) {
      out.push({
        code: "sequence/destroyed-by-itself",
        severity: "warning",
        at: at("destroy"),
        message: `${str(s["from"])} ends its own life in a message to itself`
      })
    }
  })
  return out
}
