# Manna Writer's Desk

Where pastors and teachers write, schedule and review **Manna**, the short daily devotions in the Firstfruits app. Decisions: ADR 0049 (Manna in the app) and ADR 0050 (this Desk) in `aelsha-firstfruits/docs/adr/`.

Free to run: Firebase Spark (Hosting, Google sign-in, Firestore) in its own project `aelsha-manna`, plus a GitHub Action in this public repo that publishes signed files to `manna/`.

## Parts
| Path | What | Status |
| --- | --- | --- |
| `web/js/format.js` | The piece format rules (lengths per script, references, plain text). Used by the Desk pages, the publisher and the check | Done |
| `publish/build.mjs` | Turns approved pieces into signed `manna/<lang>/<yyyy-mm>.json` and `index.json` (ECDSA P-256 envelopes) | Done |
| `web/` | The Desk pages: sign-in, my public line, my pieces and the editor (live counts, preview, next free date), review (two approvals, checklist, send back), calendar, admin (invites, withdraw, delete permanently). Plain HTML and JS modules, Firebase SDK from Google's CDN | Done; tested end to end on the emulators |
| `firestore.rules` + tests | Invites, roles, two approvals, calendar slots, locked approved text, admin withdraw and delete | Done (12 emulator tests) |
| `.github/workflows/manna-publish.yml` | Twice-daily publisher with keyless sign-in | After the Firebase project exists (founder step P27) |

## Signed file envelope
```json
{"format":1,"keyId":"k1","payload":"<the JSON text>","sig":"<base64 DER ECDSA P-256 over payload's UTF-8 bytes>"}
```
The app pins the public key, verifies `sig` against the exact `payload` bytes, then parses `payload`. Never edit a published file by hand: the signature would break and phones would refuse it.

## Tests
- `npm test`: format and publisher (Node 20+, no installs).
- `npm ci && npm run test:rules`: security rules on the Firestore emulator (needs Java).
- `test/e2e-smoke.cjs`: the whole Desk in a browser on the emulators (see the file's header).

## Run it locally
`npx firebase emulators:start --only auth,firestore,hosting --project demo-manna`, open http://localhost:5000. On localhost the pages use the emulators and a demo project.

## Deploy (admin, after founder step P27)
Paste the web config into `web/js/config.js`, then `npx firebase deploy --only hosting,firestore --project aelsha-manna`.
