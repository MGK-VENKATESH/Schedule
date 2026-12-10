# Firebase + Google Calendar setup (exact steps)

Everything below is external configuration that only the project owner can do.
Until it is done the app runs in **local-only mode** and says so: the header chip
reads `Local only`, and the Google Calendar panel shows a non-blocking
"Not configured yet" state. Nothing breaks.

---

## A. Firebase — cloud sync

1. <https://console.firebase.google.com> → **Add project** (any name, Google
   Analytics optional).
2. **Build → Authentication → Get started → Sign-in method → Google → Enable.**
   * Set a support email, Save.
   * Under **Authorized domains** add every host you serve the app from
     (`localhost` is pre-authorised; add e.g. `your-name.github.io`).
3. **Build → Firestore Database → Create database.**
   * Production mode, choose the region closest to you.
4. **Project settings (gear) → General → Your apps → `</>` Web app.**
   Register the app; copy the `firebaseConfig` object into
   `js/storage-sync.js` (top of the file):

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

   > The `apiKey` is **not** a secret. It identifies the project and is public in
   > every Firebase web app. Access control is the Firestore rules — never the key.
5. **Firestore → Rules → paste `firestore.rules` → Publish** (or
   `firebase deploy --only firestore:rules`). The rules are:

   ```
   match /dashboards/{userId} {
     allow read, write: if request.auth != null && request.auth.uid == userId;
   }
   match /{document=**} { allow read, write: if false; }
   ```

   One document per user (`dashboards/{uid}`); a user can only reach their own
   document; everything else is denied. They are deliberately not loosened for
   the client — the client only ever touches that one path.
6. Reload the app, press **Sign in with Google**. The first sign-in uploads what
   is currently in the browser to that account's document (it is not a
   destructive migration: nothing local is deleted).

### What sync does

* Local write first (`localStorage`), Firestore ~0.7 s later.
* Offline writes are queued in `sched_pending_writes_v1` and flushed on
  reconnect, on the next write, or via the chip's **Retry**.
* Chip states: `Local only`, `Syncing…`, `Synced 14:32`, `Offline · 3 queued`,
  `Sync issue — retry`. Hover shows the last error / last success time.
* **Conflicts:** if the cloud document changed on another device *and* this
  device still has unsynced edits, the app shows a banner instead of applying
  one over the other: *use the cloud version* / *keep this device and upload* /
  *decide later*. Firestore cannot merge two offline divergent copies, so asking
  is the only honest behaviour.

---

## B. Google Calendar export (optional)

Uses the **same signed-in Google account**, Google Identity Services token flow.
**No client secret is ever used or stored in the page.**

1. <https://console.cloud.google.com> → select (or create) the project — reusing
   the Firebase project is fine.
2. **APIs & Services → Library → Google Calendar API → Enable.**
3. **APIs & Services → OAuth consent screen**
   * User type: **External**; fill app name, support email, developer email.
   * **Scopes → Add or remove scopes →**
     `https://www.googleapis.com/auth/calendar.events`
     (create/edit events only — this is the minimum scope that can write events).
   * **Test users → Add users →** your Google account (while the app is in
     Testing).
4. **APIs & Services → Credentials → Create credentials → OAuth client ID →
   Web application.**
   * **Authorized JavaScript origins:** `http://localhost:8000` (or whatever port
     you use) **and** your deployed origin, e.g. `https://your-name.github.io`.
     No redirect URI is needed (token flow, no server).
   * Copy the **Client ID** (ends with `.apps.googleusercontent.com`).
5. In the app: **Edit → Settings → Google Calendar → OAuth client ID** → paste →
   **Connect** → approve.
6. **Export today** / **Export 7 days**. Each event carries
   `extendedProperties.private.schedulerKey = "<date>#<task>"`, so repeat exports
   **skip** events that already exist instead of duplicating them.

### Failure behaviour (all non-destructive)

| Situation | What happens |
| --- | --- |
| Consent denied / popup closed | Message in Settings; nothing uploaded |
| Token expired (~1 h) | "Authorisation expired — press Connect again"; a partial export reports how many were added |
| 403 | "Google refused the request (missing calendar scope)" |
| 429 | "Google is rate-limiting requests" |
| Offline / API unreachable | Explicit message; **local data untouched** |
| Disconnect | Revokes this tab's token only; does not sign you out of Google |

Calendar sync is **never** claimed as active: the status line only says
"Authorised for this tab until …" after a real token, and export only happens
when you press a button.

---

## C. Hosting / install

* Serve over **https** (or `localhost`) so the service worker can register:
  `python3 -m http.server 8000` → <http://localhost:8000>.
* GitHub Pages works as-is (static files, no build).
* Install: Chrome/Edge address-bar install icon or **Settings → Account &
  devices → Install app**; iOS: *Share → Add to Home Screen*.
* Offline: the shell (HTML/CSS/JS/icons) is cached by `sw.js`. Firestore and
  Google requests are never cached, and authorised responses are skipped, so no
  private cloud data can land in the shared cache.

---

## D. Tests

```bash
npm install
npm test
```

`tests/run.js` loads the real `index.html` with jsdom (inlining the local
modules, since CI has no network) and covers: hostile input (task text, notes,
links, category labels, restored backups), dates/overnight/one-day scoping,
completion + neutral-category scoring, streak/archive preservation through
reset, search and status filters, undo, snapshots, backup/restore validation,
ICS build/parse, the offline write queue, sync-status wording, the conflict
banner, preferences/dashboard customisation, ICS and module/asset wiring.
