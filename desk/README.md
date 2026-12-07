# Manna Writer's Desk

Where pastors and teachers write, schedule and review **Manna**, the short daily devotions in the Firstfruits app. Decisions: ADR 0049 (Manna in the app) and ADR 0050 (this Desk) in `aelsha-firstfruits/docs/adr/`.

Free to run on Firebase Spark. Where things live (decided 7 Dec):

| What | Where |
| --- | --- |
| The Desk pages (`web/`) | Moving to the private aelsha.in site repo, served at **aelsha.in/manna/desk/** from that site's Firebase Hosting |
| Desk sign-in and data (Auth, Firestore, `firestore.rules`) | Firebase project `aelsha-manna` |
| Signed files the app reads | `aelsha-manna`'s own Hosting, neutral default host: `https://aelsha-manna.web.app/manna/<lang>/index.json` and `/manna/<lang>/<yyyy-mm>.json`. Never an aelsha.in host |
| Publisher (`publish/run.mjs` + workflow) | Twice-daily GitHub Action; which repo runs it (a small public one or the private site repo) is still open, and it works in either |

Every publish builds the whole files site and replaces the whole Hosting release, so a withdrawn or deleted piece leaves with no public history (phones also delete withdrawn ids at their next refresh).

## Parts
| Path | What | Status |
| --- | --- | --- |
| `web/js/format.js` | The piece format rules (lengths per script, references, plain text). Used by the Desk pages, the publisher and the check | Done |
| `publish/build.mjs` | Turns approved pieces into signed `manna/<lang>/<yyyy-mm>.json` and `index.json` (ECDSA P-256 envelopes) | Done |
| `publish/run.mjs` | Reads approved pieces, withdrawn pieces and recent deletions from Firestore (REST, access token), signs with `build.mjs`, writes `site/public/manna/...`, a blank `site/public/index.html` and the files site's `site/firebase.json`. Node built-ins only | Done |
| `publish/manna-publish.yml.example` | Workflow template: twice daily + "Run workflow", keyless sign-in, build, zero-files watchdog, `firebase deploy --only hosting --project aelsha-manna` | Template; copy into `.github/workflows/` after the setup below |
| `web/` | The Desk pages: sign-in, my public line, my pieces and the editor (live counts, preview, next free date), review (two approvals, checklist, send back), calendar, admin (invites, withdraw, delete permanently). Plain HTML and JS modules, Firebase SDK from Google's CDN | Done; tested end to end on the emulators |
| `firestore.rules` + tests | Invites, roles, two approvals, calendar slots, locked approved text, admin withdraw and delete | Done (12 emulator tests) |

## Signed file envelope
```json
{"format":1,"keyId":"k1","payload":"<the JSON text>","sig":"<base64 DER ECDSA P-256 over payload's UTF-8 bytes>"}
```
The app pins the public key, verifies `sig` against the exact `payload` bytes, then parses `payload`. Never edit a published file by hand: the signature would break and phones would refuse it.

## Tests
- `npm test`: format, signed-file builder, publisher run (fake Firestore, throwaway key) and relative-path check (Node 20+, no installs).
- `npm ci && npm run test:rules`: security rules on the Firestore emulator (needs Java).
- `test/e2e-smoke.cjs`: the whole Desk in a browser on the emulators (see the file's header).

Public piece ids are `<lang>-<Firestore id>`. `index.json` lists withdrawn ids whose date is within the last 60 days (the phones' cache window) and, for pieces deleted in the last 60 days, the id under every language (a deleted piece no longer says its language).

## Config files
- `firebase.json`: Firestore rules and indexes plus the auth and Firestore emulators. **No hosting on purpose**: `aelsha-manna`'s Hosting holds the signed files, and only the publisher deploys it. From here only ever run `npx firebase deploy --only firestore --project aelsha-manna`.
- `firebase.local.json`: the same plus a local Hosting emulator for `web/` with the production headers, for development and `test/e2e-smoke.cjs`.

## Run it locally
`npx firebase emulators:start --config firebase.local.json --only auth,firestore,hosting --project demo-manna`, open http://localhost:5000. On localhost the pages use the emulators and a demo project. All asset URLs in `web/` are relative (checked by `test/paths.test.mjs`), so the same files work at `/` locally and at `/manna/desk/` on aelsha.in.

## Serving the Desk from the aelsha.in site repo
Copy `web/` to `<site public dir>/manna/desk/`, paste the `aelsha-manna` web config into `manna/desk/js/config.js`, and add to that site's `firebase.json` `hosting` block:

```json
"redirects": [
  { "source": "/manna/desk", "destination": "/manna/desk/", "type": 301 }
],
"headers": [
  {
    "source": "/manna/desk/**",
    "headers": [
      { "key": "Content-Security-Policy", "value": "default-src 'self'; script-src 'self' https://www.gstatic.com https://apis.google.com; connect-src 'self' https://*.googleapis.com https://*.firebaseio.com; frame-src https://*.firebaseapp.com https://accounts.google.com; style-src 'self'; img-src 'self' data: https://*.googleusercontent.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" },
      { "key": "X-Content-Type-Options", "value": "nosniff" },
      { "key": "Referrer-Policy", "value": "no-referrer" },
      { "key": "X-Robots-Tag", "value": "noindex" },
      { "key": "Cache-Control", "value": "no-cache" }
    ]
  }
]
```
The redirect matters: without the trailing slash the relative URLs would resolve against `/manna/`. Then, in the `aelsha-manna` console, Authentication > Settings > Authorized domains: add `aelsha.in` (and `www.aelsha.in` if used). The web config keeps `authDomain: "aelsha-manna.firebaseapp.com"`.

## Deploy the rules (admin)
`npx firebase deploy --only firestore --project aelsha-manna` from this folder. The Desk pages deploy with the aelsha.in site.

## Publisher: one-time setup (founder steps)
Run once, as a project owner, in Cloud Shell or with `gcloud` signed in. Replace `OWNER/REPO` with the repo that will run the workflow.

```sh
PROJECT=aelsha-manna
REPO=OWNER/REPO
PROJECT_NUMBER=$(gcloud projects describe $PROJECT --format='value(projectNumber)')
gcloud services enable iamcredentials.googleapis.com sts.googleapis.com firestore.googleapis.com firebasehosting.googleapis.com --project $PROJECT

# 1. A service account that can only read Firestore and deploy Hosting
gcloud iam service-accounts create manna-publisher --display-name="Manna publisher" --project $PROJECT
SA=manna-publisher@$PROJECT.iam.gserviceaccount.com
gcloud projects add-iam-policy-binding $PROJECT --member="serviceAccount:$SA" --role=roles/datastore.viewer
gcloud projects add-iam-policy-binding $PROJECT --member="serviceAccount:$SA" --role=roles/firebasehosting.admin

# 2. Workload Identity Federation for GitHub, limited to that one repo
gcloud iam workload-identity-pools create github --location=global --display-name="GitHub" --project $PROJECT
gcloud iam workload-identity-pools providers create-oidc github-actions --location=global \
  --workload-identity-pool=github --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
  --attribute-condition="assertion.repository == '$REPO' && assertion.ref == 'refs/heads/main'" --project $PROJECT
gcloud iam service-accounts add-iam-policy-binding $SA --project $PROJECT \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/$REPO"

# 3. Values for the repo (Settings > Secrets and variables > Actions > Variables)
echo "MANNA_WIF_PROVIDER=projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/github-actions"
echo "MANNA_SERVICE_ACCOUNT=$SA"
```

4. Signing key (on your own computer, never in chat or a commit): `openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out manna-k1.pem`, then `openssl pkey -in manna-k1.pem -pubout -out manna-k1.pub.pem`. Paste the private PEM as the repo secret `MANNA_SIGNING_KEY`; the public PEM goes into the app (ADR 0049). Keep an offline copy of the private key.
5. Copy `publish/manna-publish.yml.example` to `.github/workflows/manna-publish.yml` in that repo (set the variable `MANNA_DESK_DIR` if the Desk folder is not `desk`), run it once with "Run workflow" and check `https://aelsha-manna.web.app/manna/en/index.json`.
6. Point `PUBLISH_WORKFLOW_URL` in `web/js/config.js` at that workflow.

If firebase-tools reports it cannot check enabled APIs, also grant the service account `roles/serviceusage.serviceUsageConsumer`.
