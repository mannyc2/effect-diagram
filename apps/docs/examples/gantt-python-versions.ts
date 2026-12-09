import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const Cycle = Schema.Struct({
  cycle: Schema.String,
  releaseDate: Schema.String,
  support: Schema.Union([Schema.String, Schema.Boolean]),
  eol: Schema.String
})
const { data, value } = dataJson("python-release-cycles.json", Schema.Array(Cycle))

// Each 3.x whose bugfix phase has an end date (3.6 on; endoflife.date gives none before it): a row from its release to
// the end of bugfix releases, then security releases to its end of life, the two phases on one row. A phase over by
// the day the data was read is done, the one that day falls in active.
const today = "2026-12-04"
const cycles = Array.filter(value, (c) => String.startsWith(c.cycle, "3.") && typeof c.support === "string").reverse()
const status = (start: string, end: string) => (end <= today ? { done: true } : start <= today ? { active: true } : {})
const id = (cycle: string) => `py${String.replace(cycle, ".", "")}`

export default Example.make({
  id: "gantt-python-versions",
  title: "Python 3.6 to 3.15: bugfix, then security",
  types: ["gantt"],
  features: ["json"],
  level: 2,
  source: {
    from: "data",
    cite:
      "endoflife.date's Python cycles (release, end of bugfix support, end of life), as the Python devguide's Status of Python versions gives them",
    url: "https://endoflife.date/api/python.json",
    at: "2026-12-04",
    licence: "MIT (endoflife.date)"
  },
  story:
    "Every 3.x from 3.6: about eighteen months of bugfix releases (two years from 3.13 on), then security fixes until five years after release. On 4 December 2026, 3.14 and 3.15 take bug fixes and 3.10 has just reached its end.",
  format: "json",
  data: [data],
  text: Example.json(
    {
      title: "Python 3.x support",
      dateFormat: "YYYY-MM-DD",
      axisFormat: "%Y",
      today,
      compact: true,
      sections: Array.map(cycles, (c) => ({ id: id(c.cycle), name: c.cycle })),
      tasks: Array.flatMap(cycles, (c) => {
        const support = globalThis.String(c.support)
        return [
          {
            id: `${id(c.cycle)}-bugfix`,
            name: "bugfix",
            section: id(c.cycle),
            start: c.releaseDate,
            end: support,
            ...status(c.releaseDate, support)
          },
          {
            id: `${id(c.cycle)}-security`,
            name: "security",
            section: id(c.cycle),
            start: support,
            end: c.eol,
            ...status(support, c.eol)
          }
        ]
      })
    }
  )
})
