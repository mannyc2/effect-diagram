/**
 * Mermaid `journey` as a Grammar table: the header, `title`, `section`, and task lines `name: score: actor, actor`.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { Journey as Type } from "./index.ts"
import type { Journey, Task } from "./model.ts"

const task: Grammar.Pattern<Journey> = {
  pattern: "{name:Rest}:{data:Rest}",
  read: (m, v, cx) => {
    const [score, actors = ""] = String.split(globalThis.String(v["data"] ?? ""), ":")
    if (!Option.exists(Number.parse(score), globalThis.Number.isFinite)) {
      return cx.fail(`a task's score is a number: ${score}`)
    }
    const who = Array.filter(Array.map(String.split(actors, ","), (a) => String.trim(a)), (a) => a !== "")
    const t: Task = {
      name: R.brs(globalThis.String(v["name"] ?? "")),
      ...R.inSection(cx),
      score: globalThis.Number(score)
    }
    return { ...m, tasks: [...m.tasks, who.length > 0 ? { ...t, actors: who } : t] }
  }
}

export const grammar: Grammar.Grammar<Journey> = /*#__PURE__*/ (() =>
  Grammar.make<Journey>({
    keyword: "journey",
    empty: () => ({ tasks: [] }),
    header: R.header("journey"),
    patterns: [...R.titles<Journey>(), R.section<Journey>(), task],
    writeFront: (m) => R.orderFront(m, []),
    write: (m, w, report) => {
      const clean = R.cleaner(report)
      w.block("journey", () =>
        R.writeSectioned(
          m.tasks,
          m.sections ?? [],
          w,
          (t) => {
            const who = Array.join(Array.map(t.actors ?? [], (a) => clean(a, /[:,]/g, "colon or comma")), ", ")
            return `${clean(t.name, /:/g, "colon")}: ${t.score}${who === "" ? "" : `: ${who}`}`
          },
          report
        ))
    }
  }))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Type, grammar)
