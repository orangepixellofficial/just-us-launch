# Security notes — Just Us 20.0 RC

The migration and client are a candidate for independent security review,
not a production security certification. Content encryption is unchanged
from 17.4: AES-GCM with fresh 96-bit IVs, room/sender/content metadata bound
as additional authenticated data. The persistent room commitment remains
the check for every recovered key. Nothing can recover a missing old key.

Device keys: non-extractable ECDH private key and non-extractable AES-GCM
vault key stored in IndexedDB, with an encrypted room code. Public keys
and per-recipient envelopes are relayed through authenticated, room-scoped
RPCs. The database stores no raw room keys. AAD and HKDF domain separate
space and sender/recipient identifiers. First device registration is
serialized. Newly registered extra devices require an explicit approval
or the optional legacy code. Device storage relies on the browser and
same-origin protections; it is not hardware-backed by this application.

Threat limits: public-key binding relies on authenticated account and
server-provided directory for first use. An active server can substitute
a first public key or modify JavaScript, and a compromised device or
account may expose data. Out-of-band fingerprint comparison reduces
substitution risk for extra-device approval. The design has no ratchet,
forward secrecy, post-compromise security, identity transparency, or
revocation/rotation for already granted keys. Do not use absolute E2EE
claims. Content and metadata stored in plaintext under prior versions
are not retroactively protected. Calls and shared features remain outside
this room-key layer.

Review gates: PostgreSQL tests of all RPC roles and membership cases;
cross-browser/device test in actual HTTPS staging; adversarial key and
session tests; rate-limit/abuse tests; independent cryptographic review;
database backup and migration rollout test. See START-HERE.txt.

Legal references checked:
- Digital Personal Data Protection Act and 2025 phased commencement:
  https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf
- Digital Personal Data Protection Rules:
  https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf
- Current intermediary rules index:
  https://www.meity.gov.in/documents/act-and-policies/information-technology-intermediary-guidelines-and-digital-media-ethics-code-rules-2021-IjM5QjMtQWa

The legal pages are drafts for operator and qualified professional review.
They cannot eliminate mandatory legal liability or duties. Verify and
operationalize the applicable requirements before real paid release.
