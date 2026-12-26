# Security model — Just Us 20.1 (standard private chat)

The owner chose to discontinue end-to-end encryption for new text and media.
New content is server-readable. Membership, plan/eligibility checks, HTTPS,
rate limits, authenticated role permissions and earlier safety controls remain.
The service does not promise absolute confidentiality.

The additive migration creates a private RLS-enabled acceptance table and
new standard-chat RPCs. Both members must personally accept official-v3
terms before standard writes and standard sync. The existing encryption-only
write functions are not changed. No migration updates or deletes existing
accounts, room commitments, media, messages, or earlier consent rows.
New standard editing rejects historical ciphertext and attachments. Explicit
sender deletion remains available; never automatically clear old history.

Legacy decryption is optional and read-only, using the key already saved in
the previous version's browser IndexedDB. The app never creates, transmits or
requests a key for standard chat. Missing or incompatible keys leave old content
unavailable, and new messaging works normally. Previously encrypted history
is not decrypted on the database. Keep old keys privately if needed.

Do not advertise end-to-end encryption for new content; update marketing,
policies, consent and support materials accordingly. The hosting and DB
operators can access standard stored content when authorized. No independent
security audit, real staging SQL acceptance test, or live mobile verification
has been completed for this build.
