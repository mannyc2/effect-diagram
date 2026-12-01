// A broken diagram for each place in packages/effect-diagram/src that writes a problem's `change`, each found by
// `Answers.problemsOf` with that change and mended by `Answers.fixed`: Mermaid where its grammar reads the broken
// model, otherwise JSON of the model with its type named. `site` is the line of the change's `{ path, value }` at
// b58354e6, a name that stays as the lines move; a helper several call has a diagram for each caller, named in the
// comment above it. A change built at one line and put on its problem at another is listed at the first:
// DrawingCheck.ts:506 (put on at :532), GitGraph's (thrown through `stop` at :298 and put on at :496), and the sixth
// argument of Problem's `error` and `warning` (Problem.ts:73). The drill's kept runs sent no text with a change: none
// of the 41 texts in the 12 runs of the pilot round has one, at the room the call gave or at the one `fix` checks in.
//
// No text reaches these sites, since the type's Schema refuses the model before its check runs and its Mermaid
// grammar refuses or clamps the value:
//   src/types/GitGraph.ts:508 (gitgraph-order): GitGraphSchema's order is Schema.Int, and the Mermaid grammar reads `order:` as an INT token, so no read model has a fractional order
//   src/types/Packet.ts:141 (packet-row-width): PacketSchema's bitsPerRow is an Int of at least 1, and the Mermaid reader floors config's bitsPerRow and clamps it to 1..4096
//   src/types/Packet.ts:153 (packet-field-width): PacketSchema's bits is an Int of at least 1, and the Mermaid grammar refuses a field of 0 bits or one that ends before it starts
//   src/types/Pie.ts:104 (pie-ring): PieSchema checks ring with isBetween(RING), and the Mermaid reader drops a donutHole outside it
//   src/types/Pie.ts:107 (pie-label-at): PieSchema checks labelAt with isBetween(LABEL_AT), and the Mermaid reader drops a textPosition outside it
//   src/types/Quadrant.ts:96 (quadrant-range): QuadrantSchema checks x and y with isBetween(UNIT), and the Mermaid grammar refuses a point outside 0 to 1
//   src/types/Wardley.ts:252 (out-of-range): WardleySchema checks every place with isBetween(PERCENT), and the Mermaid grammar refuses a number outside 0 to 1 or 0 to 100

