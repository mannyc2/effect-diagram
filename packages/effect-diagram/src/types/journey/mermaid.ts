/**
 * Mermaid `journey` as a Grammar table: the header, `title`, `section`, and task lines `name: score: actor, actor`.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as R from "../../internal/formats/mermaid/index.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Journey as Type } from "./index.ts"
import type { Journey, Task } from "./model.ts"

const task: Grammar.Pattern<Journey> = {
  pattern: "{name:Rest}:{data:Rest}",
  read: (m, v, cx) => {
    const [score = "", actors = ""] = String(v["data"] ?? "").split(":")
    if (score.trim() === "" || !Number.isFinite(Number(score))) return cx.fail(`a task's score is a number: ${score}`)
    const who = actors.split(",").map((a) => a.trim()).filter((a) => a !== "")
    const t: Task = { name: R.brs(String(v["name"] ?? "")), ...R.inSection(cx), score: Number(score) }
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
            const who = (t.actors ?? []).map((a) => clean(a, /[:,]/g, "colon or comma")).join(", ")
            return `${clean(t.name, /:/g, "colon")}: ${t.score}${who === "" ? "" : `: ${who}`}`
          },
          report
        ))
    }
  }))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Type, grammar)
