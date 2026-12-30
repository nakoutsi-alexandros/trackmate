# TrackMate: Outlook pilot (delegated Microsoft Graph)

**Pilot only, not production.** A separate Preview deployment can connect the already approved Entra app using a normal web OAuth authorization-code flow (PKCE + offline access). The connection is not the previous PowerShell session. Microsoft may still request consent for the web setup or enforce periodic sign-in. Do not circumvent tenant approval.

The pilot reads only minimal Inbox header metadata for the configured test sender after connection. It accepts a subject with `[TEST]` anywhere or `- TEST` at the end, regardless of case, excess spaces, or Unicode dashes; it excludes replies and forwards. It checks the marker and sender before requesting the unique body as plain text, validates the message again, and creates a test ticket per immutable message ID. Unmatched messages are not read beyond the required header metadata, and the mailbox is never modified. The parser recognizes labelled fields, common Greek/English aliases and conservative inline phone/serial hints. For a natural-language report without an explicit problem field it preserves a bounded, signature-stripped description, leaving unknown fields empty; missing required fields become `Ελλιπές`. No AI provider is used. It saves only normalized fields and the bounded problem description, not the complete raw body or attachments. Standard signature separators are recognized; arbitrary freeform signatures are not guaranteed to be identifiable. Replies such as `Re: CashDro Ticket - TEST` are not new tickets. Thread updates are deliberately deferred for the production workflow.

## Set up the isolated preview

1. In Vercel, use a protected Preview deployment of the Git branch. Do not add these settings to Production. Keep the existing deployment and Gmail workflow untouched. Use a currently patched Next.js release; this branch includes an update to 15.5.31 (December 2026 security release). Review the upgrade and keep dependencies supported before any live data/credentials are used.
2. Use the existing **Track Mate Email Inbox TEST** spreadsheet, with the original `EMAIL_INBOX_TEST` tab. Keep it private, share editor access with an approved test service account, and set both `GOOGLE_SHEET_ID` and `OUTLOOK_PILOT_SHEET_ID` in this Preview to the same test spreadsheet ID. The code checks the spreadsheet name and test tab and refuses other IDs. For the isolated Preview login, use a unique test admin in `OUTLOOK_PILOT_ADMIN_USERNAME` and a random test-only password of at least 20 characters in Vercel Secret `OUTLOOK_PILOT_ADMIN_PASSWORD`, scoped to the `outlook-email-pilot` Preview branch. No password is stored in the spreadsheet. The app refuses missing or weak pilot credentials and the pilot login is unavailable on other branches or Production. Do not copy production records or credentials into the test sheet.
3. Get the exact **stable Preview origin** from Vercel, e.g. `https://your-preview.vercel.app` (no trailing slash). Entra → App registrations → the approved test app → Authentication → Add a platform → **Web** → register `<preview origin>/api/outlook-pilot/callback`. Keep the prior desktop redirect URIs intact. The approved delegated `Mail.Read.Shared` is the only Graph mailbox scope needed, plus `offline_access` during OAuth. If admin approval is requested, stop and ask the company's admin.
4. Under Certificates & secrets, have the authorized app owner create a short-lived pilot client secret or use the company's approved credential workflow. The current pilot implementation uses a confidential web client secret. Put its **Value** directly in the Vercel Preview's encrypted environment variables, never in chat, the repository, the browser, or a Sheet. Store the expiry date and revoke the credential when the pilot ends. Generate two independent strong random secrets for `COOKIE_SECRET` and `OUTLOOK_PILOT_TOKEN_KEY` (32 random bytes base64; for example `openssl rand -base64 32`, generated privately). For the existing Google account use only approved service-account credentials, not personal credentials.

### Preview variables (server-only unless explicitly prefixed)

| Variable | Value |
| --- | --- |
| `OUTLOOK_PILOT_ENABLED` | `true` |
| `NEXT_PUBLIC_OUTLOOK_PILOT_ENABLED` | `true` (shows the link in Tickets) |
| `OUTLOOK_PILOT_ORIGIN` | Exact fixed HTTPS Preview origin |
| `OUTLOOK_PILOT_TENANT_ID` | Directory (tenant) ID |
| `OUTLOOK_PILOT_CLIENT_ID` | Application (client) ID |
| `OUTLOOK_PILOT_CLIENT_SECRET` | Short-lived approved app secret value |
| `OUTLOOK_PILOT_MAILBOX` | Existing approved shared mailbox address/UPN |
| `OUTLOOK_PILOT_TEST_SENDER` | Your approved test-sender address only |
| `OUTLOOK_PILOT_ADMIN_USERNAME` | Test TrackMate admin login |
| `OUTLOOK_PILOT_ADMIN_PASSWORD` | Unique test-only password (20+ characters), Vercel Secret |
| `OUTLOOK_PILOT_SHEET_ID` | Exact test Sheet ID (same as `GOOGLE_SHEET_ID`) |
| `GOOGLE_SHEET_ID` | Same test Sheet ID, NOT live TrackMate |
| `GOOGLE_SERVICE_ACCOUNT_KEY` | Approved test Google service-account JSON in base64 |
| `COOKIE_SECRET` | Independent, strong test-only session secret |
| `OUTLOOK_PILOT_TOKEN_KEY` | Independent 32 random bytes, base64 |
| `OUTLOOK_PILOT_SYNC_SECRET` | Optional independent strong secret (32+ characters), only when enabling scheduled test |

