# SCHEDULER — setup notes

The app is a single static page plus a few small assets. Open `index.html` (or
serve the folder) and it runs immediately in **local-only mode**: everything is
saved in this browser's `localStorage`. Cloud sync an calendar export are
optional and stay off until you configure them.

| File | Purpose |
| --- | --- |
| `index.html` | markup + shell (loads the modules below in order) |
| `css/styles.css` | all styling |
| `js/storage-sync.js` | Firebase config/auth, Firestore sync, local persistence |
| `js/schedule-logic.js` | categories, day groups, schedule + one-day data, scores, streak rules |
| `js/rendering.js` | dashboard, week/calendar views, editor, settings, backup/restore, safe HTML |
| `js/features.js` | theming, search, undo, templates, notes/links/checklists, reminders, focus, goals, ICS, Google Calendar, conflicts |
| `js/effects.js` | decorative rain background (optional) |
| `js/main.js` | boot + tick (must load last) |
| `manifest.webmanifest`, `icon.svg`, `icon-maskable.svg` | installable PWA metadata |
| `sw.js` | offline shell cache (never caches cloud/API responses) |
| `firestore.rules` | Firestore security rules — deploy these |
| `tests/run.js` | jsdom test suite (`npm test`) |
| `docs/firebase-google-setup.md` | step-by-step cloud + calendar setup |

The modules are plain classic scripts that share one global scope, exactly like
the original single-file build, and `index.html` loads them in the order above.
That keeps the app deployable as static files (any host, no build step) while
separating rendering, schedule logic, storage/sync and styling.

## 1. Firebase (cloud sync) — required for cross-device sync

Full step-by-step version with the OAuth screen settings:
[`docs/firebase-google-setup.md`](docs/firebase-google-setup.md).

1. Create a project at <https://console.firebase.google.com>.
2. **Authentication → Sign-in method → Google → Enable.** Add your hosting
   domain under *Authorized domains*.
3. **Firestore Database → Create database** (production mode, pick a region).
4. **Project settings → General → Your apps → Web app** and copy the config into
   `firebaseConfig` near the top of the script in `index.html`:

   ```js
   const firebaseConfig = {
     apiKey: "…",
     authDomain: "….firebaseapp.com",
     projectId: "…",
     storageBucket: "….appspot.com",
     messagingSenderId: "…",
     appId: "…"
   };
   ```

   The API key is **not** a secret — it identifies the project. Access control
   is done entirely by the Firestore rules below.
5. **Deploy the rules** from this repo:

   ```bash
   firebase deploy --only firestore:rules     # uses firestore.rules
   ```

   or paste `firestore.rules` into *Firestore Database → Rules → Publish*.

### What the rules do

```
match /dashboards/{userId} {
  allow read, write: if request.auth != null && request.auth.uid == userId;
}
match /{document=**} { allow read, write: if false; }
```

* One document per user: `dashboards/{uid}`.
* A signed-in user can only read/write **their own** document — `request.auth.uid`
  must equal the document id.
* Everything else is denied by default.
* The rules are intentionally **never weakened** for the client: the app only
  ever touches its own document, so nothing needs a broader rule.

### Sync behaviour

* Local writes always happen first; Firestore is updated afterwards (~0.7 s
  debounce, and immediately on explicit actions such as Save/Restore/Reset).
* Writes made while offline (or before signing in) are **queued in
  `localStorage`** (`sched_pending_writes_v1`) and flushed when the connection
  returns, on the next successful write, or when you press **Retry**.
* The sync chip in the header shows the state: `Local only`, `Syncing…`,
  `Synced 14:32`, `Offline · 3 queued`, or `Sync issue — retry`. Click it to
  retry; hover for the last error and last successful sync time.
* **Multi-device conflicts:** if another device changed the document *and* this
  device still has queued edits, the app does **not** apply the cloud copy.
  A banner asks you to choose: use the cloud version, or keep this device's
  version and upload it. Nothing is overwritten without your choice.
  (Firestore cannot merge field-level edits made offline on two devices; this
  prompt is the honest behaviour.)

## 2. Google Calendar export (optional)

Export uses the **same Google account you signed in with**, via Google Identity
Services' browser token flow. No client secret is used or stored in the page.

1. <https://console.cloud.google.com> → create/select a project (it can be the
   same project as Firebase).
2. **APIs & Services → Library → Google Calendar API → Enable.**
3. **APIs & Services → OAuth consent screen**: External, add your account as a
   test user, and add the scope
   `https://www.googleapis.com/auth/calendar.events`.
   That is the only scope the app requests (create/edit events on the user's
   calendars — no reading of unrelated data, no Gmail, no Drive).
