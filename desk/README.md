# Manna Writer's Desk

Where pastors and teachers write, schedule and review **Manna**, the short daily devotions in the Firstfruits app. Decisions: ADR 0049 (Manna in the app) and ADR 0050 (this Desk) in `aelsha-firstfruits/docs/adr/`.

Free to run: Firebase Spark (Hosting, Google sign-in, Firestore) in its own project `aelsha-manna`, plus a GitHub Action in this public repo that publishes signed files to `manna/`.

## Parts
| Path | What | Status |
| --- | --- | --- |
| `shared/format.js` | The piece format rules (lengths per script, references, plain text). Used by the Desk pages, the publisher and the check | Done |
| `publish/build.mjs` | Turns approved pieces into signed `manna/<lang>/<yyyy-mm>.json` and `index.json` (ECDSA P-256 envelopes) | Done |
| `web/` | The Desk pages (plain HTML and JS modules, Firebase SDK from Google's CDN) | After ADR 0050 is approved |
| `firestore.rules` + tests | Roles, two approvals, locked approved text | After ADR 0050 is approved |
| `.github/workflows/manna-publish.yml` | Twice-daily publisher with keyless sign-in | After the Firebase project exists (founder step P27) |

## Signed file envelope
```json
{"format":1,"keyId":"k1","payload":"<the JSON text>","sig":"<base64 DER ECDSA P-256 over payload's UTF-8 bytes>"}
```
The app pins the public key, verifies `sig` against the exact `payload` bytes, then parses `payload`. Never edit a published file by hand: the signature would break and phones would refuse it.

## Tests
`cd desk && npm test` (Node 20+, no installs).
