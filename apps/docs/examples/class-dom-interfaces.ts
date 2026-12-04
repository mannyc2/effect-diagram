import * as Example from "../src/Example.ts"

// Each box holds a few of its interface's members, methods without their parameters, so three fit a row at 390 px.
export default Example.make({
  id: "class-dom-interfaces",
  title: "DOM interfaces from EventTarget to HTMLElement",
  types: ["class"],
  features: ["mermaid"],
  level: 2,
  source: {
    from: "spec",
    cite:
      "DOM Living Standard (last updated 25 November 2026), IDL index: EventTarget, Node, Element, CharacterData, Text, Document; HTML Living Standard §3.2.2 Elements in the DOM: HTMLElement",
    url: "https://dom.spec.whatwg.org/#idl-index",
    at: "2026-12-03",
    licence: "CC BY 4.0"
  },
  story:
    "The inheritance a browser implements: every node is an EventTarget; Element, CharacterData and Document are Nodes; Text is CharacterData; and HTMLElement, from the HTML standard rather than DOM's, is an Element.",
  format: "mermaid",
  text: `classDiagram
  EventTarget <|-- Node
  Node <|-- Element
  Node <|-- CharacterData
  Node <|-- Document
  CharacterData <|-- Text
  Element <|-- HTMLElement
  class EventTarget {
    +addEventListener()
    +removeEventListener()
    +dispatchEvent() boolean
  }
  class Node {
    +nodeType
    +nodeName
    +parentNode
    +childNodes
    +appendChild() Node
  }
  class Element {
    +tagName
    +id
    +attributes
  }
  class CharacterData {
    +data
    +length
  }
  class Text {
    +wholeText
    +splitText()
  }
  class Document {
    +URL
    +createElement()
  }
  class HTMLElement {
    +title
    +lang
    +hidden
    +click()
  }`
})