Never use the old insecure development default cookie secret. The refresh token is encrypted using AES-256-GCM in the test spreadsheet (`OUTLOOK_CONNECTION_TEST`), bound to the exact app, mailbox, test sender, admin, origin and sheet; the key is server-only. Rotated refresh tokens are saved before importing messages. The test tickets are in `OUTLOOK_TICKETS_TEST`; the ordinary Tickets sheet and existing `EMAIL_INBOX_TEST` are not used by the importer. If the Preview deployment is protected, sign into Vercel Preview in the browser first. Do not disable protection to make OAuth or scheduled calls work.

## Manual acceptance test

Redeploy the Preview with those environment variables. Sign in with the isolated TrackMate test admin, navigate to Tickets → **Σύνδεση με Outlook (TEST)** (or open `/outlook-pilot`). Click **Σύνδεση με Outlook** and complete Microsoft sign-in. If the app is not approved/authorized, keep it disconnected. Do not export or copy PowerShell access tokens. After a successful web connection, send *new* synthetic email (previous test emails will not import):

```
Subject: CashDro Ticket - TEST

Κατάστημα: TEST STORE
Διεύθυνση: TEST 1
Ταχυδρομικός κώδικας: 00000
Υπεύθυνος: TEST USER
Τηλέφωνο: 0000000000
Σειριακός αριθμός: TEST-001
Πρόβλημα: Το CashDro δεν δέχεται χαρτονομίσματα.
```

Click **Έλεγχος νέων email**. Expect 1 new `OUTLOOK-TEST-…` with all fields and no signature in the problem. A second check should show 0 new and 1 already imported. Send a synthetic email with unrelated subject: expect 0 new. Then send a new email with the subject `[test] Χρειάζομαι βοήθεια` and a conversational description (e.g. `Το CashDro δεν λειτουργεί. Το τηλέφωνό μου είναι 0000000000.`): expect 1 incomplete with missing labels and the description preserved. Do not use any actual customer information in this test. Verify the ordinary tickets and existing emails remain unaffected. The manual check is supported without any scheduler setup.

## Optional automation after acceptance test

For automated pilot, use the existing company-approved Google Apps Script scheduler or another authorized scheduler to POST `<preview origin>/api/outlook-pilot/run`, header `x-outlook-pilot-secret` = the configured secret. `google-apps-script/OutlookPilot.gs` provides a separate optional five-minute trigger; it does not replace the existing Gmail script. Set the two private Script Properties `OUTLOOK_PILOT_RUN_URL`, `OUTLOOK_PILOT_SYNC_SECRET`, then run `installOutlookPilotPoll` once. If Vercel Deployment Protection blocks the scheduler, keep using manual checks or ask the owner to configure approved machine access rather than disabling protection. `stopOutlookPilotPoll` removes only this trigger. A scheduled invocation returns counts/status, never credentials or raw messages. Reauthorization needed or other failure is visible on the pilot screen. No scheduled job is installed by this branch.

The Sheet lock uses a unique hidden tab name to serialize OAuth state changes and imports. If a function is forcibly terminated, a stale `__OUTLOOK_PILOT_LOCK` may remain. A responsible admin should disable the pilot scheduler, verify that no import is still running, then remove **only this lock tab** from the isolated test sheet. Do not remove it automatically on a timer. If a write result is uncertain, the next poll checks durable message keys before retrying. The pilot has an eight-page limit and is deliberately intended for small synthetic batches. If the batch grows, stop and review the schedule before extending it. Reconnecting advances the start date to the new connection; use a new synthetic test email after reconnecting.

## Before real customer intake

Do not merge or enable against live TrackMate based on the pilot alone. Confirm company authorization for processing the shared mailbox, hosting and storage; establish a secure durable production credential store; scope access to only the approved mailbox (app-only Exchange Application RBAC preferred); make a production-grade deduplicated ticket queue, allowlist or review rules for senders, persistent cursor/retry handling, and safe reply-to-existing-ticket logic. For production use a durable intake/review queue: classify clear support requests from subject and body while routing uncertain messages for human review, never dropping them silently. Explicitly exclude test-marked messages and route replies to the existing ticket; handle unrelated mail according to agreed mailbox policy. Do not send customer emails to an external AI provider without company authorization. Agree on fields and notification behavior and verify rollback. Keep the original customer web form functional throughout testing.

Official references: [Microsoft OAuth auth-code flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow), [Graph shared mail](https://learn.microsoft.com/en-us/graph/outlook-share-messages-folders), [text message body](https://learn.microsoft.com/en-us/graph/api/message-get), [immutable IDs](https://learn.microsoft.com/en-us/graph/outlook-immutable-id), [Exchange application RBAC](https://learn.microsoft.com/en-us/exchange/permissions-exo/application-rbac), [Next.js security release](https://nextjs.org/blog/december-2026-security-release).

Local tests with no Microsoft/Google connection: `node --test tests/outlook-pilot.test.mjs`, `npm run build`, then `node tests/outlook-pilot-smoke.mjs` (uses a temporary local server with dummy settings; verifies login/authorization boundaries without connecting to either service).
