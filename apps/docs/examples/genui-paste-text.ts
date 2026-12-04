import * as Example from "../src/Example.ts"
import { code, data } from "../src/files.ts"
import { second } from "./code/genui-paste-text.ts"

export default Example.make({
  id: "genui-paste-text",
  title: "Paste a spec, get a checked diagram",
  types: ["state"],
  features: ["genui", "check"],
  level: 2,
  source: {
    from: "spec",
    cite: "RFC 9293 §3.3.2, Figure 5 (pasted), and two model-shaped answers recorded by hand for it (no model called)",
    url: "https://www.rfc-editor.org/rfc/rfc9293#section-3.3.2",
    at: "2026-12-03"
  },
  story:
    "The reader pastes Figure 5 and asks for TCP's states. The first answer sends FINWAIT-2's FIN to TIMEWAIT, a state it never named; the check answers dangling-ref at /transitions/FINWAIT_2->TIMEWAIT/to with the fix to TIME_WAIT, that reply goes back once, and the second answer, drawn here, checks clean.",
  format: "json",
  text: second,
  data: [data("genui-answers.json"), data("rfc9293-figure5.txt")],
  code: code("genui-paste-text.ts")
})
