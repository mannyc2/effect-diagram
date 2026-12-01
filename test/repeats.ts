// The first drawing of where a package leaves a record, kept for the tests: a route with three steps in a row at
// one box, which share one marker, and a node with no source, drawn dashed.
import { Flowchart } from "effect-diagram/types"

const systems = {
  title: "The USPS systems that hold a record of a package",
  lanes: {
    Pay: { label: "Pay" },
    Document: { label: "Document" },
    Enter: { label: "Enter" },
    Process: { label: "Process" },
    Deliver: { label: "Deliver" },
    Settle: { label: "Settle" }
  },
  layout: {
    type: "columns",
    dividers: true,
    width: 164,
    gap: 16,
    row: 52,
    rowGap: 12,
    rows: { ptr: 3 },
    sizes: { nmats: { height: 68 }, ptr: { height: 64 } }
  },
  sources: "required",
  nodes: {
    eps: { label: "Enterprise Payment System", lane: "Pay", source: "pdf-eps-pc-postage" },
    nmats: { label: "National Meter Accounting and Tracking System", lane: "Pay", source: "oig-meter-activity" },
    postalone: { label: "PostalOne!", lane: "Document", source: "dmm-705" },
    ams: { label: "Address Management System", lane: "Deliver", source: "web-fr-sorn-address-files-2005" },
    webbats: { label: "WebBATS", lane: "Deliver", source: "oig-no-fee-po-boxes" },
    edw: { label: "Enterprise Data Warehouse", lane: "Settle", source: "oig-unadilla-meter" },
    adm: { label: "Accounting Data Mart", lane: "Settle", source: "pdf-f20a" },
    apat: { label: "Web APAT", lane: "Settle" },
    ptr: { label: "Product Tracking and Reporting (PTR)", lane: "Document", through: "Deliver", source: "pp-ptr" }
  }
} as const

const AFTER = [
  {
    nodes: ["ptr"],
    lane: "Process",
    note: "Each machine that scanned it, and the measurements it took.",
    source: "oig-package-verification-2026"
  },
  { nodes: ["ptr"], lane: "Deliver", note: "The delivery scan from the carrier’s handheld scanner.", source: "pp-ptr" },
  {
    nodes: ["edw"],
    lane: "Settle",
    note: "The transactions from delivery and the points of sale, for analysis.",
    source: "oig-unadilla-meter"
  }
] as const

export const permitAtBmeu = Flowchart.make({
  ...systems,
  route: true,
  steps: [
    {
      nodes: ["postalone"],
      lane: "Pay",
      note: "The mailer’s advance deposit account, which the postage is drawn from.",
      source: "oig-dormant-accounts-2014"
    },
    { nodes: ["postalone"], lane: "Document", note: "The mailing’s postage statement and documentation.", source: "dmm-705" },
    {
      nodes: ["postalone"],
      lane: "Enter",
      note: "The acceptance, at an office with PostalOne!’s acceptance functions.",
      source: "dmm-705"
    },
    ...AFTER
  ]
})

export const pcPostageAtCounter = Flowchart.make({
  ...systems,
  route: true,
  steps: [
    {
      nodes: ["eps"],
      lane: "Pay",
      note: "The mailer’s Enterprise Payment Account, which funds its PC Postage account.",
      source: "pdf-eps-pc-postage"
    },
    { nodes: ["ptr"], lane: "Document", note: "The label’s creation, its first tracking event.", source: "pp-ptr" },
    { nodes: ["ptr"], lane: "Enter", note: "The acceptance scan from the retail terminal.", source: "pp-ptr" },
    ...AFTER
  ]
})
