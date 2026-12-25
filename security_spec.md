# Security Specification — TETHERBOUND

## 1. Data Invariants
1. A `UserProfile` (`/users/{uid}`) may only be created or modified by its verified owner (`uid == request.auth.uid && email_verified == true`) and contains zero PII (no email/phone/address).
2. `UserPrivate` (`/users/{uid}/private/{docId}`) strictly isolates user email and platform preference to `request.auth.uid == uid`.
3. A `RoomMember` (`/rooms/{roomId}/members/{uid}`) cannot exist unless its parent `/rooms/{roomId}` document exists.
4. Finished `GameRoom` records (`status == 'finished'`) are terminally locked against client updates.
5. `LeaderboardEntry` records are append-only by verified owners and validated against strict altitude/score/time bounds with `createdAt == request.time`.
6. `AppRelease` update manifests are read-only for players and writable strictly by trusted `/admins/{uid}` documents.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated profile creation (`/users/evil`) -> DENIED.
2. Owner UID spoofing (`uid: "victim"` while auth is `"attacker"`) -> DENIED.
3. Ghost/shadow field injection (`isAdmin: true`) on `/users/{uid}` -> DENIED by `hasOnly`.
4. Reading another user's private PII (`/users/victim/private/profile`) -> DENIED.
5. Forged `createdAt` / `updatedAt` timestamp in the past -> DENIED by `== request.time`.
6. 1.5KB junk document ID poisoning -> DENIED by `isValidId()`.
7. Creating a room member pointing to a nonexistent parent room -> DENIED by `exists()`.
8. Updating a `finished` room back to `waiting` -> DENIED by terminal state lock.
9. Overwriting another player's leaderboard record -> DENIED (`allow update: if false`).
10. Injecting negative score or impossible altitude (`99999`) -> DENIED by numeric bounds.
11. Modifying `/releases/latest` as a normal player -> DENIED by `isAdmin()`.
12. Unscoped list query on `/users` returning other players -> DENIED by `resource.data.uid == request.auth.uid`.
