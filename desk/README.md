# Manna Writer's Desk

Where pastors and teachers write, schedule and review **Manna**, the short daily devotions in the Firstfruits app. Decisions: ADR 0049 (Manna in the app), ADR 0050 (this Desk) and ADR 0051 (writer profiles) in `aelsha-firstfruits/docs/adr/`.

Free to run on Firebase Spark. Where things live (decided 7 Dec):

| What | Where |
| --- | --- |
| The Desk pages (`web/`) | Moving to the private aelsha.in site repo, served at **aelsha.in/manna/desk/** from that site's Firebase Hosting |
| Desk sign-in and data (Auth, Firestore, `firestore.rules`) | Firebase project `aelsha-manna` |
| Signed files the app reads | A **neutral Hosting site** inside `aelsha-manna` (repo variable `MANNA_FILES_SITE`, for example `leafline-files`): `https://<site>.web.app/manna/<lang>/index.json`, `/manna/<lang>/<yyyy-mm>.json` and `/manna/<lang>/authors.json`. Never the project's default `aelsha-manna.web.app` and never an aelsha.in host: the host name must not reveal Aelsha or Manna (ADR 0008) |
| Publisher (`publish/run.mjs` + workflow) | Twice-daily GitHub Action; which repo runs it (a small public one or the private site repo) is still open, and it works in either |

Every publish builds the whole files site and replaces the whole Hosting release, so a withdrawn or deleted piece leaves with no public history (phones also delete withdrawn ids at their next refresh).

## Parts
| Path | What | Status |
| --- | --- | --- |
| `web/js/format.js` | The piece format rules (lengths per script, references, plain text) and the writer profile rules (`validateProfile`, `validateAuthorEntry`, `ANON_NAME`, `PROFILE_POLICY`). Used by the Desk pages, the publisher and the check | Done; `ANON_NAME` texts other than English need native review |
| `publish/build.mjs` | Turns approved pieces and live profiles into signed `manna/<lang>/<yyyy-mm>.json`, `authors.json` and `index.json` (ECDSA P-256 envelopes). Checks again that each piece is approved by two different people, neither the author. Fails the run if a file would pass 256 KB | Done |
| `publish/run.mjs` | Reads approved pieces, withdrawn pieces, recent deletions and writer profiles from Firestore (REST, access token), finishes writer removals, signs with `build.mjs`, writes `site/public/manna/...`, a blank `site/public/index.html` and the files site's `site/firebase.json`. Node built-ins only | Done |
| `publish/manna-publish.yml.example` | Workflow template: twice daily + "Run workflow", keyless sign-in, build, zero-files watchdog, `firebase deploy --only hosting:$MANNA_FILES_SITE --project aelsha-manna` | Template; copy into `.github/workflows/` after the setup below |
| `web/` | The Desk pages: sign-in, About me (consent, guided profile form with live App/Website preview, send for review, removal; `js/about.js` holds its pure helpers), my pieces and the editor (live counts, preview, next free date), review (two approvals, checklist, send back; writer-page review cards for language editors), calendar, admin (invites, withdraw, delete permanently, writer-page take-down). Plain HTML and JS modules, Firebase SDK from Google's CDN | Done; tested end to end on the emulators |
| `firestore.rules` + tests | Invites, roles, two approvals, calendar slots, locked approved text, admin withdraw and delete; writer profiles (draft/live review, consent, removal, take-down, create-only audit) | Done (28 emulator tests) |

## Signed file envelope
```json
{"format":1,"keyId":"k1","payload":"<the JSON text>","sig":"<base64 DER ECDSA P-256 over payload's UTF-8 bytes>"}
```
The app pins the public key, verifies `sig` against the exact `payload` bytes, then parses `payload`. Never edit a published file by hand: the signature would break and phones would refuse it.

## Tests
- `npm test`: format, profile rules, signed-file builder, authors.json, publisher run (fake Firestore, throwaway key) and relative-path check (Node 20+, no installs).
- `npm ci && npm run test:rules`: security rules on the Firestore emulator (needs Java).
- `test/e2e-smoke.cjs`: the whole Desk in a browser on the emulators (see the file's header).

Public piece ids are `<lang>-<Firestore id>`. `index.json` lists withdrawn ids whose date is within the last 60 days (the phones' cache window) and pieces deleted in the last 60 days (the deletion's audit entry keeps the piece's language and date; older entries without them are listed under every language).

`generated` in each file is the newest change it contains (the latest `updatedAt` of its pieces and the latest withdrawal or deletion in that language), not the time of the run, so an unchanged month gives the same payload every run. With `MANNA_FILES_BASE_URL` set, the publisher reads the deployed files first and keeps an unchanged file's exact bytes (signatures are randomised), so phones download nothing new; when a file changed but its `generated` would not move forward, it becomes one second after the deployed one, so the phones' rollback guard accepts it.

Size: a signed file may not exceed 256 KB (262144 bytes), the app's limit, and the app reads no split files. The publisher stops with an error naming the language and month instead (about 10 KB per Indic piece at the upper length limits, so about 25 such pieces fill a month: settle the cap in ADR 0049 before daily Indic pieces launch).

## Writer profiles (ADR 0051)
- `profiles/{uid}`: `authorId`, `consent {at, policy, adult}`, `draft` and `live` (`{name, title, role, ministry, country, verse, bios: {<lang>: text}, colour}`), `review {state, notes, at}`, `approved {by, at}`, `removal {at, pieces, by, done?}`, `takedown {at, by, reason, pieces}`. Times are ms since the epoch. The writer edits `draft` and sends it for review after agreeing to the current policy (`PROFILE_POLICY` in `format.js` = `currentPolicy()` in the rules; change both together). A language editor who is not the writer approves by copying `draft` to `live` exactly; the first approval deletes the legacy flat line (`name`, `role`, `ministry`, `place`), which until then still gives the pieces' author line. A writer with neither `live` nor a legacy line is published as `{id: "anon", name: ANON_NAME[lang]}` (never the unreviewed draft); their name appears once their page is approved. Profiles may be read only by their writer, editors and admins. Writer-set times (`consent.at`, `review.at`, `removal.at`, `approved.at`, `takedown.at`, audit `at`) must be within 5 minutes of the server time, and the publisher clamps every profile time to now.
- `authorIds/{id}`: `{uid}`, created in the same batch as a new profile, so no one else can take that id. When an id is claimed the publisher trusts only the claiming profile. Profiles from before the claims have none: an admin can create the claim (`{uid}` of the profile that holds the id) to protect them.
- Each publish rebuilds every piece's author line from `live` as `{id, name, role?, ministry?}` (`place` is gone) and writes `manna/<lang>/authors.json` for writers with a valid `live`, no removal or take-down and a published piece in that language. `index.json` gains `authorsRev` and `withdrawnAuthors` (removals for 90 days after they finish, take-downs while they stand).
- Removal: at the next publish the writer's approved pieces become `withdrawn` (or keep an anonymous `{id: "anon", name: ANON_NAME[lang]}` line with `pieces: "anon"`; no choice means withdraw), then the publisher deletes `draft`, `live`, `consent`, `review`, `approved`, `takedown` and the legacy line (only `authorId` and the `removal` marker stay), sets `removal.done` and adds `profiles/{uid}/audit/publisher-removal-<ms>`, one atomic commit per writer guarded by the profile's `updateTime` from the same read, so a removal cancelled meanwhile wins. A take-down changes no Firestore data: while it stands the pieces are left out (`withdraw`) or keep the name line (`keep`).
- The publisher's service account therefore needs **`roles/datastore.user`** (read and write) instead of `roles/datastore.viewer`.

Roles: `editor` and `doctrine` are lists of languages (`doctrine: ['ta']` reviews Tamil doctrine only). Claiming an invite deletes it, so "Remove" on the Admin page (which deletes the role and any invite) sticks.

## Config files
- `firebase.json`: Firestore rules and indexes plus the auth and Firestore emulators. **No hosting on purpose**: the neutral files site in `aelsha-manna` holds the signed files, and only the publisher deploys it. From here only ever run `npx firebase deploy --only firestore --project aelsha-manna`.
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

# 1. A service account that reads Firestore, finishes writer removals there (ADR 0051) and deploys Hosting
gcloud iam service-accounts create manna-publisher --display-name="Manna publisher" --project $PROJECT
SA=manna-publisher@$PROJECT.iam.gserviceaccount.com
gcloud projects add-iam-policy-binding $PROJECT --member="serviceAccount:$SA" --role=roles/datastore.user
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

# 3. The neutral files site. Site ids are permanent and are the host name phones see:
#    pick one with no Aelsha, Manna, Bible or church meaning (example: leafline-files).
SITE=leafline-files
firebase hosting:sites:create $SITE --project $PROJECT

# 4. Values for the repo (Settings > Secrets and variables > Actions > Variables)
echo "MANNA_WIF_PROVIDER=projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/github-actions"
echo "MANNA_SERVICE_ACCOUNT=$SA"
echo "MANNA_FILES_SITE=$SITE"
echo "MANNA_FILES_BASE_URL=https://$SITE.web.app"
```

5. Signing key (on your own computer, never in chat or a commit): `openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out manna-k1.pem`, then `openssl pkey -in manna-k1.pem -pubout -out manna-k1.pub.pem`. Paste the private PEM as the repo secret `MANNA_SIGNING_KEY`; the public PEM goes into the app (ADR 0049). Keep an offline copy of the private key.
6. Copy `publish/manna-publish.yml.example` to `.github/workflows/manna-publish.yml` in that repo (set the variable `MANNA_DESK_DIR` if the Desk folder is not `desk`), run it once with "Run workflow" and check `https://<site>.web.app/manna/en/index.json`. Put that host into the app's pinned files host (ADR 0049).
7. Point `PUBLISH_WORKFLOW_URL` in `web/js/config.js` at that workflow.

If firebase-tools reports it cannot check enabled APIs, also grant the service account `roles/serviceusage.serviceUsageConsumer`.
