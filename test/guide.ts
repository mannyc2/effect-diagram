import { Flowchart } from "effect-diagram/types"

// The two flows the guide sketch drew on the board on Nov 9, 2026, as it wrote them. The first forks once and
// its branches never meet; the second has a box that two boxes lead to.

export const ship = Flowchart.make({
  title: "How USPS Ship settles a package’s postage",
  nodes: {
    manifest: { label: "The shipper sends its manifest", note: "each package’s postage and payment method" },
    charged: { label: "USPS Ship charges the postage", note: "on the day it processes the manifest" },
    scanned: { label: "Mail processing equipment scans each package", note: "USPS Ship looks for it in a manifest" },
    compared: { label: "What was captured is compared with the manifest", note: "to find any postage discrepancy" },
    adjusted: { label: "The shipper is charged or refunded", note: "a postage adjustment for the difference" },
    warning: { label: "An unmanifested warning", note: "assigned to a shipper by the Mailer ID in its barcode" },
    error: { label: "An unmanifested error", note: "when no manifest matches by the 7th of the next month" },
    collected: { label: "USPS collects the postage", note: "on the 16th of the next month" }
  },
  edges: [
    { from: "manifest", to: "charged" },
    { from: "charged", to: "scanned" },
    { from: "scanned", to: "compared", label: "in a manifest" },
    { from: "compared", to: "adjusted" },
    { from: "scanned", to: "warning", label: "in none" },
    { from: "warning", to: "error" },
    { from: "error", to: "collected" }
  ]
})

export const counterfeit = Flowchart.make({
  title: "Where USPS looks for counterfeit labels",
  nodes: {
    entry: { label: "Entry at a mail processing plant", note: "packages sampled there since April 2025" },
    sorting: { label: "Mail sorting equipment", note: "the Intercept Process since fiscal year 2023" },
    missed: { label: "Not caught", note: "it reaches its final delivery point" },
    found: { label: "Counterfeit postage found", note: "abandoned and disposed of at USPS’s discretion" }
  },
  edges: [
    { from: "entry", to: "sorting" },
    { from: "sorting", to: "missed", label: "missed" },
    { from: "sorting", to: "found", label: "intercepted" },
    { from: "entry", to: "found", label: "sampled" }
  ]
})

/** A flow in two lanes, as a page's stages are: a step both lanes share, a step in each, and a shared step again. */
export const lanes = Flowchart.make({
  title: "Two ways in",
  lanes: { retail: { label: "Retail" }, bmeu: { label: "BMEU" } },
  nodes: {
    start: { label: "Prepare the mailing", lane: "retail", through: "bmeu" },
    counter: { label: "Take it to the counter", lane: "retail" },
    dock: { label: "Take it to the dock", lane: "bmeu" },
    paid: { label: "Pay the postage", lane: "retail", through: "bmeu" }
  },
  edges: [
    { from: "start", to: "counter" },
    { from: "start", to: "dock" },
    { from: "counter", to: "paid" },
    { from: "dock", to: "paid" }
  ]
})
