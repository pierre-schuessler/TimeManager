# Time Manager v2 architecture

The goal of v2 is to separate rendering, pure logic, timers, auth, and storage. The UI should never need to know whether the current data comes from localStorage or Firebase.

```mermaid
flowchart TD
    UI["ui/<br/>renders and collects input"]
    CORE["core/<br/>pure calculations"]
    TIMER["timer.js<br/>worker ticks and catch-up"]
    HUB["io/store.js<br/>state cache and backend selection"]
    LOCAL["io/local-backend.js<br/>localStorage"]
    FIREBASE["io/firebase-backend.js<br/>Firebase RTDB"]
    AUTH["io/auth.js<br/>sign-up, log in, log out"]
    FRIENDS_IO["io/friends.js<br/>friends service"]
    FRIENDS_UI["ui/friends.js<br/>Friends panel, link, QR scanner"]
    FB["io/firebase.js<br/>Firebase initialization"]

    UI --> HUB
    TIMER --> HUB
    CORE -.-> UI
    CORE -.-> TIMER
    AUTH --> HUB
    HUB -->|signed out| LOCAL
    HUB -->|signed in| FIREBASE
    FIREBASE --> FB
    AUTH --> FB
    FRIENDS_UI --> FRIENDS_IO
    FRIENDS_UI --> CORE
    FRIENDS_IO --> FB
    MAIN["main.js"] --> FRIENDS_UI
    MAIN --> FRIENDS_IO
```

## Main rule

Only code under `io/` deals with external persistence or Firebase auth.

- `ui/` renders the interface and handles user input.
- `core/` contains pure functions: durations, dates, statistics, agenda simulation, task calculations, and timer math.
- `timer.js` manages the worker, ticking, resume, and catch-up by reading and writing through the store. Running work is staged in memory on ticks; the backend is only written when a task starts and when it stops.
- `io/store.js` is the state hub. Other modules ask it for data and submit changes through it.
- `io/local-backend.js` and `io/firebase-backend.js` implement storage operations for their respective backends.
- `io/auth.js` handles sign-up, login, logout, and session changes.
- `io/firebase.js` is the only file that imports Firebase from the CDN. It also keeps call/snapshot counters for the debug panel; `main.js` injects them into `ui/debug.js` so UI code never imports Firebase directly.

There is no separate backend-interface module. `io/store.js` defines and uses the operations that the two backends must provide.

## Store and lazy loading

`store.js` owns the in-memory cache. Most reads come from that cache. If requested data is missing, the store loads only the required section or agenda days from the active backend.

At startup, the app eagerly loads:

- `timeScales`
- `tasks`

Other data can load when needed:

- `statistics` when the statistics view is opened
- agenda days when the agenda window, simulation, timer catch-up, or an edit requires them

This avoids downloading or parsing the user's entire history before showing the main screen.

When signed in, Firebase reads are scoped too. The store never subscribes to the whole `users/{uid}` tree. It keeps `onValue` listeners only on the sections it uses (`timeScales`, `tasks`, `statistics`) and on the agenda day nodes currently visible in the window. Shifting the agenda window unsubscribes the days that left and subscribes/loads the days that entered. Agenda history outside the window is neither watched nor downloaded.

If a requested day node doesn't exist, the Firebase backend peeks at the agenda root with one-key `orderByKey().startAt(...).limitToFirst(1)` queries to detect legacy flat-format maps. Year branches (`YYYY`) sort before ISO keys, so the peek skips past each year key in turn; this catches legacy entries in a mixed root where new day branches and old flat entries coexist. Only when a legacy key is found is the agenda read, converted, and rewritten immediately in the day-partitioned layout.

## Agenda layout

Agenda data is stored by day and time slot instead of as one large flat object:

```text
agenda/{YYYY}/{MM}/{DD}/{HH:MM}
```

For example:

```text
agenda/2026/03/10/08:15
```

Only slots containing busy blocks or recorded work need to be stored. Agenda edits can read or write individual days or slots; the running timer writes the days it touched only when the task stops.

## Timer persistence

A running task causes exactly one backend write when it starts and one when it stops:

1. **Start** optimistically marks the task running and starts the timer UI immediately, then persists the task once (`running: true`, `startedAt`, `lastTimerUpdateAt`, `agendaRecordedAt`, and a `timerBaseline` copy of the pre-session `times`). If that write fails, the optimistic start is rolled back to stopped. No agenda work is written at start.
2. **Ticks** never write to the backend. Each tick recomputes the task's elapsed in memory from the baseline and stages the new agenda work in the store cache only (`stageAgendaDays`) so the UI stays live in place.
3. **Stop** updates the stopped state and UI immediately, then commits everything in one backend call (`saveTaskAndAgendaDays`): the final task (elapsed recomputed from the session start, `timerBaseline` removed) and every agenda day touched by the session. Switching tasks stops the previous task optimistically and starts the next one without waiting for either write first. The final day nodes are rebuilt from the cache minus the temporary tick staging plus the full allocation from the session anchor to the stop time. On Firebase this is a single multi-path `update` under `users/{uid}` carrying the task and pruned day nodes.

Resuming a task after a reload (or a remote start) also writes nothing. The away gap is staged in memory and only committed on stop. Legacy running tasks without a stored baseline derive it from the task's current `times` and use `agendaRecordedAt` (or `lastTimerUpdateAt`) as the agenda anchor, so previously persisted partial sessions are not counted twice.

