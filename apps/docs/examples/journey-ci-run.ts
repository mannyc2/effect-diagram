import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "ci-run.json",
  Schema.Struct({
    run: Schema.Struct({ id: Schema.Finite, title: Schema.String, sha: Schema.String }),
    jobs: Schema.Array(Schema.Struct({
      name: Schema.String,
      steps: Schema.Array(Schema.Struct({
        number: Schema.Finite,
        name: Schema.String,
        started: Schema.String,
        completed: Schema.String
      }))
    }))
  })
)

// Each step of the run's one job, scored from its duration by a stated rule: 5 under 5 s, 4 under 30 s, 3 under a
// minute, 2 under three, else 1. Steps before `bun run ready` set up, the post steps clean up. An action's step is
// named for its action, without the pinned commit.
const seconds = (s: { readonly started: string; readonly completed: string }) =>
  (Date.parse(s.completed) - Date.parse(s.started)) / 1000
const score = (s: number) => (s < 5 ? 5 : s < 30 ? 4 : s < 60 ? 3 : s < 180 ? 2 : 1)
const job = value.jobs[0]
if (job === undefined || value.jobs.length !== 1) throw new Error("a run of other than one job")
const sectionOf = (name: string) =>
  String.startsWith(name, "Post ") || name === "Complete job" ? "clean" : /^Run bun run /.test(name) ? "check" : "setup"
const named = (name: string) => String.replace(String.replace(name, /^(Post )?Run /, "$1"), /@[0-9a-f]{40}$/, "")
const actor = (name: string) => (/^Run bun /.test(name) ? "bun" : "GitHub Actions")
const longest = [...job.steps].sort((a, b) => seconds(b) - seconds(a))[0]!

export default Example.make({
  id: "journey-ci-run",
  title: `One CI run, step by step: ${value.run.title}`,
  types: ["journey"],
  features: ["json"],
  level: 2,
  source: {
    from: "own",
    cite: `GitHub Actions run ${value.run.id} of this repository, the ${value.run.title} release (main at ${
      String.slice(value.run.sha, 0, 8)
    }): its job's steps and their times`,
    command: "gh run view 46761167567 --json jobs,headSha,displayTitle,createdAt,event,headBranch,conclusion",
    at: "2026-12-04"
  },
  story:
    `${job.steps.length} steps scored by their time, 5 under five seconds down to 1 past three minutes: every step takes seconds but ${
      named(longest.name)
    }, which takes ${Math.round(seconds(longest))} s.`,
  format: "json",
  data: [data],
  text: Example.json(
    {
      title: `The ${job.name} job, timed`,
      sections: [{ id: "setup", name: "Set up" }, { id: "check", name: "Check" }, { id: "clean", name: "Clean up" }],
      tasks: Array.map(job.steps, (s) => ({
        name: named(s.name),
        section: sectionOf(s.name),
        score: score(seconds(s)),
        actors: [actor(s.name)]
      }))
    }
  )
})
