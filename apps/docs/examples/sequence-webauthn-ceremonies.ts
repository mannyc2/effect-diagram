import * as Example from "../src/Example.ts"

export default Example.make({
  id: "sequence-webauthn-ceremonies",
  title: "Registering a passkey, then signing in with it",
  types: ["sequence"],
  features: ["mermaid"],
  level: 3,
  source: {
    from: "spec",
    cite: "W3C Web Authentication Level 3, §1.3 and §6.3",
    url: "https://www.w3.org/TR/webauthn-3/"
  },
  story:
    "The registration and authentication ceremonies one after the other: the same four parties, a new key pair, then a signature checked with its public key.",
  format: "mermaid",
  text: `sequenceDiagram
  actor user as User
  participant auth as Authenticator
  participant browser as Browser
  participant rp as Relying party
  rect rgb(235, 240, 255)
    Note over user,rp: Registration
    rp->>browser: PublicKeyCredentialCreationOptions: challenge, rp, user
    browser->>auth: authenticatorMakeCredential
    auth->>user: Ask for consent
    user-->>auth: Consent
    Note over auth: makes a new key pair
    auth-->>browser: the new credential and its attestation object
    browser->>rp: AuthenticatorAttestationResponse
    Note over rp: verifies it, stores the credential's public key
  end
  rect rgb(235, 250, 240)
    Note over user,rp: Authentication
    rp->>browser: PublicKeyCredentialRequestOptions: challenge
    browser->>auth: authenticatorGetAssertion
    auth->>user: Ask for consent
    user-->>auth: Consent
    auth-->>browser: authenticatorData and a signature
    browser->>rp: AuthenticatorAssertionResponse
    Note over rp: checks the signature with the stored public key
  end`
})
