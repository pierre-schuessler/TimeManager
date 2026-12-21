# Time Manager

Time Manager is a single-page productivity app for balancing the work you want to do against the time you actually have available. It helps you define goals over multiple time scales, track real elapsed work, and visualize how much time is left to act on your priorities.

## What it does

The app is organized around three main views:

1. Tasks
   - Create, edit, delete, and reorder tasks.
   - Assign a target amount of work to each task for each time scale.
   - Start and stop timers directly from the task list.
   - Mark tasks as habits and keep progress streaks for recurring work.
   - Open a focused full-screen task view with progress details and subtasks.
   - Add subtasks with optional deadlines and study-day tracking.

2. Time scales
   - Define overlapping periods such as daily, weekly, or custom-duration cycles.
   - Set a scale start date and duration in days.
   - See combined progress across every task in that time window.
   - Track streaks, completion status, and whether the required work has been achieved.

3. Agenda
   - View a 15-minute calendar grid.
   - Drag across the agenda to mark busy periods such as sleep, work, or appointments.
   - Automatically subtract busy time from the amount of usable time remaining in each scale.
   - See task work plotted on the same schedule for a clearer picture of how time is being spent.
   - See at most one combined free-time limit per day, naming the scale goals that would become impossible without starting by that time.

## Additional features

- Audio notifications for milestone events and alerts.
- Real-time timer updates as work is being tracked.
- Detailed progress statistics and history for each time scale.
- "Give up" lockout flow to help discourage overwork after a reset event.
- Firebase authentication and real-time sync for account-backed data.
- Friends: share an invite link or QR code to see friends' live working status, progress, and statistics.
- Local migration tools for moving existing browser data into a Firebase account.

## Running the app

This project is a static front-end app. There is no package installation or build step.

1. Open the repository folder in a browser from a local web server, or run:

   ```bash
   cd /workspaces/TimeManager
   python3 -m http.server 8000
   ```

2. Visit `http://localhost:8000` in your browser.

Using a local server is recommended because the app loads JavaScript modules and browser assets from the project directory.

## Installing the app

Time Manager includes a web app manifest, install icons, and a service worker for its cached app shell and offline page. Installability requires a secure context: use HTTPS in deployment (or `localhost` during development). The manifest and service-worker URLs are relative to the app, so the app can also be hosted under a subdirectory.

## Data storage

The app supports two storage modes:

- Local browser storage: data is saved in `localStorage` when no account is signed in.
- Firebase-backed storage: when signed in, the app syncs the current state to Firebase Realtime Database.

The UI also includes a migration action to copy local data to the active Firebase account.

## Friends

Friends require a signed-in Firebase account. Open the **Friends** button in the header to see a QR code, a copyable invite link of the form `https://<your-app>/?friend=CODE`, and your friend list. Your display name can be edited under **Settings → Profile**.

- **Adding friends:** Adding happens only by opening a shared invite link. Send your link through a messaging service, or let a friend scan the QR code with their phone camera, which opens the same link. Opening the link signs the visitor in if needed, adds the friend, opens the Friends modal, and removes the parameter from the URL. Opening your own link shows a playful reminder instead of adding anyone. There is no in-app code entry or scanner.
- **Live status:** Friends read your own data directly while the Friends modal is open — display name (stored in Settings), tasks, time scales, and statistics. There is no public snapshot to publish: starting or stopping a timer writes only your normal task data, and ticks never write.

Firebase Realtime Database rules must allow authenticated reads of `friendCodes/{code}` and, for connected friends, the display name and tracking data under `users/{uid}` (`settings/displayName`, `tasks`, `timeScales`, `statistics`), owner-only writes to `profile`, `settings/displayName`, and `friendCodes/{ownCode}`, and cross-user writes to `friends/{friendUid}` entries for the two people involved. No rules file ships in this repo; see [ARCHITECTURE.md](ARCHITECTURE.md#friends) for the data model and rule details.

## Project structure

- `index.html` — main page structure and modal shell.
- `style.css` — application styling.
- `src/` — modular app code: entry point (`main.js`), timer engine, and `core/`, `ui/`, and `io/` modules.
- `timerWorker.js` — background timer worker used to keep elapsed work tracking accurate.
- `manifest.webmanifest`, `service-worker.js`, and `offline.html` — PWA metadata, cached app shell, and offline fallback.
- `icons/` — app logo and PNG install icons.
- `ding.mp3` and `ring.mp3` — sound effects used for milestone and reminder notifications.
