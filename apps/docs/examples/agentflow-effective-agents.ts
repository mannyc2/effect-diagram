import * as Example from "../src/Example.ts"

// Each of the article's five workflow figures as a flow, its boxes and labels as drawn there: In and Out as the
// input and the end, each LLM call a task, the gate a decision whose Fail line fails to Exit. The article draws
// the steps that are code rather than a model call (the gate, the aggregator) apart, in purple; a look rule marks
// them here.
export default Example.make({
  id: "agentflow-effective-agents",
  title: "Five agent workflows, as Anthropic's article draws them",
  types: ["agentflow"],
  features: ["mermaid", "look"],
  level: 2,
  source: {
    from: "docs",
    cite:
      "Anthropic, Building effective agents (Engineering at Anthropic, 19 December 2024): the figures of its five workflows",
    url: "https://www.anthropic.com/engineering/building-effective-agents",
    at: "2026-12-03"
  },
  story:
    "Prompt chaining, routing, parallelization, orchestrator-workers and evaluator-optimizer, each a flow of model calls between an input and an output: a gate that can stop a chain, a router that picks one call, calls run side by side and aggregated, an orchestrator that hands out work and a synthesizer that joins it, and an evaluator that sends a solution back until it accepts it.",
  format: "mermaid",
  text: `---
look:
  rules:
    - { when: { class: code }, set: { fill: accentTint, stroke: accentLine } }
---
agentflow-beta
  flow chaining["Prompt chaining"]
    chainIn["In"]@{ shape: input }
    chain1["LLM Call 1"]
    gate["Gate"]@{ shape: decision }
    chain2["LLM Call 2"]
    chain3["LLM Call 3"]
    chainOut["Out"]@{ shape: action }
    chainExit["Exit"]@{ shape: action }
  end
  flow routing["Routing"]
    routeIn["In"]@{ shape: input }
    router["LLM Call Router"]
    route1["LLM Call 1"]
    route2["LLM Call 2"]
    route3["LLM Call 3"]
    routeOut["Out"]@{ shape: action }
  end
  flow parallel["Parallelization"]
    parIn["In"]@{ shape: input }
    par1["LLM Call 1"]
    par2["LLM Call 2"]
    par3["LLM Call 3"]
    aggregator["Aggregator"]
    parOut["Out"]@{ shape: action }
  end
  flow orchestration["Orchestrator-workers"]
    orchIn["In"]@{ shape: input }
    orchestrator["Orchestrator"]
    worker1["LLM Call 1"]
    worker2["LLM Call 2"]
    worker3["LLM Call 3"]
    synthesizer["Synthesizer"]
    orchOut["Out"]@{ shape: action }
  end
  flow evaluation["Evaluator-optimizer"]
    evalIn["In"]@{ shape: input }
    generator["LLM Call Generator"]
    evaluator["LLM Call Evaluator"]
    evalOut["Out"]@{ shape: action }
  end
  chainIn --> chain1 -- "Output 1" --> gate
  gate -- Pass --> chain2 -- "Output 2" --> chain3 --> chainOut
  gate -- Fail --x chainExit
  routeIn --> router
  router --> route1 --> routeOut
  router --> route2 --> routeOut
  router --> route3 --> routeOut
  parIn --> par1 --> aggregator
  parIn --> par2 --> aggregator
  parIn --> par3 --> aggregator
  aggregator --> parOut
  orchIn --> orchestrator
  orchestrator --> worker1 --> synthesizer
  orchestrator --> worker2 --> synthesizer
  orchestrator --> worker3 --> synthesizer
  synthesizer --> orchOut
  evalIn --> generator -- Solution --> evaluator
  evaluator -- "Rejected + Feedback" --> generator
  evaluator -- Accepted --> evalOut
  class gate,aggregator code`
})
