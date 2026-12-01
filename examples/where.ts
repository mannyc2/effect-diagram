/**
 * Where a package leaves a record: the stages of its life as columns, the USPS systems that keep a record of it
 * as bands, and each record where the two meet, from public sources. How the postage was paid decides most of a
 * package's records, and how it was handed over decides the first scan. Every package with a tracking barcode
 * then leaves the same scans in Product Tracking and Reporting. A diagram shows one package's records, each with
 * what it holds for that package, or every record at once.
 *
 * @since 0.1.0
 */
import type { Flowchart } from "../src/types/index.ts"

const STAGES = {
  pay: "Pay",
  label: "Label",
  handover: "Hand over",
  sort: "Sort",
  deliver: "Deliver",
  settle: "Settle"
} as const

const SYSTEMS = {
  eps: "Enterprise Payment System",
  retail: "Retail Systems Software",
  postalone: "PostalOne!",
  nmats: "National Meter Accounting and Tracking System",
  ptr: "Product Tracking and Reporting",
  ship: "USPS Ship",
  apv: "Automated Package Verification",
  clickNShip: "Click-N-Ship"
} as const

type Stage = keyof typeof STAGES
type System = keyof typeof SYSTEMS

type RecordSpec = Readonly<{ label: string; band: System; lane: Stage; source: string }>

// Each record by the system that holds it and the stage that writes it, named for what it is.
const RECORDS = {
  epsPay: { label: "Enterprise Payment Account", band: "eps", lane: "pay", source: "pdf-eps-pc-postage" },
  epsSettle: { label: "Adjustment to the account", band: "eps", lane: "settle", source: "pdf-usps-ship-guide" },
  retailPay: { label: "Sale at the counter", band: "retail", lane: "pay", source: "oig-retail-systems-coop" },
  postalonePay: { label: "Advance deposit account", band: "postalone", lane: "pay", source: "oig-dormant-accounts-2014" },
  postaloneLabel: { label: "Postage statement", band: "postalone", lane: "label", source: "dmm-705" },
  postaloneHandover: { label: "Acceptance", band: "postalone", lane: "handover", source: "oig-dormant-accounts-2014" },
  nmatsPay: { label: "Meter reset", band: "nmats", lane: "pay", source: "oig-meter-activity" },
  nmatsLabel: { label: "What the label claims", band: "nmats", lane: "label", source: "oig-apv-2019" },
  ptrLabel: { label: "Label created", band: "ptr", lane: "label", source: "pdf-ptr2-scan-events" },
  ptrHandover: { label: "Accept or pickup scan", band: "ptr", lane: "handover", source: "pdf-ptr2-scan-events" },
  ptrSort: { label: "Machine scans", band: "ptr", lane: "sort", source: "oig-package-verification-2026" },
  ptrDeliver: { label: "Delivery scan", band: "ptr", lane: "deliver", source: "pdf-ptr2-scan-events" },
  shipLabel: { label: "Manifest", band: "ship", lane: "label", source: "oig-evs-adjustments-2018" },
  shipSettle: { label: "Scans matched to manifests", band: "ship", lane: "settle", source: "pdf-usps-ship-guide" },
  apvSettle: { label: "Measured against the label", band: "apv", lane: "settle", source: "pp-apv-faq" },
  clickNShipPay: { label: "Label bought online", band: "clickNShip", lane: "pay", source: "oig-apv-2019" },
  clickNShipSettle: { label: "Adjustment to the account", band: "clickNShip", lane: "settle", source: "pp-apv-faq" }
} as const satisfies { readonly [id: string]: RecordSpec }

type RecordId = keyof typeof RECORDS