4. **APIs & Services → Credentials → Create credentials → OAuth client ID →
   Web application.** Add your site's origin to *Authorized JavaScript origins*
   (e.g. `http://localhost:8000` and your deployed origin). Copy the **client
   ID** (it ends with `.apps.googleusercontent.com`).
5. In the app: **Edit → Settings → Google Calendar → OAuth client ID**, paste the
   ID, then press **Connect**. Approve the consent screen.
6. Press **Export today** or **Export 7 days**. Each event carries a
   `schedulerKey` extended property, so repeat exports **skip events that are
   already there** instead of duplicating them.

Behaviour when things go wrong:

* Authorisation denied or dismissed → a message in Settings, nothing uploaded.
* Token expired (about 1 hour) → press **Connect** again; a partial export tells
  you how many events were added before it stopped.
* API errors (403/429/network) → an explicit message; **no local data changes**.
* **Disconnect** revokes this tab's token only. It does not sign you out of
  Google or affect other devices — that is done in your Google Account.

Nothing is ever exported automatically. Calendar sync is never claimed as active
until you have authorised it and pressed an export button.

## 3. Install as an app (PWA)

Serve over **https** (or `localhost`) — service workers require it.

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

In Chrome/Edge use the install icon in the address bar (or the app's
**Settings → Account & devices → Install app**); on iOS use *Share → Add to Home
Screen*. The shell is cached so the schedule, editing, completion, notes and
focus timer all work offline. Cloud data is never written into the shared cache.

## 4. Everyday behaviour worth knowing

* **Reschedule** (the button on every task that is not done) opens a picker with
  a **new date, start and end time**. Only future moments are accepted: the date
  must be today or later, and a start time that has already passed today is
  rejected with an explanation. `Today` / `Tomorrow` / `In a week` fill the
  fields, and any other day can be typed in.
  * A **one-day task is moved**; a **recurring task is copied**, so the missed
    day keeps its record (the completion rules are unchanged).
  * The new card shows **“Rescheduled from <date, time> to <date, time>”**, and
    the task **always counts in that day's streak/heatmap maths** — even when its
    category is normally excluded.
  * Reschedule is undoable from the toolbar's Undo button.
* **Home cards** can be chosen in two places:
  * **Settings → Home cards** — every row has a **Shown / Hidden dropdown**, not a
    blind toggle. Picking a value saves immediately and the row answers
    **“✓ Hidden — saved”** (or *“✓ Shown — saved”*) next to it, plus a toast, so
    it is always clear the change was applied. The panel is not rebuilt, so your
    place and focus stay where they are.
  * **Insights → ⚙ Customise cards** — a **checkbox list** of every hideable card
    with a live “*n* of *m* cards will be shown” count, **Select all / Clear all**,
    and an explicit **Apply selection** button. This is how you keep, say, only
    *Completion* and *Planned vs completed time* without the rest.
  * After applying, a **“✓ Card selection applied — n of m cards shown”** strip
    stays under the Insights heading for a minute (with a *Change* button), so the
    confirmation is visible on the page itself and not only in a toast.
  * Hiding a card never deletes data. The streak heatmap is core and always stays.
    The choice is saved locally **and uploaded to the account** (`prefs`), so
    signing in on another device restores the same layout instead of the defaults.
* **Updates are never masked by the cache.** The stylesheet and module tags carry
  a version query (`?v=r10`), and the service worker is **network-first for its
  own CSS/JS** (cache only as an offline fallback), so a new deploy shows up on the
  next load. If you use the installed app, a toast offers **Reload** when a new
  version is ready.

## 5. Tests

The repository ships a jsdom test suite:

```bash
npm install            # jsdom is the only dev dependency
npm test
```

It covers date changes, overnight blocks, one-day tasks, completion states,
search/filter, undo, backup/restore validation, hostile input (XSS/`javascript:`
links), the offline queue and cloud conflict handling.

## 6. Data safety

* Existing `localStorage` keys and formats are unchanged; all new features use
  new keys (`sched_prefs_v1`, `sched_templates_v1`, `sched_reminders_v1`,
  `sched_skipped_v1`, `sched_check_states_v1`, `sched_snapshots_v1`,
  `sched_sync_meta_v1`, `sched_pending_writes_v1`).
* Loading never migrates or rewrites stored data; unknown/extra fields are
  ignored, missing ones fall back to defaults.
* Snapshots are taken automatically **before** reset, restore and template
  application (up to 3, in `sched_snapshots_v1`) and can be restored from
  Settings → Snapshots.
* Export is read-only. Only a confirmed **Restore** or **Reset** ever replaces
  data. Reset still keeps the streak and the streak/heatmap map.