export const BROKEN: ReadonlyArray<Readonly<{ site: string; code: string; type?: string; text: string }>> = [
  {
    site: "src/internal/check/ModelCheck.ts:31",
    code: "missing-lane",
    type: "flowchart",
    text: "{\"title\":\"Orders\",\"lanes\":[{\"id\":\"sales\",\"label\":\"Sales\"},{\"id\":\"warehouse\",\"label\":\"Warehouse\"}],\"nodes\":[{\"id\":\"take\",\"label\":\"Take order\",\"lane\":\"sales\"},{\"id\":\"ship\",\"label\":\"Ship it\",\"lane\":\"warehose\"}],\"edges\":[{\"from\":\"take\",\"to\":\"ship\"}]}"
  },
  {
    site: "src/internal/check/ModelCheck.ts:135",
    code: "missing-band",
    type: "flowchart",
    text: "{\"title\":\"Orders\",\"lanes\":[{\"id\":\"sales\",\"label\":\"Sales\"}],\"bands\":[{\"id\":\"web\",\"label\":\"Web\"},{\"id\":\"erp\",\"label\":\"ERP\"}],\"nodes\":[{\"id\":\"take\",\"label\":\"Take order\",\"lane\":\"sales\",\"band\":\"web\"},{\"id\":\"bill\",\"label\":\"Bill\",\"lane\":\"sales\",\"band\":\"epr\"}],\"edges\":[{\"from\":\"take\",\"to\":\"bill\"}],\"layout\":{\"type\":\"columns\"}}"
  },
  {
    site: "src/internal/check/ModelCheck.ts:195",
    code: "missing-node",
    type: "flowchart",
    text: "{\"title\":\"Orders\",\"nodes\":[{\"id\":\"cart\",\"label\":\"Cart\"},{\"id\":\"pay\",\"label\":\"Pay\"}],\"edges\":[{\"from\":\"cart\",\"to\":\"paay\"}]}"
  },
  // layout.at of a pinned layout
  {
    site: "src/internal/check/ModelCheck.ts:261",
    code: "unknown-node",
    type: "flowchart",
    text: "{\"title\":\"Orders\",\"nodes\":[{\"id\":\"cart\",\"label\":\"Cart\"},{\"id\":\"pay\",\"label\":\"Pay\"}],\"edges\":[{\"from\":\"cart\",\"to\":\"pay\"}],\"layout\":{\"type\":\"pinned\",\"at\":{\"cart\":{\"x\":80,\"y\":60},\"paay\":{\"x\":280,\"y\":60}}}}"
  },
  // layout.widths of a columns layout
  {
    site: "src/internal/check/ModelCheck.ts:261",
    code: "unknown-lane",
    type: "flowchart",
    text: "{\"title\":\"Orders\",\"lanes\":[{\"id\":\"sales\",\"label\":\"Sales\"},{\"id\":\"warehouse\",\"label\":\"Warehouse\"}],\"nodes\":[{\"id\":\"take\",\"label\":\"Take order\",\"lane\":\"sales\"},{\"id\":\"ship\",\"label\":\"Ship it\",\"lane\":\"warehouse\"}],\"edges\":[{\"from\":\"take\",\"to\":\"ship\"}],\"layout\":{\"type\":\"columns\",\"widths\":{\"sales\":200,\"warehose\":240}}}"
  },
  // layout.hub of an along layout
  {
    site: "src/internal/check/ModelCheck.ts:306",
    code: "missing-node",
    type: "flowchart",
    text: "{\"title\":\"Orders\",\"nodes\":[{\"id\":\"hub\",\"label\":\"Hub\"},{\"id\":\"a\",\"label\":\"A\"},{\"id\":\"b\",\"label\":\"B\"}],\"edges\":[{\"from\":\"hub\",\"to\":\"a\"},{\"from\":\"hub\",\"to\":\"b\"}],\"layout\":{\"type\":\"along\",\"track\":\"circle\",\"hub\":\"hubb\"}}"
  },
  {
    site: "src/internal/check/ModelCheck.ts:381",
    code: "missing-group",
    type: "flowchart",
    text: "{\"title\":\"Orders\",\"groups\":[{\"id\":\"checkout\",\"label\":\"Checkout\"}],\"nodes\":[{\"id\":\"cart\",\"label\":\"Cart\",\"group\":\"checkout\"},{\"id\":\"pay\",\"label\":\"Pay\",\"group\":\"chekout\"}],\"edges\":[{\"from\":\"cart\",\"to\":\"pay\"}]}"
  },
  {
    site: "src/internal/check/ModelCheck.ts:516",
    code: "unknown-kind",
    type: "flowchart",
    text: "{\"title\":\"Orders\",\"kinds\":[{\"id\":\"person\",\"label\":\"Person\"},{\"id\":\"system\",\"label\":\"System\"}],\"nodes\":[{\"id\":\"buyer\",\"label\":\"Buyer\",\"kind\":\"persn\"},{\"id\":\"shop\",\"label\":\"Shop\",\"kind\":\"system\"}],\"edges\":[{\"from\":\"buyer\",\"to\":\"shop\"}]}"
  },
  {
    site: "src/internal/check/DrawingCheck.ts:506",
    code: "overlap",
    type: "flowchart",
    text: "{\"title\":\"Orders\",\"nodes\":[{\"id\":\"cart\",\"label\":\"Cart\"},{\"id\":\"pay\",\"label\":\"Pay\"},{\"id\":\"ship\",\"label\":\"Ship\"}],\"edges\":[{\"from\":\"cart\",\"to\":\"pay\"},{\"from\":\"pay\",\"to\":\"ship\"}],\"layout\":{\"type\":\"pinned\",\"at\":{\"cart\":{\"x\":80,\"y\":60},\"pay\":{\"x\":100,\"y\":70},\"ship\":{\"x\":400,\"y\":60}}}}"
  },
  {
    site: "src/internal/check/DrawingCheck.ts:506",
    code: "off-plane",
    type: "flowchart",
    text: "{\"title\":\"Orders\",\"nodes\":[{\"id\":\"cart\",\"label\":\"Cart\"},{\"id\":\"pay\",\"label\":\"Pay\"}],\"edges\":[{\"from\":\"cart\",\"to\":\"pay\"}],\"layout\":{\"type\":\"pinned\",\"at\":{\"cart\":{\"x\":80,\"y\":60},\"pay\":{\"x\":-40,\"y\":60}}}}"
  },
  {
    site: "src/internal/check/DrawingCheck.ts:506",
    code: "frame-covers-node",
    type: "flowchart",
    text: "{\"title\":\"Orders\",\"groups\":[{\"id\":\"checkout\",\"label\":\"Checkout\"}],\"nodes\":[{\"id\":\"cart\",\"label\":\"Cart\",\"group\":\"checkout\"},{\"id\":\"pay\",\"label\":\"Pay\",\"group\":\"checkout\"},{\"id\":\"ship\",\"label\":\"Ship\"}],\"edges\":[{\"from\":\"cart\",\"to\":\"pay\"},{\"from\":\"pay\",\"to\":\"ship\"}],\"layout\":{\"type\":\"pinned\",\"at\":{\"cart\":{\"x\":80,\"y\":80},\"pay\":{\"x\":320,\"y\":80},\"ship\":{\"x\":200,\"y\":80}}}}"
  },
  // a line after one a collapsed group leaves out, its path moved from the diagram placed to the one written
  {
    site: "src/picture/Picture.ts:352",
    code: "missing-node",
    type: "flowchart",
    text: "{\"title\":\"Orders\",\"groups\":[{\"id\":\"checkout\",\"label\":\"Checkout\",\"collapsed\":true}],\"nodes\":[{\"id\":\"cart\",\"label\":\"Cart\",\"group\":\"checkout\"},{\"id\":\"pay\",\"label\":\"Pay\",\"group\":\"checkout\"},{\"id\":\"ship\",\"label\":\"Ship\"},{\"id\":\"done\",\"label\":\"Done\"}],\"edges\":[{\"from\":\"cart\",\"to\":\"pay\"},{\"from\":\"ship\",\"to\":\"donne\"},{\"from\":\"pay\",\"to\":\"ship\"}]}"
  },
  {
    site: "src/types/Flowchart.ts:971",
    code: "collapsed-node",
    type: "flowchart",
    text: "{\"title\":\"Orders\",\"groups\":[{\"id\":\"checkout\",\"label\":\"Checkout\",\"collapsed\":true}],\"nodes\":[{\"id\":\"cart\",\"label\":\"Cart\",\"group\":\"checkout\"},{\"id\":\"pay\",\"label\":\"Pay\",\"group\":\"checkout\"},{\"id\":\"ship\",\"label\":\"Ship\"}],\"edges\":[{\"from\":\"pay\",\"to\":\"ship\"}],\"steps\":[{\"nodes\":[\"pay\"],\"note\":\"The buyer pays\"},{\"nodes\":[\"ship\"],\"note\":\"The order ships\"}]}"
  },
  // src/types/State.ts:223, a transition's end
  {
    site: "src/internal/check/GraphCheck.ts:46",
    code: "missing-state",
    type: "state",
    text: "{\"title\":\"\",\"direction\":\"TB\",\"states\":[{\"id\":\"Idle\",\"label\":\"Idle\",\"details\":[],\"kind\":\"state\",\"classes\":[]},{\"id\":\"Busy\",\"label\":\"Busy\",\"details\":[],\"kind\":\"state\",\"classes\":[]}],\"transitions\":[{\"from\":\"Idle\",\"to\":\"Bussy\"}],\"classes\":[]}"
  },
  // src/types/Class.ts:204, a note's class
  {
    site: "src/internal/check/GraphCheck.ts:46",
    code: "missing-class",
    text: "classDiagram\n  class Customer\n  class Order\n  Customer --> Order : places\n  note for Ordr \"Paid by card\"\n"
  },
  // src/types/Class.ts:183, a class's namespace
  {
    site: "src/internal/check/GraphCheck.ts:46",
    code: "missing-namespace",
    type: "class",
    text: "{\"title\":\"\",\"direction\":\"TB\",\"classes\":[{\"id\":\"Customer\",\"label\":\"Customer\",\"annotations\":[],\"attributes\":[],\"methods\":[],\"classes\":[]},{\"id\":\"Order\",\"label\":\"Order\",\"annotations\":[],\"attributes\":[],\"methods\":[],\"classes\":[],\"parent\":\"Shopp\"}],\"relations\":[{\"from\":\"Customer\",\"to\":\"Order\",\"start\":\"none\",\"end\":\"arrow\",\"line\":\"solid\",\"label\":\"places\"}],\"notes\":[],\"namespaces\":[{\"id\":\"Shop\",\"label\":\"Shop\"}],\"styles\":[]}"
  },
  // src/types/Er.ts:160, a relationship's end
  {
    site: "src/internal/check/GraphCheck.ts:46",
    code: "missing-entity",
    type: "er",
    text: "{\"title\":\"\",\"direction\":\"TB\",\"entities\":[{\"id\":\"CUSTOMER\",\"label\":\"CUSTOMER\",\"attributes\":[],\"classes\":[]},{\"id\":\"ORDER\",\"label\":\"ORDER\",\"attributes\":[],\"classes\":[]}],\"relationships\":[{\"from\":\"CUSTOMER\",\"to\":\"ORDERS\",\"label\":\"places\",\"identifying\":true,\"fromCardinality\":\"only-one\",\"toCardinality\":\"zero-or-more\"}],\"frames\":[],\"styles\":[]}"
  },
  // src/types/Er.ts:144, an entity's frame
  {
    site: "src/internal/check/GraphCheck.ts:46",
    code: "missing-frame",
    type: "er",
    text: "{\"title\":\"\",\"direction\":\"TB\",\"entities\":[{\"id\":\"CUSTOMER\",\"label\":\"CUSTOMER\",\"attributes\":[],\"classes\":[],\"parent\":\"sales\"},{\"id\":\"ORDER\",\"label\":\"ORDER\",\"attributes\":[],\"classes\":[],\"parent\":\"sale\"}],\"relationships\":[{\"from\":\"CUSTOMER\",\"to\":\"ORDER\",\"label\":\"places\",\"identifying\":true,\"fromCardinality\":\"only-one\",\"toCardinality\":\"zero-or-more\"}],\"frames\":[{\"id\":\"sales\",\"label\":\"Sales\",\"classes\":[]}],\"styles\":[]}"
  },
  // src/types/Usecase.ts:334, a use case's boundary
  {
    site: "src/internal/check/GraphCheck.ts:46",
    code: "missing-boundary",
    type: "usecase",
    text: "{\"title\":\"\",\"direction\":\"LR\",\"actors\":[{\"id\":\"Customer\",\"label\":\"Customer\",\"kind\":\"normal\",\"business\":false,\"classes\":[]}],\"useCases\":[{\"id\":\"Checkout\",\"label\":\"Place order\",\"shape\":\"ellipse\",\"business\":false,\"parent\":\"Shopp\",\"classes\":[]}],\"boundaries\":[{\"id\":\"Shop\",\"label\":\"Shop\",\"kind\":\"rect\",\"classes\":[]}],\"jsons\":[],\"notes\":[],\"relationships\":[{\"from\":\"Customer\",\"to\":\"Checkout\",\"type\":\"association\",\"arrow\":\"arrow\",\"length\":1,\"classes\":[]}],\"styles\":[]}"
  },
  // src/types/Usecase.ts:342, a relationship's end
  {
    site: "src/internal/check/GraphCheck.ts:46",
    code: "missing-part",
    type: "usecase",
    text: "{\"title\":\"\",\"direction\":\"LR\",\"actors\":[{\"id\":\"Customer\",\"label\":\"Customer\",\"kind\":\"normal\",\"business\":false,\"classes\":[]}],\"useCases\":[{\"id\":\"Checkout\",\"label\":\"Place order\",\"shape\":\"ellipse\",\"business\":false,\"parent\":\"Shop\",\"classes\":[]}],\"boundaries\":[{\"id\":\"Shop\",\"label\":\"Shop\",\"kind\":\"rect\",\"classes\":[]}],\"jsons\":[],\"notes\":[],\"relationships\":[{\"from\":\"Customer\",\"to\":\"Checkot\",\"type\":\"association\",\"arrow\":\"arrow\",\"length\":1,\"classes\":[]}],\"styles\":[]}"
  },
  // src/types/Requirement.ts:151, a relation's end
  {
    site: "src/internal/check/GraphCheck.ts:46",
    code: "unknown-end",
    text: "requirementDiagram\n  requirement pay_req {\n    id: 1\n    text: Orders are paid online.\n    risk: high\n    verifymethod: test\n  }\n  element checkout {\n    type: service\n  }\n  checkout - satisfies -> pay_reqq\n"
  },
  {
    site: "src/types/State.ts:194",
    code: "parent-not-composite",
    type: "state",
    text: "{\"title\":\"\",\"direction\":\"TB\",\"states\":[{\"id\":\"Busy\",\"label\":\"Busy\",\"details\":[],\"kind\":\"state\",\"classes\":[]},{\"id\":\"Working\",\"label\":\"Working\",\"details\":[],\"kind\":\"state\",\"classes\":[],\"parent\":\"Busy\"},{\"id\":\"Idle\",\"label\":\"Idle\",\"details\":[],\"kind\":\"state\",\"classes\":[]}],\"transitions\":[{\"from\":\"Idle\",\"to\":\"Busy\"}],\"classes\":[]}"
  },
  {
    site: "src/types/Agentflow.ts:150",
    code: "unknown-flow",
    type: "agentflow",
    text: "{\"title\":\"Release notes\",\"direction\":\"right\",\"steps\":[{\"id\":\"draft\",\"label\":\"Draft the notes\",\"kind\":\"task\",\"flow\":\"writr\"},{\"id\":\"check\",\"label\":\"Check the claims\",\"kind\":\"task\"}],\"flows\":[{\"id\":\"writer\",\"label\":\"Drafting Agent\"}],\"lines\":[{\"from\":\"draft\",\"to\":\"check\",\"semantic\":\"sequence\"}]}"
  },
  {
    site: "src/types/Agentflow.ts:180",
    code: "unknown-end",
    type: "agentflow",
    text: "{\"title\":\"Release notes\",\"direction\":\"right\",\"steps\":[{\"id\":\"draft\",\"label\":\"Draft the notes\",\"kind\":\"task\",\"flow\":\"writer\"},{\"id\":\"check\",\"label\":\"Check the claims\",\"kind\":\"task\"}],\"flows\":[{\"id\":\"writer\",\"label\":\"Drafting Agent\"}],\"lines\":[{\"from\":\"draft\",\"to\":\"chek\",\"semantic\":\"sequence\"}]}"
  },
  {
    site: "src/types/Agentflow.ts:205",
    code: "connector-unresolved",
    text: "agentflow-beta LR\n  connector github[\"GitHub\"]\n  file[\"create_issue\"]@{ shape: tool, connectorRef: \"githb.create_issue\" }\n  draft[\"Draft the bug\"]@{ shape: task }\n  draft --> file\n"
  },
  {
    site: "src/types/Architecture.ts:196",
    code: "parent-unknown",
    type: "architecture",
    text: "{\"groups\":[{\"id\":\"cloud\"}],\"services\":[{\"id\":\"api\",\"in\":\"clod\"},{\"id\":\"db\",\"in\":\"cloud\"}],\"edges\":[{\"from\":{\"id\":\"api\",\"side\":\"R\"},\"to\":{\"id\":\"db\",\"side\":\"L\"}}],\"aligns\":[],\"junctions\":[]}"
  },
  {
    site: "src/types/Architecture.ts:196",
    code: "edge-unknown",
    type: "architecture",
    text: "{\"groups\":[{\"id\":\"cloud\"}],\"services\":[{\"id\":\"api\",\"in\":\"cloud\"},{\"id\":\"db\",\"in\":\"cloud\"}],\"edges\":[{\"from\":{\"id\":\"api\",\"side\":\"R\"},\"to\":{\"id\":\"dbb\",\"side\":\"L\"}}],\"aligns\":[],\"junctions\":[]}"
  },
  {
    site: "src/types/Architecture.ts:196",
    code: "align-unknown",
    type: "architecture",
    text: "{\"groups\":[{\"id\":\"cloud\"}],\"services\":[{\"id\":\"api\",\"in\":\"cloud\"},{\"id\":\"db\",\"in\":\"cloud\"},{\"id\":\"web\",\"in\":\"cloud\"}],\"edges\":[{\"from\":{\"id\":\"api\",\"side\":\"R\"},\"to\":{\"id\":\"db\",\"side\":\"L\"}}],\"aligns\":[{\"direction\":\"row\",\"members\":[\"api\",\"webb\"]}],\"junctions\":[]}"
  },
  // its change's value is undefined, which sets the key to undefined, as Schema.optional takes
  {
    site: "src/types/Architecture.ts:203",
    code: "in-itself",
    type: "architecture",
    text: "{\"groups\":[{\"id\":\"cloud\"},{\"id\":\"vpc\",\"in\":\"vpc\"}],\"services\":[{\"id\":\"api\",\"in\":\"cloud\"},{\"id\":\"db\",\"in\":\"cloud\"}],\"edges\":[{\"from\":{\"id\":\"api\",\"side\":\"R\"},\"to\":{\"id\":\"db\",\"side\":\"L\"}}],\"aligns\":[],\"junctions\":[]}"
  },
  // its change's value is undefined, as in-itself's
  {
    site: "src/types/Architecture.ts:215",
    code: "parent-not-group",
    type: "architecture",
    text: "{\"groups\":[{\"id\":\"cloud\"}],\"services\":[{\"id\":\"api\",\"in\":\"cloud\"},{\"id\":\"db\",\"in\":\"api\"}],\"edges\":[{\"from\":{\"id\":\"api\",\"side\":\"R\"},\"to\":{\"id\":\"db\",\"side\":\"L\"}}],\"aligns\":[],\"junctions\":[]}"
  },
  // its change's value is undefined, as in-itself's; Mermaid's grammar refuses the flag as it reads
  {
    site: "src/types/Architecture.ts:247",
    code: "edge-group-border",
    type: "architecture",
    text: "{\"groups\":[{\"id\":\"cloud\"}],\"services\":[{\"id\":\"api\",\"in\":\"cloud\"},{\"id\":\"db\",\"in\":\"cloud\"}],\"edges\":[{\"from\":{\"id\":\"api\",\"side\":\"R\",\"group\":true},\"to\":{\"id\":\"db\",\"side\":\"L\"}}],\"aligns\":[],\"junctions\":[]}"
  },
  {
    site: "src/types/Block.ts:152",
    code: "unknown-class",
    text: "block-beta\n  columns 2\n  web[\"Web\"] db[\"Database\"]\n  web --> db\n  classDef hot fill:#f96\n  class db hott\n"
  },
  {
    site: "src/types/Block.ts:170",
    code: "unknown-end",
    type: "block",
    text: "{\"title\":\"\",\"columns\":2,\"items\":[{\"type\":\"block\",\"id\":\"web\",\"label\":\"Web\"},{\"type\":\"block\",\"id\":\"db\",\"label\":\"Database\"}],\"links\":[{\"from\":\"web\",\"to\":\"dbb\",\"arrow\":\"end\"}],\"classes\":{}}"
  },
  {
    site: "src/types/C4.ts:132",
    code: "unknown-boundary",
    type: "c4",
    text: "{\"title\":\"\",\"level\":\"context\",\"elements\":[{\"id\":\"customer\",\"label\":\"Customer\",\"kind\":\"person\"},{\"id\":\"app\",\"label\":\"Banking app\",\"kind\":\"system\",\"boundary\":\"bnk\"}],\"boundaries\":[{\"id\":\"bank\",\"label\":\"Bank\",\"kind\":\"boundary\"}],\"relations\":[{\"from\":\"customer\",\"to\":\"app\",\"label\":\"uses\"}],\"elementsInRow\":4,\"boundariesInRow\":2}"
  },
  {
    site: "src/types/C4.ts:162",
    code: "unknown-end",
    text: "C4Context\n  title Internet banking\n  Person(customer, \"Customer\")\n  System(bank, \"Banking system\")\n  Rel(customer, bnk, \"Uses\")\n"
  },
  {
    site: "src/types/Cynefin.ts:157",
    code: "domain-twice",
    type: "cynefin",
    text: "{\"title\":\"Incident response\",\"domains\":[{\"name\":\"complex\",\"items\":[\"Investigate root cause\"]},{\"name\":\"clear\",\"items\":[\"Restart service\"]},{\"name\":\"complex\",\"items\":[\"Run chaos experiment\"]}],\"transitions\":[]}"
  },
  {
    site: "src/types/Cynefin.ts:170",
    code: "empty-item",
    text: "cynefin-beta\n  title Incident response\n  complex\n    \"Investigate root cause\"\n    \"\"\n  clear\n    \"Restart service\"\n"
  },
  {
    site: "src/types/Cynefin.ts:182",
    code: "confusion-overflow",
    text: "cynefin-beta\n  title Incident response\n  confusion\n    \"Unknown failure mode\"\n    \"Alerts disagree\"\n    \"No owner\"\n    \"Logs missing\"\n"
  },
  {
    site: "src/types/Cynefin.ts:195",
    code: "move-to-itself",
    type: "cynefin",
    text: "{\"title\":\"Strategy\",\"domains\":[{\"name\":\"complex\",\"items\":[\"Market research\"]},{\"name\":\"clear\",\"items\":[\"Standard pricing\"]}],\"transitions\":[{\"from\":\"complex\",\"to\":\"clear\",\"label\":\"Pattern found\"},{\"from\":\"clear\",\"to\":\"clear\"}]}"
  },
  {
    site: "src/types/EventModeling.ts:279",
    code: "eventmodeling-source",
    type: "eventmodeling",
    text: "{\"title\":\"Cart\",\"entities\":[],\"frames\":[{\"id\":\"01\",\"reset\":false,\"kind\":\"ui\",\"entity\":\"CartUI\",\"sources\":[]},{\"id\":\"02\",\"reset\":false,\"kind\":\"command\",\"entity\":\"AddItem\",\"sources\":[\"1\"]}],\"data\":[],\"notes\":[],\"specifications\":[]}"
  },
  {
    site: "src/types/EventModeling.ts:279",
    code: "eventmodeling-data",
    type: "eventmodeling",
    text: "{\"title\":\"Cart\",\"entities\":[],\"frames\":[{\"id\":\"01\",\"reset\":false,\"kind\":\"ui\",\"entity\":\"CartUI\",\"sources\":[],\"ref\":\"Crt\"},{\"id\":\"02\",\"reset\":false,\"kind\":\"command\",\"entity\":\"AddItem\",\"sources\":[\"01\"]}],\"data\":[{\"name\":\"Cart\",\"value\":\"{ \\\"items\\\": [] }\"}],\"notes\":[],\"specifications\":[]}"
  },
  {
    site: "src/types/EventModeling.ts:279",
    code: "eventmodeling-note",
    type: "eventmodeling",
    text: "{\"title\":\"Cart\",\"entities\":[],\"frames\":[{\"id\":\"01\",\"reset\":false,\"kind\":\"ui\",\"entity\":\"CartUI\",\"sources\":[]},{\"id\":\"02\",\"reset\":false,\"kind\":\"command\",\"entity\":\"AddItem\",\"sources\":[\"01\"]}],\"data\":[],\"notes\":[{\"frame\":\"2\",\"text\":\"Adds one item at a time\"}],\"specifications\":[]}"
  },
  {
    site: "src/types/EventModeling.ts:279",
    code: "eventmodeling-specification",
    type: "eventmodeling",
    text: "{\"title\":\"Cart\",\"entities\":[],\"frames\":[{\"id\":\"01\",\"reset\":false,\"kind\":\"ui\",\"entity\":\"CartUI\",\"sources\":[]},{\"id\":\"02\",\"reset\":false,\"kind\":\"command\",\"entity\":\"AddItem\",\"sources\":[\"01\"]}],\"data\":[],\"notes\":[],\"specifications\":[{\"frame\":\"2\",\"given\":[],\"when\":[],\"then\":[]}]}"
  },
  {
    site: "src/types/Gantt.ts:640",
    code: "id-unknown",
    text: "gantt\n  title Release\n  dateFormat YYYY-MM-DD\n  section Work\n  Review :review, 2026-01-05, 3d\n  Write notes :write, after reviw, 2d\n"
  },
  {
    site: "src/types/GitGraph.ts:318",
    code: "gitgraph-checkout",
    type: "gitGraph",
    text: "{\"title\":\"\",\"direction\":\"LR\",\"mainBranchName\":\"main\",\"mainBranchOrder\":0,\"showBranches\":true,\"showCommitLabel\":true,\"rotateCommitLabel\":true,\"parallelCommits\":false,\"ops\":[{\"op\":\"commit\",\"message\":\"\",\"tags\":[]},{\"op\":\"branch\",\"name\":\"develop\"},{\"op\":\"commit\",\"message\":\"\",\"tags\":[]},{\"op\":\"checkout\",\"branch\":\"main\"},{\"op\":\"commit\",\"message\":\"\",\"tags\":[]},{\"op\":\"checkout\",\"branch\":\"develp\"},{\"op\":\"commit\",\"message\":\"\",\"tags\":[]}]}"
  },
  // a branch merged that doesn't exist
  {
    site: "src/types/GitGraph.ts:381",
    code: "gitgraph-merge",
    type: "gitGraph",
    text: "{\"title\":\"\",\"direction\":\"LR\",\"mainBranchName\":\"main\",\"mainBranchOrder\":0,\"showBranches\":true,\"showCommitLabel\":true,\"rotateCommitLabel\":true,\"parallelCommits\":false,\"ops\":[{\"op\":\"commit\",\"message\":\"\",\"tags\":[]},{\"op\":\"branch\",\"name\":\"develop\"},{\"op\":\"commit\",\"message\":\"\",\"tags\":[]},{\"op\":\"checkout\",\"branch\":\"main\"},{\"op\":\"commit\",\"message\":\"\",\"tags\":[]},{\"op\":\"merge\",\"branch\":\"develp\",\"tags\":[]}]}"
  },
  // a merge with the id of another commit. Its change's value is undefined, which sets the key, and the Merge Schema's optionalKey id refuses an undefined, so fixed makes none today
  {
    site: "src/types/GitGraph.ts:388",
    code: "gitgraph-merge",
    type: "gitGraph",
    text: "{\"title\":\"\",\"direction\":\"LR\",\"mainBranchName\":\"main\",\"mainBranchOrder\":0,\"showBranches\":true,\"showCommitLabel\":true,\"rotateCommitLabel\":true,\"parallelCommits\":false,\"ops\":[{\"op\":\"commit\",\"id\":\"base\",\"message\":\"\",\"tags\":[]},{\"op\":\"branch\",\"name\":\"develop\"},{\"op\":\"commit\",\"id\":\"feature\",\"message\":\"\",\"tags\":[]},{\"op\":\"checkout\",\"branch\":\"main\"},{\"op\":\"commit\",\"id\":\"trunk\",\"message\":\"\",\"tags\":[]},{\"op\":\"merge\",\"branch\":\"develop\",\"id\":\"base\",\"tags\":[]}]}"
  },
  // a commit picked that isn't one
  {
    site: "src/types/GitGraph.ts:413",
    code: "gitgraph-cherry-pick",
    type: "gitGraph",
    text: "{\"title\":\"\",\"direction\":\"LR\",\"mainBranchName\":\"main\",\"mainBranchOrder\":0,\"showBranches\":true,\"showCommitLabel\":true,\"rotateCommitLabel\":true,\"parallelCommits\":false,\"ops\":[{\"op\":\"commit\",\"id\":\"base\",\"message\":\"\",\"tags\":[]},{\"op\":\"branch\",\"name\":\"develop\"},{\"op\":\"commit\",\"id\":\"feature\",\"message\":\"\",\"tags\":[]},{\"op\":\"checkout\",\"branch\":\"main\"},{\"op\":\"commit\",\"id\":\"trunk\",\"message\":\"\",\"tags\":[]},{\"op\":\"cherryPick\",\"id\":\"featur\",\"tags\":[]}]}"
  },
  // the parent a merge commit is picked against
  {
    site: "src/types/GitGraph.ts:428",
    code: "gitgraph-cherry-pick",
    type: "gitGraph",
    text: "{\"title\":\"\",\"direction\":\"LR\",\"mainBranchName\":\"main\",\"mainBranchOrder\":0,\"showBranches\":true,\"showCommitLabel\":true,\"rotateCommitLabel\":true,\"parallelCommits\":false,\"ops\":[{\"op\":\"commit\",\"id\":\"base\",\"message\":\"\",\"tags\":[]},{\"op\":\"branch\",\"name\":\"dev\"},{\"op\":\"commit\",\"id\":\"feature\",\"message\":\"\",\"tags\":[]},{\"op\":\"checkout\",\"branch\":\"main\"},{\"op\":\"commit\",\"id\":\"trunk\",\"message\":\"\",\"tags\":[]},{\"op\":\"merge\",\"branch\":\"dev\",\"id\":\"joined\",\"tags\":[]},{\"op\":\"branch\",\"name\":\"fix\"},{\"op\":\"commit\",\"id\":\"patch\",\"message\":\"\",\"tags\":[]},{\"op\":\"cherryPick\",\"id\":\"joined\",\"parent\":\"featur\",\"tags\":[]}]}"
  },
  {
    site: "src/types/Journey.ts:107",
    code: "journey-score",
    text: "journey\n  title Checkout\n  section Pay\n    Enter card: good: Buyer\n    Confirm: 4: Buyer\n"
  },
  {
    site: "src/types/Journey.ts:117",
    code: "journey-score-range",
    text: "journey\n  title Checkout\n  section Pay\n    Enter card: 7: Buyer\n    Confirm: 4: Buyer\n"
  },
  {
    site: "src/types/Kanban.ts:119",
    code: "kanban-column-width",
    type: "kanban",
    text: "{\"title\":\"Release\",\"columns\":[{\"id\":\"todo\",\"label\":\"To do\",\"cards\":[{\"id\":\"notes\",\"label\":\"Write the notes\"}]},{\"id\":\"done\",\"label\":\"Done\",\"cards\":[]}],\"columnWidth\":40}"
  },
  {
    site: "src/types/Kanban.ts:154",
    code: "kanban-priority",
    text: "kanban\n  todo[To do]\n    notes[Write the notes]@{ priority: 'Hgh' }\n  done[Done]\n    review[Review the diff]\n"
  },
  {
    site: "src/types/Mindmap.ts:118",
    code: "mindmap-node-width",
    type: "mindmap",
    text: "{\"title\":\"\",\"root\":{\"id\":\"Release\",\"text\":\"Release\",\"shape\":\"none\",\"children\":[{\"id\":\"Notes\",\"text\":\"Notes\",\"shape\":\"none\",\"children\":[]},{\"id\":\"Tests\",\"text\":\"Tests\",\"shape\":\"none\",\"children\":[]}]},\"maxNodeWidth\":5000}"
  },
  {
    site: "src/types/Quadrant.ts:107",
    code: "quadrant-class",
    text: "quadrantChart\n  x-axis Low reach --> High reach\n  y-axis Low effort --> High effort\n  Search:::hott: [0.3, 0.6]\n  Export: [0.7, 0.2]\n  classDef hot color: #ff0000\n"
  },
  {
    site: "src/types/Radar.ts:135",
    code: "radar-ticks",
    type: "radar",
    text: "{\"title\":\"Skills\",\"axes\":[{\"id\":\"speed\",\"label\":\"Speed\"},{\"id\":\"care\",\"label\":\"Care\"},{\"id\":\"reach\",\"label\":\"Reach\"}],\"curves\":[{\"id\":\"ana\",\"label\":\"Ana\",\"values\":[4,3,5]}],\"ticks\":40}"
  },
  // a count whose most is below its least: the change keeps min as it is, so fix makes it five times and the problem is left
  {
    site: "src/types/Railroad.ts:307",
    code: "repetition-count",
    text: "railroad-abnf-beta\nword = 3*2ALPHA ;\n"
  },
  // a count that isn't whole
  {
    site: "src/types/Railroad.ts:307",
    code: "repetition-count",
    type: "railroad",
    text: "{\"notation\":\"abnf\",\"rules\":[{\"name\":\"digits\",\"definition\":{\"type\":\"repetition\",\"element\":{\"type\":\"terminal\",\"value\":\"0\"},\"min\":1.5}}]}"
  },
  // src/types/Sequence.ts:532, a note over a participant
  {
    site: "src/types/Sequence.ts:435",
    code: "unknown-participant",
    type: "sequence",
    text: "{\"participants\":[{\"id\":\"alice\"},{\"id\":\"bob\"}],\"items\":[{\"type\":\"message\",\"from\":\"alice\",\"to\":\"bob\",\"text\":\"Hello\"},{\"type\":\"note\",\"side\":\"over\",\"at\":[\"alise\"],\"text\":\"Waits\"}]}"
  },
  // src/types/Sequence.ts:500, a message in a block's branch
  {
    site: "src/types/Sequence.ts:435",
    code: "unknown-participant",
    type: "sequence",
    text: "{\"participants\":[{\"id\":\"Web\"},{\"id\":\"API\"},{\"id\":\"Bank\"}],\"items\":[{\"type\":\"message\",\"from\":\"Web\",\"to\":\"API\",\"text\":\"Pay\"},{\"type\":\"block\",\"kind\":\"alt\",\"label\":\"approved\",\"items\":[{\"type\":\"message\",\"from\":\"API\",\"to\":\"Bank\",\"text\":\"Charge\"}],\"branches\":[{\"label\":\"declined\",\"items\":[{\"type\":\"message\",\"from\":\"API\",\"to\":\"Webb\",\"text\":\"Declined\"}]}]}]}"
  },
  // src/types/Sequence.ts:476, a box's member
  {
    site: "src/types/Sequence.ts:435",
    code: "unknown-participant",
    type: "sequence",
    text: "{\"participants\":[{\"id\":\"Web\"},{\"id\":\"API\"},{\"id\":\"Bank\"}],\"boxes\":[{\"label\":\"Shop\",\"color\":\"Aqua\",\"members\":[\"Web\",\"APII\"]}],\"items\":[{\"type\":\"message\",\"from\":\"Web\",\"to\":\"API\",\"text\":\"Pay\"},{\"type\":\"message\",\"from\":\"API\",\"to\":\"Bank\",\"text\":\"Charge\"}]}"
  },
  {
    site: "src/types/Sequence.ts:510",
    code: "created-twice",
    type: "sequence",
    text: "{\"participants\":[{\"id\":\"Alice\"},{\"id\":\"Bob\"}],\"items\":[{\"type\":\"message\",\"from\":\"Alice\",\"to\":\"Bob\",\"text\":\"Hello\"},{\"type\":\"message\",\"from\":\"Alice\",\"to\":\"Bob\",\"text\":\"Welcome\",\"creates\":true}]}"
  },
  {
    site: "src/types/Treemap.ts:103",
    code: "treemap-class",
    text: "treemap-beta\n  \"Budget\"\n    \"Rent\": 1200:::hott\n    \"Food\": 400\n  classDef hot fill:#f96\n"
  },
  {
    site: "src/types/Treemap.ts:108",
    code: "treemap-negative",
    type: "treemap",
    text: "{\"roots\":[{\"name\":\"Budget\",\"children\":[{\"name\":\"Rent\",\"value\":1200},{\"name\":\"Refund\",\"value\":-50}]}]}"
  },
  {
    site: "src/types/Venn.ts:143",
    code: "venn-unknown-set",
    type: "venn",
    text: "{\"sets\":[{\"id\":\"Desirable\"},{\"id\":\"Feasible\"}],\"overlaps\":[{\"sets\":[\"Desirable\",\"Feasable\"]}]}"
  },
  {
    site: "src/types/Venn.ts:178",
    code: "venn-text-sets",
    type: "venn",
    text: "{\"sets\":[{\"id\":\"Cats\"},{\"id\":\"Dogs\"}],\"overlaps\":[{\"sets\":[\"Cats\",\"Dogs\"]}],\"texts\":[{\"id\":\"both\",\"in\":[\"Cats\",\"Dog\"]}]}"
  },
  {
    site: "src/types/Wardley.ts:298",
    code: "link-to-nowhere",
    type: "wardley",
    text: "{\"title\":\"Tea shop\",\"nodes\":[{\"id\":\"Tea\",\"label\":\"Tea\",\"kind\":\"component\",\"evolution\":60,\"visibility\":80},{\"id\":\"Cup\",\"label\":\"Cup\",\"kind\":\"component\",\"evolution\":70,\"visibility\":90},{\"id\":\"Kettle\",\"label\":\"Kettle\",\"kind\":\"pipeline-component\",\"evolution\":40,\"visibility\":50}],\"links\":[{\"source\":\"Cup\",\"target\":\"Tee\"}],\"trends\":[],\"pipelines\":[],\"annotations\":[],\"notes\":[],\"accelerators\":[],\"deaccelerators\":[]}"
  },
  {
    site: "src/types/Wardley.ts:316",
    code: "trend-of-nowhere",
    type: "wardley",
    text: "{\"title\":\"Tea shop\",\"nodes\":[{\"id\":\"Tea\",\"label\":\"Tea\",\"kind\":\"component\",\"evolution\":60,\"visibility\":80},{\"id\":\"Cup\",\"label\":\"Cup\",\"kind\":\"component\",\"evolution\":70,\"visibility\":90},{\"id\":\"Kettle\",\"label\":\"Kettle\",\"kind\":\"pipeline-component\",\"evolution\":40,\"visibility\":50}],\"links\":[{\"source\":\"Cup\",\"target\":\"Tea\"}],\"trends\":[{\"node\":\"Kettel\",\"evolution\":70}],\"pipelines\":[],\"annotations\":[],\"notes\":[],\"accelerators\":[],\"deaccelerators\":[]}"
  },
  {
    site: "src/types/Wardley.ts:316",
    code: "pipeline-of-nowhere",
    type: "wardley",
    text: "{\"title\":\"Tea shop\",\"nodes\":[{\"id\":\"Tea\",\"label\":\"Tea\",\"kind\":\"component\",\"evolution\":60,\"visibility\":80},{\"id\":\"Cup\",\"label\":\"Cup\",\"kind\":\"component\",\"evolution\":70,\"visibility\":90},{\"id\":\"Kettle\",\"label\":\"Kettle\",\"kind\":\"pipeline-component\",\"evolution\":40,\"visibility\":50}],\"links\":[{\"source\":\"Cup\",\"target\":\"Tea\"}],\"trends\":[],\"pipelines\":[{\"node\":\"Tee\",\"parts\":[\"Kettle\"]}],\"annotations\":[],\"notes\":[],\"accelerators\":[],\"deaccelerators\":[]}"
  },
  {
    site: "src/types/Wardley.ts:316",
    code: "part-of-nowhere",
    type: "wardley",
    text: "{\"title\":\"Tea shop\",\"nodes\":[{\"id\":\"Tea\",\"label\":\"Tea\",\"kind\":\"component\",\"evolution\":60,\"visibility\":80},{\"id\":\"Cup\",\"label\":\"Cup\",\"kind\":\"component\",\"evolution\":70,\"visibility\":90},{\"id\":\"Kettle\",\"label\":\"Kettle\",\"kind\":\"pipeline-component\",\"evolution\":40,\"visibility\":50}],\"links\":[{\"source\":\"Cup\",\"target\":\"Tea\"}],\"trends\":[],\"pipelines\":[{\"node\":\"Tea\",\"parts\":[\"Kettel\"]}],\"annotations\":[],\"notes\":[],\"accelerators\":[],\"deaccelerators\":[]}"
  }
]