/**
 * Each source a record or a step cites: the document's title, a short name to cite it by, and where it is.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const SOURCES: { readonly [id: string]: Readonly<{ title: string; short: string; url: string }> } = {
  "pdf-eps-pc-postage": {
    title: "EPS - PC Postage Fact Sheet (July 2025)",
    short: "EPS PC Postage fact sheet",
    url: "https://postalpro.usps.com/mnt/glusterfs/2025-07/EPS_PC_Postage_Fact_Sheet_July%202025.pdf"
  },
  "pdf-usps-ship-guide": {
    title: "Guide to USPS Ship (Aug 2026)",
    short: "Guide to USPS Ship",
    url: "https://postalpro.usps.com/mnt/glusterfs/2026-08/Guide%20to%20USPS%20Ship_08042026.pdf"
  },
  "oig-retail-systems-coop": {
    title: "USPS OIG: Retail Systems Continuity of Operations (21-063-R22, May 2022)",
    short: "OIG, retail systems, 2022",
    url: "https://www.uspsoig.gov/sites/default/files/reports/2023-01/21-063-R22.pdf"
  },
  "oig-dormant-accounts-2014": {
    title: "USPS OIG: Dormant Advance Deposit Permit Accounts (FT-MA-15-001, Oct 1, 2014)",
    short: "OIG, dormant permit accounts, 2014",
    url: "https://www.uspsoig.gov/sites/default/files/reports/2023-01/ft-ma-15-001.pdf"
  },
  "dmm-705": {
    title: "DMM 705: Advanced Preparation and Special Postage Payment Systems",
    short: "DMM 705",
    url: "https://pe.usps.com/text/dmm300/705.htm"
  },
  "oig-meter-activity": {
    title: "USPS OIG: Processing of Meter Activity (FT-AR-12-012, Sept 6, 2012)",
    short: "OIG, meter activity, 2012",
    url: "https://www.uspsoig.gov/sites/default/files/reports/2023-01/FT-AR-12-012.pdf"
  },
  "oig-apv-2019": {
    title: "USPS OIG: Automated Package Verification (MS-AR-19-004, Sep 18, 2019)",
    short: "OIG, package verification, 2019",
    url: "https://www.oversight.gov/sites/default/files/oig-reports/MS-AR-19-004.pdf"
  },
  "pdf-ptr2-scan-events": {
    title: "PTR2 Domestic Scan Events and Descriptions (Apr 2026)",
    short: "Scan events, April 2026",
    url: "https://postalpro.usps.com/mnt/glusterfs/2026-04/PTR2%20Event%20Descriptions_April%202026_final.pdf"
  },
  "oig-package-verification-2026": {
    title: "USPS OIG: Effectiveness of Package Verification Solutions, Management Alert 25-130-2-R26 (Jul 29, 2026)",
    short: "OIG, package verification, 2026",
    url: "https://www.uspsoig.gov/sites/default/files/reports/2026-07/25-130-2-r26.pdf"
  },
  "oig-evs-adjustments-2018": {
    title: "USPS OIG: Electronic Verification System postage adjustments (MS-AR-18-006, 2018)",
    short: "OIG, eVS adjustments, 2018",
    url: "https://www.uspsoig.gov/sites/default/files/reports/2023-01/MS-AR-18-006.pdf"
  },
  "pp-apv-faq": {
    title: "Automated Package Verification (APV) FAQs (PostalPro, Oct 4, 2019)",
    short: "APV FAQs, 2019",
    url: "https://postalpro.usps.com/mnt/glusterfs/2019-10/2019.10.04.APV_%20External%20Doc%20V1.2.docx"
  }
}

type Visit = Readonly<{ record: RecordId; note: string; source: string }>

const visit = (record: RecordId, note: string, source: string = RECORDS[record].source): Visit => ({ record, note, source })

/**
 * The ways a package is handed over, by the record each one writes.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const ENTRIES = {
  counter: "Retail counter",
  pickup: "Carrier pickup",
  bmeu: "Business Mail Entry Unit"
} as const

/**
 * A way a package is handed over: at a retail counter, to a carrier on pickup, or at a Business Mail Entry Unit.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Entry = keyof typeof ENTRIES

const HANDED: { readonly [K in Entry]: string } = {
  counter: "at a retail counter",
  pickup: "to a carrier on pickup",
  bmeu: "at a Business Mail Entry Unit"
}

const COUNTER = visit(
  "ptrHandover",
  "A clerk scans it at the counter. Tracking shows that scan, event 03, as “USPS in possession of item”."
)

const PICKUP = visit(
  "ptrHandover",
  "The carrier scans it on a scheduled pickup or on the route. Tracking shows that scan, event 03, as “Picked Up”."
)

const LABEL_CREATED = "Making the label starts its tracking, with event GX, “Shipping Label Created, USPS Awaiting Item”."

const SORT = visit("ptrSort", "Each machine that scans it adds a record with the machine’s name and the weight and size it measured.")

const DELIVER = visit("ptrDeliver", "The carrier scans it at delivery: event 01, with where the package was left.")

// The scans a package leaves only when it carries a tracking barcode, unless the way it was paid for prints one.
const TRACKED: ReadonlySet<RecordId> = new Set(["ptrHandover", "ptrSort", "ptrDeliver"])

const BARCODED = (step: Visit): Visit => ({
  ...step,
  note: `If it carries a tracking barcode, ${step.note.charAt(0).toLowerCase()}${step.note.slice(1)}`
})

type Payment = Readonly<{
  label: string
  /** How a package was paid for, to finish "a package paid…". */
  paid: string
  /** The records before it's handed over. */
  before: ReadonlyArray<Visit>
  /** The ways it can be handed over, each with the records that writes. */
  entries: Readonly<Partial<{ [K in Entry]: ReadonlyArray<Visit> }>>
  /** Whether its tracking records are certain, or only there when the package carries a tracking barcode. */
  barcoded: boolean
  /** The records after it's delivered. */
  after: ReadonlyArray<Visit>
}>

