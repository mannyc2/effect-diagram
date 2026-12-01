/**
 * How LabelsBank.com's owner, money and buyers are linked, each line from the indictment or the Justice Department's
 * release, drawn three ways: pinned (`links`), as a flow (`flowing`), and pinned with steps that walk through it
 * (`explained`).
 *
 * @since 0.1.0
 */
import { Flowchart } from "../src/types/index.ts"

const edges = [
  {
    from: "akram",
    to: "site",
    label: "owns",
    sentence: "Faheem Akram owned LabelsBank.com.",
    source: "Indictment, general allegations, paragraph 6"
  },
  {
    from: "site",
    to: "domain",
    label: "seized",
    sentence: "Its domain, labelsbank.com, was seized.",
    source: "Justice Department release, September 28, 2026"
  },
  {
    from: "site",
    to: "host",
    label: "paid by wire",
    sentence: "A cloud hosting company hosted the site, paid by wire.",
    source: "Indictment, overt act 1"
  },
  {
    from: "site",
    to: "buyers",
    label: "sold to",
    sentence: "The site sold over 5.1 million labels to over 5,200 buyers.",
    source: "Indictment, count 1, paragraph 9"
  },
  {
    from: "akram",
    to: "wallet",
    label: "held",
    sentence: "Buyers were told to pay a crypto exchange wallet in Akram’s name.",
    source: "Indictment, overt act 3"
  },
  {
    from: "akram",
    to: "bank",
    label: "held",
    sentence: "Buyers were given a bank account in Akram’s name in Pakistan.",
    source: "Indictment, overt act 9"
  },
  {
    from: "site",
    to: "whatsapp",
    label: "talked to buyers on",
    sentence: "The site talked to buyers on WhatsApp.",
    source: "Indictment, overt act 7"
  }
] as const

/**
 * LabelsBank.com's owner, money and buyers, each node pinned where the layout puts it.
 *
 * @stability stable
 * @category examples
 * @since 0.1.0
 */
export const links = Flowchart.make({
  title: "How LabelsBank.com’s owner, money and buyers are linked",
  layout: {
    type: "pinned",
    node: { width: 224, height: 60 },
    at: {
      akram: { x: 136, y: 174 },
      site: { x: 440, y: 174 },
      domain: { x: 784, y: 64 },
      host: { x: 784, y: 174 },
      buyers: { x: 784, y: 284 },
      wallet: { x: 136, y: 54 },
      bank: { x: 136, y: 294 },
      whatsapp: { x: 440, y: 294 }
    }
  },
  sources: "required",
  nodes: {
    akram: { label: "Faheem Akram", note: "Charged", kind: "person" },
    site: { label: "LabelsBank.com", note: "The website", kind: "business" },
    domain: { label: "labelsbank.com", note: "Seized", kind: "domain" },
    host: { label: "Cloud hosting company", note: "Not named", kind: "vendor" },
    buyers: { label: "Over 5,200 buyers", note: "5.1 million labels", kind: "customers" },
    wallet: { label: "Crypto exchange wallet", note: "In Akram’s name", kind: "payment" },
    bank: { label: "Bank account, Pakistan", note: "In Akram’s name", kind: "payment" },
    whatsapp: { label: "WhatsApp", note: "Messages with buyers", kind: "channel" }
  },
  edges
})

/**
 * LabelsBank.com's owner, money and buyers as a flow, the accounts in Akram's name in a group.
 *
 * @stability stable
 * @category examples
 * @since 0.1.0
 */
export const flowing = Flowchart.make({
  title: "How LabelsBank.com’s owner, money and buyers are linked",
  layout: { type: "flow", node: { width: 224, height: 60 } },
  sources: "required",
  groups: { money: { label: "In Akram’s name" } },
  nodes: {
    akram: { label: "Faheem Akram", note: "Charged", kind: "person" },
    site: { label: "LabelsBank.com", note: "The website", kind: "business" },
    domain: { label: "labelsbank.com", note: "Seized", kind: "domain" },
    host: { label: "Cloud hosting company", note: "Not named", kind: "vendor" },
    buyers: { label: "Over 5,200 buyers", note: "5.1 million labels", kind: "customers" },
    wallet: { label: "Crypto exchange wallet", note: "Buyers were told to pay it", kind: "payment", group: "money" },
    bank: { label: "Bank account", note: "In Pakistan", kind: "payment", group: "money" },
    whatsapp: { label: "WhatsApp", note: "Messages with buyers", kind: "channel" }
  },
  edges
})

const MONEY: ReadonlySet<string> = new Set(["paid by wire", "held"])

/**
 * LabelsBank.com's owner, money and buyers pinned as `links` pins them, with steps that walk through it.
 *
 * @stability stable
 * @category examples
 * @since 0.1.0
 */
export const explained = Flowchart.make({
  title: "How LabelsBank.com’s owner, money and buyers are linked",
  layout: {
    type: "pinned",
    node: { width: 224, height: 60 },
    at: {
      akram: { x: 136, y: 174 },
      site: { x: 440, y: 174 },
      domain: { x: 784, y: 64 },
      host: { x: 784, y: 174 },
      buyers: { x: 784, y: 284 },
      wallet: { x: 136, y: 54 },
      bank: { x: 136, y: 294 },
      whatsapp: { x: 440, y: 294 }
    }
  },
  sources: "required",
  kinds: {
    person: { label: "Person" },
    business: { label: "Business" },
    domain: { label: "Web address" },
    vendor: { label: "Vendor" },
    customers: { label: "Buyers" },
    payment: { label: "Account" },
    channel: { label: "Messages" },
    money: { label: "Money paid or held" }
  },
  nodes: {
    akram: { label: "Faheem Akram", note: "Charged", kind: "person" },
    site: { label: "LabelsBank.com", note: "The website", kind: "business" },
    domain: { label: "labelsbank.com", note: "Seized", kind: "domain" },
    host: { label: "Cloud hosting company", note: "Not named", kind: "vendor" },
    buyers: { label: "Over 5,200 buyers", note: "5.1 million labels", kind: "customers" },
    wallet: { label: "Crypto exchange wallet", note: "In Akram’s name", kind: "payment" },
    bank: { label: "Bank account, Pakistan", note: "In Akram’s name", kind: "payment" },
    whatsapp: { label: "WhatsApp", note: "Messages with buyers", kind: "channel" }
  },
  edges: edges.map((edge) => (MONEY.has(edge.label) ? { ...edge, kind: "money" as const } : edge)),
  steps: [
    { nodes: ["akram", "site"], note: "Faheem Akram owned LabelsBank.com.", source: "Indictment, general allegations, paragraph 6" },
    {
      nodes: ["site", "buyers"],
      note: "The site sold over 5.1 million labels to over 5,200 buyers.",
      source: "Indictment, count 1, paragraph 9"
    },
    { nodes: ["site", "whatsapp"], note: "It talked to buyers on WhatsApp.", source: "Indictment, overt act 7" },
    {
      nodes: ["akram", "wallet", "bank"],
      note: "Buyers were told to pay a crypto exchange wallet in Akram’s name, and were given a bank account in his name in Pakistan.",
      source: "Indictment, overt acts 3 and 9"
    },
    { nodes: ["site", "host"], note: "A cloud hosting company hosted the site, paid by wire.", source: "Indictment, overt act 1" },
    {
      nodes: ["site", "domain"],
      note: "Its domain, labelsbank.com, was seized.",
      source: "Justice Department release, September 28, 2026"
    }
  ]
})
