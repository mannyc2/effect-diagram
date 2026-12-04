import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"

const asJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

// One pull request's life as the webhook events GitHub sends for it, each by its event and action type as the
// reference lists them: opened, a check suite completed, synchronize when the head branch gets a new push, the suite
// again, a review submitted, closed with merged true. What a person does (the author opens and pushes, a reviewer
// approves, a maintainer merges) is a command on the pull request, what GitHub Actions does on a push a processor, and
// the pull request's page reads the events. One namespace for the commands keeps the lanes few enough for a phone.
const frames = [
  ["01", "command", "PullRequest.Open"],
  ["02", "event", "pull_request.opened", "action: opened"],
  ["03", "processor", "Actions.RunChecks"],
  ["04", "event", "check_suite.completed", "conclusion: failure"],
  ["05", "command", "PullRequest.PushToHead"],
  ["06", "event", "pull_request.synchronize", "action: synchronize"],
  ["07", "processor", "Actions.RunChecks"],
  ["08", "event", "check_suite.completed", "conclusion: success"],
  ["09", "readmodel", "PullRequest.Checks"],
  ["10", "command", "PullRequest.Review"],
  ["11", "event", "pull_request_review.submitted", "state: approved"],
  ["12", "command", "PullRequest.Merge"],
  ["13", "event", "pull_request.closed", "merged: true"],
  ["14", "readmodel", "PullRequest.Merged"]
] as const

export default Example.make({
  id: "eventmodeling-github-pr",
  title: "A pull request's life in webhook events",
  types: ["eventmodeling"],
  features: ["json"],
  level: 2,
  source: {
    from: "docs",
    cite:
      "GitHub Docs, Webhook events and payloads: pull_request (opened, synchronize, closed), check_suite (completed) and pull_request_review (submitted)",
    url: "https://docs.github.com/en/webhooks/webhook-events-and-payloads",
    at: "2026-12-04"
  },
  story:
    "Opened, checked and failed, pushed to (synchronize), checked again, approved, merged: the events a webhook receives in the order a pull request makes them, with the commands and the automation that cause them.",
  format: "json",
  text: asJson(
    {
      title: "A pull request, by its webhook events",
      frames: frames.map(([id, kind, entity, data]) => ({ id, kind, entity, ...(data === undefined ? {} : { data }) }))
    }
  )
})