/**
 * The ways to pay for postage that public sources describe, each with the records it leaves.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const PAYMENTS = {
  pcPostage: {
    label: "PC Postage",
    paid: "with PC Postage",
    before: [
      visit("epsPay", "The mailer’s Enterprise Payment Account funds its account with the PC Postage provider."),
      visit("nmatsLabel", "Software in Automated Package Verification reads the label’s claimed data from this system to check it."),
      visit("ptrLabel", LABEL_CREATED)
    ],
    entries: { counter: [COUNTER], pickup: [PICKUP] },
    barcoded: true,
    after: [
      visit(
        "apvSettle",
        "Automated Package Verification compares the machines’ weight and size with the label’s. The provider bills or credits the customer’s account for the difference."
      )
    ]
  },
  clickNShip: {
    label: "Click-N-Ship",
    paid: "on Click-N-Ship",
    before: [
      visit("clickNShipPay", "The customer pays for the label on USPS.com or the USPS mobile app."),
      visit("ptrLabel", LABEL_CREATED)
    ],
    entries: { counter: [COUNTER], pickup: [PICKUP] },
    barcoded: true,
    after: [
      visit("apvSettle", "Automated Package Verification compares the machines’ weight and size with the label’s."),
      visit("clickNShipSettle", "Any difference is charged to the Click-N-Ship account, or refunded to it.")
    ]
  },
  ship: {
    label: "USPS Ship",
    paid: "through USPS Ship",
    before: [
      visit("epsPay", "USPS Ship charges the shipper’s Enterprise Payment Account on the day it processes the manifest.", "pdf-usps-ship-guide"),
      visit("shipLabel", "The shipper’s manifest lists every package with its weight and dimensions."),
      visit("ptrLabel", "USPS checks the manifest’s quality against Product Tracking and Reporting when it arrives.", "oig-evs-adjustments-2018")
    ],
    entries: {
      bmeu: [
        visit(
          "postaloneHandover",
          "Clerks at the Business Mail Entry Unit sample packages, weigh and measure them, and enter the results in PostalOne!",
          "oig-evs-adjustments-2018"
        )
      ],
      pickup: [PICKUP]
    },
    barcoded: true,
    after: [
      visit(
        "shipSettle",
        "USPS Ship matches each machine’s scan to a manifest. A package with no manifest is billed to the shipper its barcode names."
      ),
      visit("epsSettle", "USPS Ship charges or refunds any difference to the Enterprise Payment Account.")
    ]
  },
  permit: {
    label: "Permit imprint",
    paid: "by permit imprint",
    before: [
      visit("postalonePay", "The mailer’s advance deposit account in PostalOne! pays for each mailing."),
      visit("postaloneLabel", "The mailer sends the mailing’s postage statement and documentation to PostalOne! electronically.")
    ],
    entries: {
      bmeu: [
        visit("postaloneHandover", "Accepting the mailing in PostalOne! takes its postage out of the advance deposit account.")
      ]
    },
    barcoded: false,
    after: []
  },
  meter: {
    label: "Postage meter",
    paid: "with a postage meter",
    before: [
      visit(
        "nmatsPay",
        "The customer deposits the funds with USPS first. The meter’s provider then adds the postage remotely and sends USPS a file of what it added."
      )
    ],
    entries: { counter: [COUNTER], pickup: [PICKUP] },
    barcoded: false,
    after: []
  },
  counter: {
    label: "At the counter",
    paid: "at the counter",
    before: [
      visit("retailPay", "The clerk sells the postage on Retail Systems Software, the counter’s system."),
      visit("ptrLabel", "Printing the label at the counter starts its tracking, as “Shipping Label Printed at Post Office”.")
    ],
    entries: { counter: [COUNTER] },
    barcoded: true,
    after: []
  },
  stamps: {
    label: "Stamps",
    paid: "with stamps",
    before: [
      visit(
        "retailPay",
        "Retail Systems Software records a sale of stamps at a Post Office counter. Nothing in that record ties the stamps to the package they go on."
      )
    ],
    entries: { counter: [COUNTER], pickup: [PICKUP] },
    barcoded: false,
    after: []
  }
} as const satisfies { readonly [id: string]: Payment }

/**
 * A way to pay for postage, by its key in `PAYMENTS`, such as pcPostage, permit or stamps.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type PaymentId = keyof typeof PAYMENTS

/**
 * Each way of paying, in the order the picker lists them.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const PAYMENT_IDS = Object.keys(PAYMENTS) as ReadonlyArray<PaymentId>

/**
 * The ways a package paid for this way can be handed over, in the order the picker lists them.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const entriesOf = (payment: PaymentId): ReadonlyArray<Entry> =>
  (Object.keys(ENTRIES) as ReadonlyArray<Entry>).filter((entry) => (PAYMENTS[payment].entries as Payment["entries"])[entry] !== undefined)

const LANES: ReadonlyArray<Flowchart.Lane> = (Object.keys(STAGES) as ReadonlyArray<Stage>).map((id) => ({ id, label: STAGES[id] }))

const BANDS: ReadonlyArray<Flowchart.Lane> = (Object.keys(SYSTEMS) as ReadonlyArray<System>).map((id) => ({ id, label: SYSTEMS[id] }))

const LAYOUT = { type: "columns", dividers: true, width: 128, gap: 12, row: 44, rowGap: 8, bandWidth: 168 } as const

const nodeOf = (id: RecordId): Flowchart.Node => {
  const record: RecordSpec = RECORDS[id]
  return { id, label: record.label, band: record.band, lane: record.lane, source: record.source }
}

// Every record, stage by stage and in each stage by system, the order a reader takes them on the drawing.
const READING: ReadonlyArray<RecordId> = [...(Object.keys(RECORDS) as ReadonlyArray<RecordId>)].sort((a, b) => {
  const stages = Object.keys(STAGES)
  const systems = Object.keys(SYSTEMS)
  return stages.indexOf(RECORDS[a].lane) - stages.indexOf(RECORDS[b].lane) || systems.indexOf(RECORDS[a].band) - systems.indexOf(RECORDS[b].band)
})

/**
 * Every record each system can hold, at the stage that writes it, with no package's path through them.
 *
 * @stability stable
 * @category examples
 * @since 0.1.0
 */
