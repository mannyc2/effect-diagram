/**
 * Mermaid `journey` as a Grammar table: the header, `title`, `section`, and task lines `name: score: actor, actor`.
 * Mermaid's `config.journey` sizes are its look, so they come back `lossy`.
 *
 * @since 1.0.0
 */
import type * as Grammar from "../../Grammar.ts"
import * as G from "../../Grammar.ts"
import * as K from "../../internal/order.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Journey as Type } from "./index.ts"
import type { Journey, Task } from "./model.ts"

type P = Grammar.Pattern<Journey>

const header: P = { pattern: "journey", slots: {}, read: (m) => m }
const section = /*#__PURE__*/ K.section<Journey>()

/** A task: its name up to the first colon, then its score and, after another colon, its actors. */
const task: P = {
  pattern: "{name:Rest}:{data:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const [score = "", actors = ""] = String(v["data"] ?? "").split(":")
    if (score.trim() === "" || !Number.isFinite(Number(score))) throw new Error(`a task's score is a number: ${score}`)
    const who = actors.split(",").map((a) => a.trim()).filter((a) => a !== "")
    const t: Task = { name: K.brs(String(v["name"] ?? "")), ...K.inSection(cx), score: Number(score) }
    return { ...m, tasks: [...m.tasks, who.length > 0 ? { ...t, actors: who } : t] }
  }
}

const rows = (m: Journey, report: Grammar.Report): ReadonlyArray<Grammar.Row<Journey>> => {
  const clean = K.cleaner(report)
  const row = (t: Task) => {
    const who = (t.actors ?? []).map((a) => clean(a, /[:,]/g, "colon or comma")).join(", ")
    return {
      pattern: task,
      values: { name: clean(t.name, /:/g, "colon"), data: ` ${t.score}${who === "" ? "" : `: ${who}`}` }
    }
  }
  return [{ pattern: header, values: {}, children: K.sectioned(m.tasks, m.sections ?? [], [section, row], report) }]
}

export const grammar = /*#__PURE__*/ (() =>
  G.make<Journey>({
    keyword: "journey",
    empty: () => ({ tasks: [] }),
    patterns: [header, ...K.titles<Journey>(), section, task],
    writeFront: (m) => K.front(m, []),
    rows
  }))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Type, grammar)
