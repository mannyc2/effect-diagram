import * as Example from "../src/Example.ts"

export default Example.make({
  id: "state-k8s-container",
  title: "A Pod's phases, with its containers' states inside Running",
  types: ["state"],
  features: ["yaml", "look"],
  level: 2,
  source: {
    from: "docs",
    cite:
      "Kubernetes documentation, Pod Lifecycle: Pod phase, Container states, How Pods handle problems with containers",
    url: "https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/",
    at: "2026-12-03",
    licence: "CC BY 4.0"
  },
  story:
    "A Pod starts Pending and runs while its containers wait, run, terminate and restart after a backoff; it ends Succeeded or Failed, or goes Unknown when its node cannot be reached. Look rules mark the two ends.",
  format: "yaml",
  text: `title: A Pod's phases and its containers' states
states:
  - { id: start, kind: start }
  - id: Pending
    details: ["accepted; containers not yet ready to run"]
  - id: Running
  - { id: waiting, label: Waiting, parent: Running }
  - { id: running, label: Running, parent: Running }
  - { id: terminated, label: Terminated, parent: Running }
  - id: Succeeded
    class: done
  - id: Failed
    class: failed
  - id: Unknown
transitions:
  - { from: start, to: Pending }
  - { from: Pending, to: Running, label: "bound to a node, every container created" }
  - { from: waiting, to: running, label: "start-up done" }
  - { from: running, to: terminated, label: "ran to completion or failed" }
  - { from: terminated, to: waiting, label: "restarted after a backoff" }
  - { from: Running, to: Succeeded, label: "every container terminated in success" }
  - { from: Running, to: Failed, label: "every container terminated, one in failure" }
  - { from: Running, to: Unknown, label: "its node cannot be reached" }
look:
  rules:
    - { when: { class: done }, set: { stroke: success, strokeWidth: emphasis } }
    - { when: { class: failed }, set: { fill: dangerTint, stroke: danger, strokeWidth: emphasis } }`
})
