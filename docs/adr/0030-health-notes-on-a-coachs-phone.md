# 0030. Health notes on a coach's phone

- Status: Accepted (2026-12-22, 048 plan gate; takes effect when 048 merges)
- Date: 2026-12-22
- Feature: specs/048-coach-emergency-page
- Extends: [0029](0029-child-details-and-hidden-addresses.md); related: [0007](0007-audit-logging.md), [0017](0017-permissions-by-team-position.md)

## Context

- Coaches need health notes and phone numbers where there is no signal, so a copy must sit on their phones. Until now the app kept no personal data on a phone except the sign-in.
- With no connection and an expired token, the auth library reports "signed out" although the sign-in is still stored.

## Decision

- **One encrypted file, its key in the keychain** (AES-256-GCM, `expo-crypto`; key on this phone only, and on iPhone readable only while the phone is unlocked). A phone with no screen lock keeps nothing.
- **The server's answer is the whole truth:** each one replaces the copy. The copy also ends by itself after the season's last day, or 7 days without an answer. Sign-out deletes the key first.
- **Sending is recorded by the server, opening by the phone.** The phone gives each opening an id and sends it when it can; the server accepts it only for notes it had sent to that coach.
- **"No connection" is its own session state,** never a sign-out.

## Alternatives considered

- **The notes in the keychain itself,** in 2 KB pieces: the app's helper deletes the old value before writing the new one, so a crash could lose the only copy.
- **Phone numbers only offline:** the allergy is what matters first.
- **Fetching one player at a time:** nothing is there when the signal goes.

## Consequences

- A lost phone can't be wiped from afar. Its screen lock and the missing key protect the file.
- A removed coach who stays offline can read the copy for up to 7 days.
- Any later offline data about children (rosters, weigh-ins) follows this pattern.
