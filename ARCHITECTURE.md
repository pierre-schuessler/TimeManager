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
```

## Main rule

Only code under `io/` deals with external persistence or Firebase auth.

- `ui/` renders the interface and handles user input.
- `core/` contains pure functions: durations, dates, statistics, agenda simulation, task calculations, and timer math.
- `timer.js` manages the worker, ticking, resume, and catch-up by reading and writing through the store.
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

If a requested day node doesn't exist, the Firebase backend does a one-key `orderByKey().limitToFirst(1)` peek at the agenda root to detect legacy flat-format maps. Only when that peek indicates legacy data is the agenda read, converted, and rewritten immediately in the day-partitioned layout.

## Agenda layout

Agenda data is stored by day and time slot instead of as one large flat object:

```text
agenda/{YYYY}/{MM}/{DD}/{HH:MM}
```

For example:

```text
agenda/2026/03/10/08:15
```

Only slots containing busy blocks or recorded work need to be stored. Timer ticks and agenda edits can read or write individual days or slots.

## Authentication flow

Authentication and persistence are separated from the normal signed-out experience. A signed-out user can use the app locally and sees:

- **Sign up to save your progress**
- **Log in**

Sign-up and login are separate actions:

1. **Sign up** creates an account, migrates the local snapshot into Firebase, wipes the local copy, and switches the store to Firebase.
2. **Log in** only signs into an existing account. It does not create an account, and it does not migrate or delete local data.
3. **Log out** switches the store back to the local backend.

If sign-up migration fails before the local data is wiped, the local data remains available.

## Firebase debug panel

`ui/debug.js` renders a small fixed panel showing live Firebase SDK call counts (`get`, `set`, `update`, `onValue`), active listeners, snapshot events, and recent operations. It opens only when the signed-in account's normalized email (trimmed, lowercased) has a SHA-256 hash listed in `src/debug-config.js`, and it closes on logout. `core/sha256.js` provides the synchronous hash helper.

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
  ui/
    modal.js
    header.js
    auth-modals.js
    tasks.js
    focused.js
    scales.js
    agenda.js
    statistics.js
    help.js
    debug.js
  io/
    firebase.js
    auth.js
    store.js
    local-backend.js
    firebase-backend.js
tests/
  v2/
```

`tests/v2/all-tests.mjs` is the single test suite, with the fake browser, clock, Firebase SDK and harness helpers alongside it in `tests/v2/`.
