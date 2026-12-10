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
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import * as SchemaIssue from "effect/SchemaIssue"

/** The steps as plain code keys them: an id, else `from->to`, else the index. */
const STEPS: Part.Keying = { key: "steps", ends: ["from", "to"] }

/** The kinds of block, and the branch each block that has parts takes. */
export const BLOCKS = /*#__PURE__*/ new Set<unknown>(["loop", "alt", "opt", "par", "critical", "break", "rect"])
export const BRANCH: Readonly<Record<string, string>> = { alt: "else", par: "and", critical: "option" }
const BRANCHES: ReadonlySet<unknown> = /*#__PURE__*/ new Set(["else", "and", "option"])

interface Frame {
  readonly entry: Map<string, number>
  readonly exits: Array<Map<string, number>>
}
/** An object as the raw model holds one. */
type Rec = { readonly [key: string]: unknown }
const str = (u: unknown): string => (typeof u === "string" ? u : "")
const recAt = (list: ReadonlyArray<unknown>, i: number | undefined): Rec | undefined =>
  i !== undefined && Predicate.isObject(list[i]) ? list[i] : undefined

/** Blocks hold the steps right after them, branches sit in the block that takes them, bars end only once begun. */
export const steps = /*#__PURE__*/ Schema.makeFilter((input: unknown) => {
  const raw = Predicate.isObject(input) ? input["steps"] : undefined
  const list: ReadonlyArray<unknown> = Array.isArray(raw) ? raw : []
  const tokens = Part.tokensOf(Part.keysOf(list, STEPS))
  const stepIds = new Set(
    Array.flatMap(list, (s) => (Predicate.isObject(s) && typeof s["id"] === "string" ? [s["id"]] : []))
  )
  const issues: Array<Schema.FilterIssue> = []
  const at = (i: number, field: string) => Part.pointer(["steps", tokens[i] ?? i, field])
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
  // A step in the block it names closes the blocks inside that one; one in no block closes them all. A step in a
  // block ended before it, or in none, is refused, with the block open there as its fix: true then.
  const enter = (i: number, [type, isBranch]: readonly [unknown, boolean], within: string | undefined): boolean => {
    if (within === undefined) {
      closeTo(0)
      return false
    }
    if (open.includes(within)) {
      closeTo(open.indexOf(within) + 1)
      return false
    }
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
      const msg = `in names ${within}, which is no block before this step`
      fail(i, "in", "sequence/not-a-block", msg, stepIds.has(within) ? fix : undefined)
    }
    return true
  }
  // A branch in the block that takes it (an alt's else, a par's and, a critical's option) starts its activations
  // again from the block's entry, each part's kept for the block's end.
  const branch = (i: number, type: unknown, within: string | undefined) => {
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
  }
  // A message creates only who has not taken part, ends only a begun activation, and begins its receiver's.
  const message = (s: Rec, i: number) => {
    const [from, to] = [str(s["from"]), str(s["to"])]
    if (s["create"] === true && (seen.has(to) || from === to)) {
      const msg = from === to ? `${to} cannot create itself` : `${to} took part before the message that creates it`
      fail(i, "create", "sequence/created-twice", msg, remove(i, "create", "no longer creates"))
    }
    if (s["deactivate"] === true && (active.get(from) ?? 0) < 1) {
      const msg = `the message ends an activation of ${from}, which has none`
      fail(i, "deactivate", "sequence/inactive", msg, remove(i, "deactivate", "ends no activation"))
    } else if (s["deactivate"] === true) activate(from, -1)
    if (s["activate"] === true) activate(to, 1)
    seen.add(from).add(to)
  }
  // An activation step begins one, a deactivation ends a begun one.
  const activation = (s: Rec, i: number, type: unknown) => {
    const who = str(s["participant"])
    if (type === "activate") activate(who, 1)
    else if ((active.get(who) ?? 0) < 1) {
      fail(i, "participant", "sequence/inactive", `${who} is deactivated with no activation to end`)
    } else activate(who, -1)
    seen.add(who)
  }
  // A note left or right of a participant takes one; over, one or two.
  const note = (s: Rec, i: number) => {
    if (s["side"] !== "over" && s["and"] !== undefined) {
      const msg = `a note ${str(s["side"])} of a participant takes one; only a note over takes two`
      fail(i, "and", "sequence/note-participants", msg, remove(i, "and", "keeps the first participant"))
    }
    if (typeof s["at"] === "string") seen.add(s["at"])
    if (typeof s["and"] === "string") seen.add(s["and"])
  }
  Array.forEach(list, (s, i) => {
    if (!Predicate.isObject(s)) return
    const [type, id] = [s["type"], s["id"]]
    const isBranch = BRANCHES.has(type)
    const within = typeof s["in"] === "string" ? s["in"] : undefined
    const outOfBlock = enter(i, [type, isBranch], within)
    if (BLOCKS.has(type) && typeof id === "string") {
      blockAt.set(id, i)
      open.push(id)
      frames.push({ entry: new Map(active), exits: [] })
    } else if (isBranch && !outOfBlock) branch(i, type, within)
    else if (type === "message") message(s, i)
    else if (type === "activate" || type === "deactivate") activation(s, i, type)
    else if (type === "note") note(s, i)
  })
  return issues.length === 0 ? undefined : issues
})

/** Warnings: no participants, `over` on a block that is not a par, a participant destroyed by its own message. */
export const lint = (
  model: { readonly participants: ReadonlyArray<unknown>; readonly steps: ReadonlyArray<object> }
): ReadonlyArray<Problem.Problem> => {
  const out: Array<Problem.Problem> = []
  if (model.participants.length === 0) {
    out.push(Problem.make("sequence/no-participants", "/participants", "the diagram has no participants"))
  }
  const tokens = Part.tokensOf(Part.keysOf(model.steps, STEPS))
  Array.forEach(model.steps, (s, i) => {
    if (!Predicate.isObject(s)) return
    const at = (field: string) => Part.pointer(["steps", tokens[i] ?? i, field])
    if (s["over"] === true && s["type"] !== "par") {
      const message = `only a par runs its parts over each other; over on a ${str(s["type"])} is ignored`
      out.push(Problem.removable("sequence/over-without-par", at("over"), message))
    }
    if (s["type"] === "message" && s["destroy"] !== undefined && s["from"] === s["to"]) {
      const message = `${str(s["from"])} ends its own life in a message to itself`
      out.push(Problem.make("sequence/destroyed-by-itself", at("destroy"), message))
    }
  })
  return out
}