export const everyRecord: Flowchart.Model = {
  title: "The records USPS systems keep of a package, by stage",
  nodes: READING.map(nodeOf),
  edges: [],
  lanes: LANES,
  bands: BANDS,
  sources: "required",
  layout: LAYOUT
}

/** The kind of a scan a package leaves only when it carries a tracking barcode, which postage paid this way needn't print. */
const IF_BARCODED = { id: "ifBarcoded", label: "Only when the package carries a tracking barcode" } as const

const kept = new Map<string, Flowchart.Model>()

const visitsOf = (way: Payment, handover: ReadonlyArray<Visit>): ReadonlyArray<Visit> =>
  [...way.before, ...handover, SORT, DELIVER, ...way.after].map((step) => (way.barcoded || !TRACKED.has(step.record) ? step : BARCODED(step)))

/**
 * The ways of paying whose package can leave a record, each with whether it leaves it only when it carries a tracking barcode.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const waysOf = (record: string): ReadonlyArray<Readonly<{ payment: PaymentId; ifBarcoded: boolean }>> =>
  PAYMENT_IDS.flatMap((payment) => {
    const way: Payment = PAYMENTS[payment]
    const handovers = Object.values(way.entries).flatMap((steps) => steps ?? [])
    return visitsOf(way, handovers).some((step) => step.record === record)
      ? [{ payment, ifBarcoded: !way.barcoded && TRACKED.has(record as RecordId) }]
      : []
  })

/**
 * One package's records, paid for and handed over as given, in the order they're written, each with what it
 * holds for that package and its source. The stages run in order across the drawing, so it needs no route.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const recordsOf = (payment: PaymentId, entry: Entry): Flowchart.Model => {
  const key = `${payment}:${entry}`
  const known = kept.get(key)
  if (known !== undefined) return known
  const way: Payment = PAYMENTS[payment]
  const nodes = visitsOf(way, way.entries[entry] ?? []).map((visit) => ({
    ...nodeOf(visit.record),
    note: visit.note,
    source: visit.source,
    ...(way.barcoded || !TRACKED.has(visit.record) ? {} : { kind: IF_BARCODED.id })
  }))
  const diagram: Flowchart.Model = {
    title: `The records of a package paid ${way.paid} and handed over ${HANDED[entry]}`,
    nodes,
    edges: [],
    ...(way.barcoded ? {} : { kinds: [IF_BARCODED] }),
    lanes: LANES,
    bands: BANDS,
    sources: "required",
    layout: LAYOUT
  }
  kept.set(key, diagram)
  return diagram
}
