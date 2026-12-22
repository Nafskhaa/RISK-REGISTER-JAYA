# Security Specification — Risk Register MHKN (Phase 0 TDD)

## 1. Data Invariants
1. **Strict RBAC & Unit Isolation**: Only `admin_qr` (bootstrapped verified owner email or active `users/{uid}` with `role == 'admin_qr'`) may view, create, edit, or delete data across all units, manage accounts, and manage units.
2. **Unit Isolation**: An authenticated `unit` user (`users/{uid}.role == 'unit'` and `active == true`) can ONLY read, create, update, or delete `risks` where `ownerPrimary == users/{uid}.unitName`. Cross-unit reads, list queries, creates, updates, or deletes MUST return `PERMISSION_DENIED`.
3. **1 Unit = 1 Account**: `unit_accounts/{unitId}` enforces at the database key level that each unit can be assigned to at most one user account.
4. **Unique Username**: `usernames/{usernameKey}` enforces unique lowercase usernames.
5. **No Plaintext Passwords**: No document in Firestore may contain a `password` field; all credentials are managed exclusively by Firebase Authentication.
6. **Immutable Risk Codes**: `riskCodeMhg`, `riskCodeUnit`, `year`, `category`, `ownerPrimary`, `createdByUid`, and `createdAt` cannot be modified after a risk document is created.
7. **Monotonic Atomic Counters**: `risk_counters/{counterId}.lastSeq` may only increment by `+1` for unit users and never reset on risk deletion.
8. **PII Isolation**: `users/{userId}` documents (containing emails) are readable ONLY by `admin_qr` or `request.auth.uid == userId`. No blanket `list` is allowed on `users`.
9. **Temporal Integrity**: `createdAt` on create and `updatedAt` on create/update must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Risk List**: Anonymous request `list /risks` -> `PERMISSION_DENIED`.
2. **Email Spoofing Admin**: Authenticated user with `email == 'nafisarahmat03@gmail.com'` and `email_verified == false` attempting `list /users` -> `PERMISSION_DENIED`.
3. **Self-Assigned Admin Role**: Authenticated user without admin privileges creating `/users/{ownUid}` with `{ role: 'admin_qr', active: true }` -> `PERMISSION_DENIED`.
4. **Plaintext Password Injection**: Admin or user writing `{ ..., password: 'secret123' }` to `/users/{uid}` -> `PERMISSION_DENIED` (blocked by `hasOnly` key allowlist).
5. **Cross-Unit Risk Read**: Unit `IT` user executing `get /risks/{farmasiRiskId}` where `ownerPrimary == 'FARMASI'` -> `PERMISSION_DENIED`.
6. **Cross-Unit Risk Create**: Unit `IT` user creating `/risks/r1` with `{ ownerPrimary: 'IGD', createdByUid: itUid, ... }` -> `PERMISSION_DENIED`.
7. **Shadow Field Update**: Unit `IT` user updating `/risks/{itRiskId}` with extra ghost field `{ isApprovedByDirector: true }` -> `PERMISSION_DENIED`.
8. **Risk Code Tampering**: Unit `IT` user updating `/risks/{itRiskId}` changing `riskCodeMhg` or `riskCodeUnit` -> `PERMISSION_DENIED`.
9. **Counter Decrement Attack**: Unit `IT` user updating `/risk_counters/unit_2026_IT_O` with `lastSeq: existing.lastSeq - 1` -> `PERMISSION_DENIED`.
10. **Cross-Unit Counter Hijack**: Unit `IT` user incrementing `/risk_counters/unit_2026_PHA_O` -> `PERMISSION_DENIED`.
11. **PII Scraping**: Unit `IT` user executing `get /users/{otherUid}` or `list /users` -> `PERMISSION_DENIED`.
12. **Resource Poisoning / ID Injection**: Any user creating `/risks/../../evil_1500_char_id` or passing `description` > 1000 chars or `severity: 99` -> `PERMISSION_DENIED`.
