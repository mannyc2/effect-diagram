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
import { BLOCKS, STEPS } from "./kinds.ts"

/** The branch each block that has parts takes. */
export const BRANCH: Readonly<Record<string, string>> = { alt: "else", par: "and", critical: "option" }
/** The block that takes each branch, as a message names it. */
const TAKEN: Readonly<Record<string, string>> = { else: "an alt", and: "a par", option: "a critical" }

/** How many activations each participant has begun. */
type Active = Map<string, number>
/** A block whose steps are being read: the activations it starts with, and those each branch before this one ends with. */
interface Open {
  readonly id: string
  readonly type: string
  readonly entry: Active
  readonly exits: Array<Active>
}
type Rec = { readonly [key: string]: unknown }
const str = (u: unknown): string => (typeof u === "string" ? u : "")
/** Of each participant, the most that any of `all` has. */
const most = (all: ReadonlyArray<Active>): Active => {
  const out: Active = new Map()
  for (const [who, n] of Array.flatMap(all, (a) => [...a])) out.set(who, Math.max(n, out.get(who) ?? 0))
  return out
}

/** Blocks hold the steps right after them, branches sit in the block that takes them, bars end only once begun. */
export const steps = /*#__PURE__*/ Schema.makeFilter((input: unknown) => {
  const raw = Predicate.isObject(input) ? input["steps"] : undefined
  const list: ReadonlyArray<unknown> = Array.isArray(raw) ? raw : []
  const tokens = Part.tokensOf(Part.keysOf(list, STEPS))
  const ids = new Set(Array.map(list, (s) => (Predicate.isObject(s) ? s["id"] : undefined)))
  const issues: Array<Schema.FilterIssue> = []
  const known = new Set<string>()
  const seen = new Set<string>()
  const open: Array<Open> = []
  let active: Active = new Map()
  const begin = (who: string) => active.set(who, (active.get(who) ?? 0) + 1)
  /** Ends an activation of `who`; false when none has begun. */
  const end = (who: string): boolean => {
    const n = active.get(who) ?? 0
    if (n > 0) active.set(who, n - 1)
    return n > 0
  }
  /** Ends the blocks past the first `depth`: each branch may be the one that ran. */
  const close = (depth: number) => {
    for (const { exits } of Array.reverse(open.splice(depth))) if (exits.length > 0) active = most([...exits, active])
  }
  /** Says what is wrong with a field of a step. The fix gives it `value`, or with none takes it out. */
  const failOf = (i: number) => (field: string, code: string, message: string, fixed?: string, value?: string) => {
    const path = Part.pointer(["steps", tokens[i] ?? i, field])
    const fix = value === undefined ? { op: "remove", path } : { op: "replace", path, value }
    const annotations = fixed === undefined ? {} : { "diagram/fix": [{ ...fix, description: fixed }] }
    issues.push({
      path: ["steps", i, field],
      issue: new SchemaIssue.InvalidValue({ message, "diagram/code": `sequence/${code}`, ...annotations })
    })
  }
  type Fail = ReturnType<typeof failOf>
  /** A step in the block it names ends the blocks inside that one; one in no block ends them all. True for a block not open. */
  const place = ({ in: within, type }: Rec, fail: Fail): boolean => {
    const depth = typeof within === "string" ? Array.map(open, (o) => o.id).lastIndexOf(within) + 1 : 0
    if (typeof within !== "string" || depth > 0) {
      close(depth)
      return false
    }
    const ended = known.has(within)
    const code = ended ? "split-block" : "not-a-block"
    const message = ended
      ? `the step is in ${within}, which ended before it; a block holds the steps right after it`
      : `in names ${within}, which is no block before this step`
    const top = open.at(-1)
    const branch = TAKEN[str(type)] !== undefined
    // `dangling-ref` has the fix for a name of no step.
    if (!ended && !ids.has(within)) fail("in", code, message)
    else if (top && (!branch || BRANCH[top.type] === type)) {
      fail("in", code, message, `puts the step in ${top.id}, the block open here`, top.id)
    } else fail("in", code, message, branch ? undefined : "takes the step out of any block")
    return true
  }
  /** A branch starts its activations again from those its block started with. */
  const branch = (type: string, { entry, exits, type: of }: Open, fail: Fail) => {
    const takes = BRANCH[of]
    if (takes !== type) {
      const here = `${/^[aeiou]/.test(of) ? "an" : "a"} ${of}`
      const message = `${type} belongs in ${TAKEN[type]} block; this one is in ${here}`
      return fail("type", "wrong-branch", message, takes && `makes it ${takes}`, takes)
    }
    exits.push(active)
    active = new Map(entry)
  }
  /** A message creates only who has not taken part, ends only a begun activation, and begins its receiver's. */
  const message = (s: Rec, fail: Fail) => {
    const from = str(s["from"])
    const to = str(s["to"])
    if (s["create"] === true && (seen.has(to) || from === to)) {
      const why = from === to ? "cannot create itself" : "took part before the message that creates it"
      fail("create", "created-twice", `${to} ${why}`, "no longer creates")
    }
    if (s["deactivate"] === true && !end(from)) {
      const message = `the message ends an activation of ${from}, which has none`
      fail("deactivate", "inactive", message, "ends no activation")
    }
    if (s["activate"] === true) begin(to)
    seen.add(from).add(to)
  }
  Array.forEach(list, (s, i) => {
    if (!Predicate.isObject(s)) return
    const { id } = s
    const type = str(s["type"])
    const fail = failOf(i)
    const lost = place(s, fail)
    const top = open.at(-1)
    if (BLOCKS.has(type) && typeof id === "string") {
      known.add(id)
      open.push({ id, type, entry: new Map(active), exits: [] })
    } else if (type in TAKEN) {
      if (top && !lost) branch(type, top, fail)
    } else if (type === "message") message(s, fail)
    else if (type === "activate" || type === "deactivate") {
      const who = str(s["participant"])
      if (type === "activate") begin(who)
      else if (!end(who)) fail("participant", "inactive", `${who} is deactivated with no activation to end`)
      seen.add(who)
    } else if (type === "note") {
      if (s["side"] !== "over" && s["and"] !== undefined) {
        const message = `a note ${str(s["side"])} of a participant takes one; only a note over takes two`
        fail("and", "note-participants", message, "keeps the first participant")
      }
      for (const who of [s["at"], s["and"]]) if (typeof who === "string") seen.add(who)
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
