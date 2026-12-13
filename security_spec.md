# Security Specification — THPTQG & V-ACT 2027 Cloud Sync

## Data Invariants
1. **Admin Authority**: Only verified administrators (`request.auth.token.email_verified == true` and bootstrapped admin email or `/admins/{uid}` record) can create, update, or delete `/exams`, `/documents`, `/documents/{docId}/pdfChunks`, and `/schedules`.
2. **Master Gate on PDF Chunks**: A `/documents/{docId}/pdfChunks/{chunkId}` document can only be created if parent `/documents/{docId}` exists, and can only be read when parent `/documents/{docId}.visibility == 'public'` (or caller is Admin).
3. **PII Isolation**: User emails live strictly in `/users/{userId}/private/{infoId}`, readable only by `owner` or `admin`. Public `/attempts` never include email PII.
4. **No Self-Privilege Escalation**: Creating `/users/{userId}` forbids `role == 'admin'` unless caller already passes `isAdmin()`. Users cannot mutate `role` or `uid` on update.
5. **Strict Server Timestamps & Immutable Fields**: `createdAt == request.time` on create; `createdAt` and owner/creator UIDs remain immutable on update.
6. **Bounded Payloads & Safe IDs**: Every document ID passes `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars), and every string/list has an explicit `.size()` bound.

## Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Student Exam Creation**: Non-admin attempts `create /exams/fake-1` -> DENIED.
2. **Student Document Deletion**: Non-admin attempts `delete /documents/doc-1` -> DENIED.
3. **Admin Email Spoof (`email_verified: false`)**: Unverified token matching admin email attempts `create /exams/spoof-1` -> DENIED.
4. **Shadow Field Injection on Exam**: Admin sends extra ghost field `isHacked: true` -> DENIED (`hasOnly` check).
5. **Self-Assigned Admin Role**: New student creates `/users/{uid}` with `role: 'admin'` -> DENIED.
6. **Role Escalation Update**: Student updates `/users/{uid}` changing `role` from `'user'` to `'admin'` -> DENIED.
7. **PII Blanket Read**: Student A attempts `get /users/studentB/private/profile` -> DENIED.
8. **Orphaned PDF Chunk**: Admin attempts `create /documents/nonexistent/pdfChunks/chunk_0` -> DENIED (`exists()` parent check).
9. **Attempt Identity Spoofing**: Student A creates `/attempts/att-1` with `userId: 'studentB'` -> DENIED.
10. **ID Poisoning**: Creating `/exams/../../bad$id` or 200-char ID -> DENIED (`isValidId`).
11. **Backdated Timestamp**: Creating `/attempts/att-1` with client timestamp != `request.time` -> DENIED.
12. **ReadCount Value Poisoning**: Student updates `/documents/doc-1` setting `readCount: 999999` or mutating `title` -> DENIED (`affectedKeys().hasOnly(['readCount', 'updatedAt'])` and `readCount == existing().readCount + 1`).