## Authentication flow

Authentication and persistence are separated from the normal signed-out experience. A signed-out user can use the app locally and sees:

- **Sign up to save your progress**
- **Log in**

Sign-up and login are separate actions:

1. **Sign up** creates an account, migrates the local snapshot into Firebase, wipes the local copy, and switches the store to Firebase.
2. **Log in** only signs into an existing account. It does not create an account, and it does not migrate or delete local data.
3. **Log out** switches the store back to the local backend.

If sign-up migration fails before the local data is wiped, the local data remains available.

## Friends

Friends are account-only and live entirely in `io/friends.js`; `ui/friends.js` renders the dedicated Friends modal and the display-name editor, `ui/theme.js` owns the Settings tabs and mounts that editor in Profile, and `core/friends.js` / `core/qr.js` hold pure code, friend-view derivation, sanitizing, and QR logic. UI and core never import Firebase or touch `localStorage`.

Data model:

```text
users/{uid}/profile              { friendCode, createdAt, updatedAt }
users/{uid}/settings/displayName string
friendCodes/{code}               { uid }
users/{uid}/friends/{fuid}       { since, code }
```

- Friend codes are 8 characters from `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (no `I`, `L`, `O`, `0`, `1`), formatted as `XXXX-XXXX` in link prompts and messages. Codes are internal to invite links and are not displayed as a standalone code in the Friends modal.
- On activation the service ensures the canonical profile and `friendCodes/{code}` index exist and stores the display name at `users/{uid}/settings/displayName` (defaulting from the email local part). A legacy `profile.displayName` is migrated to `settings/displayName` and removed from the profile. Updating the display name writes only `settings/displayName`.
- Friends read each other's own data directly: there is no denormalized `public` snapshot. The read-only friend view is derived by `buildFriendView` from `settings/displayName`, `tasks`, `timeScales`, and `statistics`; no writes happen on timer ticks or on local data changes.
- Adding/removing a friend updates both users' `friends` entries in one root multi-path update (per-path `set` fallback).
- Reads and listeners are scoped: own `profile`, own `settings/displayName`, own `friends`, `friendCodes/{code}` lookups, and four listeners per friend (`users/{friendUid}/settings/displayName`, `tasks`, `timeScales`, `statistics`) only while the Friends modal is open. Closing Friends, removing a friend, or logging out clears every listener.
- Invite links use `?friend=CODE`. On load the parameter is consumed immediately and stripped from the URL: signed out stores the pending code and opens the Friends sign-in prompt; your own code opens a playful modal; another valid code adds the friend and opens the Friends modal with a confirmation. The QR code encodes the same invite link, and the link can be copied from the Friends modal. Friends exchange only by sending the link or by scanning the QR code with an external camera to open the link; there is no in-app add input, code display, or QR scanner.
- The Friends modal holds the QR code, copyable invite link, link-result messages, and live friend list. The Settings Profile tab holds only the account card (signed-in email/logout or login/sign-up) and the display-name editor; the Settings modal keeps a fixed height, the Profile button stays at the bottom of the full-height sidebar, and only the right content pane scrolls when a tab is too tall.

### Required Firebase rules

The repo does not ship a database-rules file, so the Firebase project must allow:

- authenticated write to `users/$uid/profile`, `users/$uid/settings/displayName`, and `users/$uid/friends/$friendUid` when `auth.uid === $uid`; friend entries also need `auth.uid === $friendUid` for the mutual add/remove write;
- authenticated read of `users/$uid/friends`, `users/$uid/profile`, and `users/$uid/settings/displayName` for that same user;
- authenticated read of `friendCodes/$code`;
- authenticated read of a friend's `users/$uid/tasks`, `users/$uid/timeScales`, `users/$uid/statistics`, and `users/$uid/settings/displayName` (restrict these to connected friends where possible);
- write to `friendCodes/$code` only by its owner (`auth.uid === uid` and the code matches `users/$uid/profile/friendCode`).

Existing `tasks`, `timeScales`, `statistics`, and `agenda` rules continue to apply.

## Firebase debug panel

`ui/debug.js` renders a small fixed panel showing live Firebase SDK call counts (`get`, `set`, `update`, `onValue`), active listeners, snapshot events, and recent operations. It is available only when the signed-in account's normalized email (trimmed, lowercased) has a SHA-256 hash listed in `src/debug-config.js`: those accounts see an extra Debug button in the top bar, and the panel stays closed until that button is pressed (pressing it again toggles the panel). Both button and panel are removed on logout. `core/sha256.js` provides the synchronous hash helper.

## File layout

```text
index.html
style.css
timerWorker.js
service-worker.js
src/
  main.js
  debug-config.js
  timer.js
  audio.js
  progress-morph.js
  core/
    duration.js
    dates.js
    tasks.js
    stats.js
    agenda.js
    timer-math.js
    sha256.js
    friends.js
    qr.js
  ui/
    modal.js
    header.js
    auth-modals.js
    tasks.js
    focused.js
    scales.js
    agenda.js
    statistics.js
    friends.js
    help.js
    debug.js
  io/
    firebase.js
    auth.js
    store.js
    local-backend.js
    firebase-backend.js
    friends.js
tests/
  v2/
```

`tests/v2/all-tests.mjs` is the single test suite, with the fake browser, clock, Firebase SDK and harness helpers alongside it in `tests/v2/`.
