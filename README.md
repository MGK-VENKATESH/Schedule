# SCHEDULER — setup notes

[Read the r49 release guide](RELEASES.md) for the planner, study tools, calendar import limits and browser tests.

The app is a single static page plus a few small assets. Open `index.html` (or
serve the folder) and it runs immediately in **local-only mode**: everything is
saved in this browser's `localStorage`. Cloud sync and calendar export are
optional and stay off until you configure them.

| File | Purpose |
| --- | --- |
| `index.html` | markup + shell (loads the modules below in order) |
| `css/styles.css` | the shipped look (the "Legacy" appearance preset) |
| `css/themes.css` | the themed surface layer — `--app-*` variables, active only under `body[data-appearance="themed"]` |
| `css/textures.css` | 24 CSS/SVG textures, each emitted for the page, cards, widgets and navigation |
| `css/appearance-studio.css` | the Appearance Studio dialog |
| `css/workspace.css` | the dashboard grid, the navigation rail and the command palette |
| `js/appearance.js` | themes, textures, typography, card presets, the studio, and appearance import/export |
| `js/workspace.js` | dashboard layouts, widgets, the navigation rail and the command palette |
| `js/scheduling.js` | moving tasks (this/future/all), subtasks, dependencies, milestones |
| `js/productivity.js` | the habit tracker page and the focus modes |
| `js/reports.js` | the analytics page, the daily journal and CSV/print reports |
| `js/integrations.js` | the Google Calendar merge engine and PWA entry points |
| `js/ambience.js` | the 18 background effects, animation presets and celebrations |
| `js/storage-sync.js` | Firebase config/auth, Firestore sync, local persistence |
| `js/schedule-logic.js` | categories, day groups, schedule + one-day data, scores, streak rules |
| `js/rendering.js` | dashboard, week/calendar views, editor, settings, backup/restore, safe HTML |
| `js/features.js` | accent colour, search, undo, templates, notes/links/checklists, reminders, focus, goals, ICS, Google Calendar, conflicts |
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
  `Synced 14:32`, `Offline · 3 queued`, or `Sync issue — retry` /
  `Sync issue — 2 unsent`. Click it to retry; hover for the last error and last
  successful sync time. `Syncing…` is only shown while a write is actually on
  its way — a queue that nothing is sending says so instead of blinking forever.
* **A brand-new account starts empty.** The dashboard's built-in sample plan
  (SSC CGL, job hunting, loopholes…) is one person's real schedule, so it is
  never written into a new account. A new account's first document contains
  **one GENERAL category, the day groups, and no tasks** — press **＋ Add** to
  build your own. (The sample still shows in signed-out local-only mode; it is
  never uploaded.) The same account re-publishing its own missing cloud copy
  keeps its data instead of being blanked.
  * **Settings → Account & devices → Start this account from scratch** deletes
    that account's cloud copy *and* the local one, keeps one restorable device
    backup, and reloads into that same empty dashboard — the way to clear a copy
    that an older build may have uploaded for you.
* **History is thinned, never lost.** After **3 years** (configurable: 6 months
  / 1 year / 3 years / Everything; the switch turns it off entirely) a day stops
  keeping its per-task ticks — but its **score is frozen first** into the daily
  archive, so the **heatmap, the current streak, the records and the goals are
  unchanged**. The ticks themselves are packed into a compact string, so an old
  day still shows *which* tasks were done, read-only, under a strip that says
  *“Historical day · 17 of 20 completed · task detail was thinned”*. Nothing
  inside the window, and nothing from today, is ever touched; a checkpoint is
  saved before every thinning run, and a second run is a no-op.
  * **Settings → Storage & history** shows the size of this account's cloud copy
    against the 1 MB document limit, with the window and a *Thin history now*
    button. At 80 % the bar turns amber; past 950 KB the app **holds** the write
    (queued, never dropped) and says *“History full — thin it”* instead of
    letting Firestore reject the document.
* **Several Google accounts on one browser are kept apart.** The local copy
  belongs to exactly one account (`sched_local_owner_v1`). When a *different*
  account signs in, the previous copy is taken out of the shared local storage
  (after being saved as a device backup), the page reloads, and the new account
  starts from **its own** cloud document — or from empty if it has none. A
  second account never sees or uploads the first account's schedule.
  * An account with **no cloud document** never inherits local data silently:
    if the local copy has no known owner, the app asks *“Import this device's
    schedule?”* with **Import into this account** / **Start fresh**; a fresh
    device goes straight to the empty dashboard.
  * The device backup is listed in **Settings → Account & devices → Restore**,
    so a copy is never simply thrown away.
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

* **Three home-page actions, side by side.** **＋ Add**, **✎ Edit** and
  **⚙ Settings** sit next to the clock as icons; hovering (or focusing with the
  keyboard) expands the icon into **icon + word**. On touch screens the words
  are always visible, and each button keeps an `aria-label`, so an icon is never
  a guess. **Sign out** is the fourth button of the same family: an icon that
  grows into “Sign out” on hover, shown only while you are signed in — and it
  **asks before signing out**, the same confirmation the Settings button uses.
* **The top bar never jumps.** The category legend is a row of **coloured dots
  only** — the long names (*Break, Coding, College, Learning Sessions, Skills
  Improvement …*) used to fill the bar, so a growing hover label wrapped the row
  and made it flicker. Each dot keeps its name as a **tooltip** and as an
  accessible label. The bar is also now a **single non-wrapping line**; on a
  narrow window (and on phones, where words are always visible) the labels do not
  grow at all, so hovering can never reflow the header.
  * **＋** opens **Add a task**: pick *one-day* (with a date) or *repeating*
    (with a day group), then name, start, end and category — plus the same
    optional detail fields the editor's task form has: **Notes**, **Links &
    resources** (`label | https://…`, one per line) and a **Checklist** (one
    item per line). They are validated by the same parser as the editor, so
    only `http://`/`https://` links survive (the toast says how many were
    dropped) and a `javascript:` line can never become a link. It validates the
    times, writes through the same stores the editor uses, jumps to the date
    where the task now lives, and is undoable — no need to open the editor.
    An **end time earlier than the start** means the task runs **past
    midnight** (23:30 → 00:30 ends the next morning): the dialog says so while
    you type (“*Overnight task — it ends at 12:30 AM the next day (Sat 12 Dec)*”),
    the card carries the **+1 day** badge, and the hours are counted normally.
    Only a zero-length span (start = end) is refused.
  * **✎** opens the editor on **Tasks**, and the tabs read **Tasks →
    Categories → Groups → Settings**.
  * **⚙** goes straight to the editor's **Settings** tab.
* **Only meaningful row actions are shown.** A task whose category does **not**
  count for the streak/heatmap (breaks, lunch, sleep …) gets no **Pin** and no
  **Reschedule** button — those actions are noise on a neutral block. A task
  that is already **completed** loses the Pin action too. A **missed** task
  (its slot has passed and it is not ticked, including while the grace window
  is open) also loses **Pin** and keeps only **Reschedule** — once it is
  rescheduled the new card is in the future again and Pin comes back. A task
  pinned *before* it was completed or missed keeps its **Pinned** button, so a
  pin can always be removed. The pin store itself is unchanged.
* **Reschedule** (the button on every counted task that is not done) opens a picker with
  a **new date, start and end time**. Only future moments are accepted: the date
  must be today or later, and a start time that has already passed today is
  rejected with an explanation. `Today` / `Tomorrow` / `In a week` fill the
  fields, and any other day can be typed in.
  * A **one-day task is moved**; a **recurring task is copied**, so the missed
    day keeps its record (the completion rules are unchanged).
  * The new card shows **“Rescheduled from <date, time> to <date, time>”**, and
    the task **always counts in that day's streak/heatmap maths** — even when its
    category is normally excluded.
  * **One reschedule per task.** Once a copy exists the source card stops
    offering **Reschedule** (the copy itself never offers it either), so a task
    cannot be duplicated by pressing the button twice. **Delete that copy** and
    the button comes back on the original by itself — nothing to clean up. The
    copy remembers where it came from inside its existing `moved` object (two
    additive fields, `fromId` and `fromKey`); older rescheduled tasks without
    them keep working exactly as before.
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
  a version query (`?v=r19`), and the service worker is **network-first for its
  own CSS/JS** (cache only as an offline fallback), so a new deploy shows up on the
  next load. If you use the installed app, a toast offers **Reload** when a new
  version is ready.

* **Undo lasts fifteen seconds.** The toolbar's **Undo** button switches
  **itself off after 15 s** — no reload, no other action. The entry is dropped
  on a timer and again whenever the toolbar is painted, so a stale undo can
  never fire.
* **Search all tasks.** Two or more characters turn the search box into a
  global search: results come from **every repeating block in every day group**
  and **every one-day task on every date**, grouped as *Matches in repeating
  tasks* (with the group, its time and “Repeats Mon, Wed”) and *Matches in
  one-day tasks* (newest date first, with the date). Titles, descriptions,
  notes, link labels and checklist text all match. Clicking a one-day result
  jumps to that date; clicking a repeating one jumps to its next occurrence.
  The category filter narrows results too (the status chips stay a day-view
  filter), results are capped at 60, the count is announced to screen readers,
  and clearing the box restores the normal day view.
* **Pin tasks.** Every counted row has a **Pin** button (also on past days). Pinned
  tasks float to the top of their day in time order, get a badge, and stay
  pinned when you reorder blocks in the editor — pins are keyed by a stable,
  additive task id, never by position. Unpinning (or Undo) puts the task back
  in time order. Pins sync with your account.
* **Deep work.** Focus sessions are logged when they end (Finish, Exit, a new
  session starting, or midnight) with the **active time only** — paused minutes
  are excluded and anything under 60 seconds is discarded. The Insights card
  **Deep work** shows this week's focus hours, the session count and the change
  against last week, with a **History** button listing the last 10 sessions
  (✓ done / ✗ stopped). The log is trimmed to the 200 newest sessions.
* **Streak records.** The home page shows the **current** streak only; the best
  streak lives in **Records** (next to the streak), which opens the best streak,
  the days on record, the **breaks**
  (a day that ended a streak) and the **recoveries** (getting back to that
  length), newest first. History is backfilled once from the days already in
  the heatmap range and is then updated incrementally — never recomputed
  backwards. A new best is announced with a toast.
* **Week comparison + category balance.** Weekly/monthly Insights start with a
  comparison strip (“↑ 18% vs last week · 34/41 vs 29/40 tasks”, or “vs
  yesterday” in daily mode) and the **Category balance** card draws an inline
  SVG radar of completed minutes per category, with the previous period as a
  faint ghost outline and a screen-reader list of “category: 2h 30m (35% of
  total)”. Nothing is loaded from a chart library.
* **Streak freeze (one grace day per month).** When today or yesterday missed
  the 80% mark, a banner offers **Use freeze** (dismissable, and it can be
  spent automatically at midnight via Settings → *Streak freeze*). A frozen day
  counts toward the streak and gets a frost ring on the heatmap, but **its own
  score, colour and ticks are never rewritten** — the freeze is an overlay.
  The records dialog shows “Freezes used this month: 0/1”, and using one is
  undoable.

* **Round 20 — the small print is now honest.**
  * **Ticks follow their task.** Completion, late marks, reminders, checklist
    ticks and skip marks are stored by a recurring task's *position* inside its
    day group, so inserting, deleting or re-sorting a task in the editor used to
    leave a tick on whoever now sat in that slot. Saving the editor (and undoing
    it) now rewrites those keys through each task's stable `id`: a tick moves
    with its task, and a deleted task takes its own state with it. The stored
    shapes are unchanged — nothing is re-keyed by id on disk.
  * **A rescheduled copy keeps its whole history** across a reload: `moved`
    keeps `fromId`/`fromKey` through `normalizeDayTasks`, and **undo** restores
    the day groups along with the schedule.
  * **A scope switch keeps the details.** Turning a one-day task into a
    repeating one (or back) no longer drops its notes, links, checklist or pin.
  * **Times are validated, not assumed.** The editor refuses a start/end that
    is not a real `HH:MM` (and an empty task name) with a toast, and a block
    whose times were cleared elsewhere renders `--:--` instead of
    `12:undefined AM`. The duration badge, the NOW bar and the calendar export
    treat a missing end as “one hour later”, so no `NaN` can reach an `.ics`
    file.
  * **No new tasks in the past.** Quick add and the editor refuse a one-day
    task dated before today, because such a task can never be ticked and would
    rewrite a day whose score is already recorded.
  * **Reset leaves no per-task detail** — late marks, checklist ticks,
    reminders and skip marks are cleared with the tasks they belong to — and
    **orphaned state is pruned**: pins, reminders, skips and ticks whose task no
    longer exists are dropped at startup and after every editor save.
  * **A full device says so.** Every `localStorage` write goes through one
    helper: a `QuotaExceededError` now raises a single toast (export a backup,
    clear old snapshots) instead of being swallowed while the UI said “saved”;
    the core saves retry once after dropping the snapshots.
  * **Checklist ticks sync.** `sched_check_states_v1` → `checkStates` is an
    additive cloud field, so a second device shows the ticks as well as the text.
  * **Focus keeps its day.** Finishing a focus session ticks the date the
    session started on, never the date that happens to be on screen, and the
    session timer counts real moments (an overnight block keeps running after
    midnight).
  * **Smaller truths:** a day-group tab always opens today or the next
    occurrence instead of a past day; the week card says “+N more” instead of
    silently hiding rows; the calendar shows three bands (strong / middling /
    thin) instead of collapsing everything under 80% into one; the decorative
    rain stops for *Preferences → Animations = reduced/off*, for
    `prefers-reduced-motion`, and while the tab is hidden; every category
    colour is validated before it reaches a `style` attribute; the Google avatar
    URL is escaped, and a failed sign-in prints plain text (no `innerHTML`, no
    blocking `alert()`).

* **On a phone the dialogs are real phone dialogs.** The day page already
  reflowed for a small screen, but the editor, **Add a task** and Settings opened
  as a desktop sheet: 24px gutters, two 13px time fields side by side, and
  controls small enough that Android Chrome (and iOS Safari) **zoom the page** as
  soon as a field takes focus — which is why the only way to edit a task was to
  pinch-zoom. At 640px and below the panel is now a **full-height sheet** with
  `100dvh` (and a `100vh` fallback), every input, select and textarea is **16px**
  (the threshold browsers zoom at), fields are **one per row**, the editor's four
  tabs scroll sideways instead of stacking, settings rows read label-over-control,
  and buttons are finger-sized (44–46px). The page also declares
  `viewport-fit=cover` for notches and `interactive-widget=resizes-content` so the
  keyboard shrinks the page instead of covering the field being typed in. Above
  640px, and on any device with a mouse, nothing changed.

* **No glass on a phone.** The cards are glass — a translucent background plus a
  `backdrop-filter` blur of whatever is behind them. On Android Chrome each
  scrolled card keeps its own blurred backdrop texture, and with the animated
  rain canvas behind them plus `background-attachment: fixed` on the page, that
  texture goes **stale**: rows below the fold painted their text at a fraction of
  its opacity until you scrolled back up. On a touch screen (≤640px, or any
  coarse pointer) the cards are now **solid** — same palette, no per-frame blur,
  no ghosting — each status keeps its colour (`tracked-open/done/missed`), panels
  are opaque enough to stay legible without the blur, the page background scrolls
  with the document, and a tapped card no longer keeps its hover shift.
  * **One card colour, whatever the status.** The status tints only ever read as
    a whisper of colour *through the blur*; without it, a missed task became a red
    card. On a phone every row now uses the same navy as the desktop glass, and
    the coloured left bar, the check ring and the badges mark open / done /
    missed — the original look.
  * **No animated rain on a phone.** It is a fixed, full-screen canvas repainted
    ~25 times a second, and mobile Chrome re-sizes it every time the URL bar
    slides in or out (which resets the canvas and forces a full repaint). That is
    what left rows below the fold unpainted or ghosted while scrolling *down*.
    The static gradient layers stay, so the page keeps its glow; a tablet with a
    coarse pointer keeps the effect at half density and a third of the frames.
    Desktop is untouched.

* **A dialog that is not open cannot haunt the page.** The editor sheet used to
  stay in the DOM at `display:flex`, hidden only by `translateY(100%)`. On a
  phone that off-screen sheet could be **painted over the list** — a “popup” that
  was never opened — and it stayed in the compositor's layer list. A dialog now
  has `visibility: hidden` unless it is open (with a 0.4 s delay so the slide-out
  still animates). And if one is ever left half-open — the tab was killed, the
  phone suspended the page mid-animation, a section threw — **`healDialogState()`**
  closes it at boot and whenever the page becomes visible again.
  * Closing is never a trap: if `confirm()` is suppressed (or `editorDirty()`
    throws), the sheet closes; the page gets its scrolling back immediately
    instead of after the animation; and an editor whose sections cannot render
    closes itself with a message rather than leaving an empty sheet.
  * The **text-size** preference can no longer shrink the layout on a phone:
    `zoom` scales a box but not its auto margins, so “Smaller (90%)” left the
    whole app as a narrow column pinned to the left of the screen. On a phone the
    preference only ever enlarges the layout; “Smaller” is served by the compact
    density.

* **A blank sheet can no longer open at all.** `openModal()` refuses to open a
  dialog whose body is empty (a failed render or an empty category used to leave
  a blank panel covering the list with only a close button), and a category page
  always has a title.
* **The dashboard fits whatever width the phone reports.** The action row was
  `flex-wrap:nowrap` at every width, so once ADD / EDIT / SETTINGS / SIGN OUT no
  longer fitted, the *document* became wider than the screen — and Chrome then
  lets a phone pinch out and pan sideways, leaving half a dashboard on the left
  and empty space on the right (a state that survived closing a dialog). The
  action row now wraps, the account chips truncate, the date picker is capped at
  44vw, long task text wraps, and `html,body` can never exceed the screen width.
  The search box and the date picker are 16px, so Chrome does not zoom the page
  when one takes focus.
* **“Fit to screen” (Settings).** One button for the case where the page has
  ended up wider, narrower or more zoomed than the screen: it re-applies the
  viewport, clears any zoom or fixed width on the column, returns the horizontal
  scroll to 0 and confirms with a toast. The automatic repairs (below) run on
  their own, but this is the control to reach for when a phone still looks wrong.
* **A zoomed-out page snaps back.** If the visual viewport is ever left at a
  scale below 1, `resetPageZoomIfOut()` briefly re-clamps the viewport and then
  restores it — at boot, on resize, on `visualViewport` changes, on returning to
  the tab, on rotation and when a sheet closes. Zooming **in** is never touched
  and pinch-zoom is never disabled.
* **The phone treatment starts where the phone is.** The breakpoint was 640px;
  the reported phone is **666px** wide (1080 device px at a 1.62 pixel ratio —
  Android's smaller display size), so *none* of the phone rules ever matched on
  it: it kept the blurred glass (the ghosting), the desktop bottom-sheet with its
  empty look, and 12–13px fields that make Chrome zoom the page when one takes
  focus. The phone rules, the rain switch and the text-size gate are now keyed to
  **700px or a coarse pointer**.
* **A touch screen always gets a full-width column.** If a phone ever renders the
  app as a narrow column on the left — the symptom that was reported — a guard in
  `init()` clears the `zoom`, `transform` and any fixed width on the column. It
  only runs on coarse-pointer devices, and only when the column is under 72% of
  the viewport, so a narrow desktop window is never touched.
* **Device report.** Settings → **Device report** prints what the browser
  actually reports — viewport and screen size, pixel ratio, visual-viewport zoom
  scale, whether the phone breakpoint matches, the width of the app column and
  any `zoom` on it, whether a dialog is open, whether the rain is running, and the
  appearance preferences. It is read-only and stays on the device; it exists so a
  display problem on one phone can be read out instead of guessed at.

### Round 30 — the audit fixes

* **Reminders actually reach the phone.** Chrome for Android has no working
  `new Notification()` constructor; `checkReminders()` now raises the
  notification through `ServiceWorkerRegistration.showNotification()`, with the
  window constructor only as a desktop fallback, and `sw.js` has a
  `notificationclick` handler that focuses the open app (or opens it).
* **The dashboard paints before the cloud layer.** The three blocking,
  non-deferred Firebase `<script>` tags in `<head>` are gone. `init()` runs
  synchronously as before, and `loadFirebaseSDK()` fetches the SDK afterwards
  (12 s deadline); a slow or blocked gstatic no longer holds the first paint, and
  the app simply stays local-only if the SDK never arrives.
* **The dialog is a dialog.** `role="dialog"`, `aria-modal`,
  `aria-labelledby="modal-title"`, an accessible name on ✕, focus moved into the
  sheet when it opens, **Escape** to close, **Tab** trapped inside, and focus
  returned to whatever opened it. The scroll lock is applied only once `.open`
  exists, so a throttled frame can no longer leave the page locked behind an
  invisible sheet.
* **No rebuild when nothing changed.** `setHTML()` compares the markup before
  assigning it, so the 30 s refresh no longer recreates every row (that rewrite
  was dropping focus and forcing a full relayout mid-scroll); the refresh also
  does nothing at all while the tab is hidden.
* **Freeing storage says so.** `lsSetWithRetry()` now tells you when it clears
  old snapshots and the reminder log to make room for a save.
* **Firestore rules validate the document,** not just the path: a field
  whitelist (validated as a diff, so legacy fields survive) and a 900 KB cap.
* **One build number.** `sw.js` owns `BUILD`; the cache name and its own shell
  URLs are derived from it, and `npm run build:bump` rewrites the page's `?v=`
  strings in the same command.
* **Worker robustness.** Network-first requests now have a deadline before the
  cache is used, the precache adds files one at a time and says which one failed,
  the page is fetched with `cache:'reload'` so a deploy is never masked, and
  `offline.html` is the last resort.
* **`color-scheme: dark`** on the page and the stylesheet, so native scrollbars,
  pickers and autofill match the dark UI.
* **CSS ownership.** Two fully-overridden duplicate blocks are gone and a test
  ratchets the number of duplicate top-level selectors so the file cannot keep
  growing by append.

## 5. Dashboard, widgets and the command palette (Milestone 2)

**Balanced is the default and it changes nothing.** The eight layouts are
arrangements of regions the app already renders — no widget has its own copy of
any data.

* **Eight layouts** — Balanced, Focus, Compact, Analytics first, Study, Planner,
  Minimal and Custom. Choosing one creates a CSS grid (`#ws-board`) and moves the
  real regions into it; choosing Balanced removes the wrapper, restores the
  original order and strips the inline styles, so you are back to the shipped
  page exactly.
* **Sixteen widgets** — summary cards, today's schedule, streak & heatmap, tips
  and notes, the insights panel, search & filters, the date navigator, and each
  of the nine insight cards. Reorder with drag or with ↑ ↓ (keyboard), set a
  1–4 column span with − +, and hide any of them without deleting anything —
  a hidden widget appears in an *Hidden — add one back* bar, so adding it back
  is one click rather than a search through the list.
  Hiding an insight card goes through the **existing** `prefs.hiddenCards`
  system, so there is one list, not two.
* **A phone always stacks.** The grid collapses to one column and every span is
  ignored below 700 px or on a coarse pointer — in CSS, so the layout cannot
  disagree with the device.
* **The sidebar** is a navigation rail built from destinations that already
  exist (dashboard, week, calendar, search, quick add, focus, records,
  statistics, appearance, settings, fit to screen). Off by default; can be
  icon-only, docked top/bottom/left/right, reordered and pinned. A docked rail
  insets the page instead of covering it, and becomes a static strip on a phone.
* **Ctrl/⌘+K command palette** — fuzzy search over 21 real commands with their
  group, arrow keys and Enter. Destructive commands (reset, sign out) never run
  on the first Enter: the row is replaced by an explicit "Yes — …" and the
  consequence is spelled out above it.

All of it is stored in `prefs.workspace`, normalised on load: an unknown layout
falls back to Balanced, unknown widget ids are dropped, a partial order is
completed, and spans are clamped. Changing any of it touches no schedule data —
the test suite compares the stored schedule before and after a layout switch.

## 6. Background effects and animation (Milestone 1b)

**Eighteen effects** on one canvas: Digital rain, Snow, Fireflies, Aurora,
Starfield, Bubbles, Embers, Petals, Dust, Comets, Falling glyphs, Waves, Mesh,
Lightning, Confetti drift, Bokeh, Glyph fade and None. Speed, density, opacity,
colour and a 30/60 fps cap are all adjustable, and the choice lives in the
Effects tab of the Appearance Studio.

It is decoration, so it obeys the same rules the old rain did: it pauses in a
background tab, does not run under `prefers-reduced-motion` or while Animations
is Off. Round 42 removed the old phone exclusion — an effect you chose and were
told had been applied has to run on the device in your hand, and 30 fps plus the
part cap keep it cheap. Switching an effect off cancels the animation frame,
removes the resize listener and takes the canvas out of the DOM; the legacy rain
canvas is switched off while another effect runs, so two canvases never paint at
once.

**Animation presets** (Off / Subtle / Balanced / Dynamic / Custom) set the
app-wide timing variables the theme layer reads, so the whole interface slows
down or stops from one attribute instead of dozens of rules. A preset is also a
bundle: Off switches every element animation off and zeroes the durations,
Subtle/Balanced/Dynamic switch all four on at 160/220/340 ms, and moving a single
element switch by hand is exactly what the Custom preset means.

**Celebrations** are a short confetti burst when *you* complete a task. They are
opt-in, removed entirely under reduced motion, and never fire for data arriving
from an import, a restore or cloud sync — those write the completion store
directly, and the burst is only reachable from the completion action itself.

## 7. Habits and focus modes (Milestone 3)


**Habit Tracker** — its own page (**Habits** in the top bar, Settings → General →
Habit tracker, the nav rail, or the command palette), its own store
(`sched_habits_v1`, synced as the `habits` field)
and its own streak. A habit has days of the week, an icon and a per-day target,
plus a seven-day strip and a today button. A habit is *not* a task: it has no
time slot and never counts toward the task streak, so nothing is counted twice.

**Focus modes** extend the focus session the app already had — same overlay, same
`focusLog`, same timestamp maths:

| Mode | Work | Break | Long break |
| --- | --- | --- | --- |
| Pomodoro | 25 | 5 | 15 |
| Extended focus | 50 | 10 | 25 |
| Deep work | 90 | 20 | 30 |
| Sprint | 15 | 3 | 10 |
| Classic 25/5 | 25 | 5 | 20 |
| Stopwatch | counts up | — | — |
| Custom | your own | your own | your own |

The work/break cycle is derived from wall-clock timestamps, so a suspended or
throttled tab cannot drift; paused time is excluded. Distractions are logged with
one tap (timestamp and phase) and stay in that session. Eight procedural
ambiences (rain, brown noise, ocean, wind, fireplace, stream, chimes, low drone)
are generated with WebAudio — no files, no network — and are off until you choose
one; a browser without audio support simply stays silent.

## 8. Analytics, journal and reports (Milestone 4)

**Analytics** (Settings → Analytics, the nav rail, or the palette) is a page over
the same stores the dashboard reads — the completion map, the schedule and the
focus log. Six headline metrics (completion, planned hours, completed hours,
focus, active days, streak), a completion-over-time chart, planned hours by
category, habit adherence and deep work, with a range filter (7/30/90 days or
everything) and a category filter. Nothing is estimated: every figure is summed
from real blocks and real ticks, and the test suite recomputes one of them
independently to prove it.

**Daily Journal** — one entry per date with mood (1–5), energy (1–5) and free
text. It saves itself (600 ms after you stop typing, plus a Save now button),
keeps recent entries one tap away, stores nothing but text, and renders through
`textContent`-equivalent escaping, so an entry containing markup is shown as the
text it is. Stored in `sched_journal_v1`, synced as the `journal` field.

**Reports** — eight report types (daily plan, weekly and monthly review, category
breakdown, deep work log, habit report, journal extract, full summary), each
built from real data and printable. The PDF is produced by the browser's own
print pipeline from a print stylesheet that hides the app: the app ships no PDF
library and needs no build step, and the dialog says so. **CSV** exports exist for
tasks, analytics, the journal and habits. Every CSV cell that begins with
`=`, `+`, `-`, `@`, a tab or a carriage return is prefixed with an apostrophe and
quoted, so a task named `=HYPERLINK(...)` can never execute in a spreadsheet.

## 9. Appearance Studio (Milestone 1)




The whole appearance layer is **off until you choose a preset**. The shipped look
is kept as the "Legacy" preset, and it is applied by *not* setting
`data-appearance` on `<body>` — so an existing install, and every screenshot of
it, is byte-for-byte unchanged until someone visits the studio.

**Where it lives**

| File | What it holds |
| --- | --- |
| `css/themes.css` | every `--app-*` custom property and the mapping from those variables to real surfaces (header, cards, dialogs, toasts, buttons, tabs, dashboard and editor rows). Every override is scoped to `body[data-appearance="themed"]`. |
| `css/textures.css` | 24 CSS/SVG textures, each emitted for the page, the cards, the dashboard widgets and the navigation. No image files, no network. |
| `css/appearance-studio.css` | the studio dialog only, scoped to `.ap-*` so the studio keeps its own colours while you preview a theme. |
| `js/appearance.js` | presets, validation, persistence, application, the studio UI, and import/export. One writer of `--app-*` values (`applyAppearance()`), called from `applyPrefs()` so a theme change and a text-size change cannot disagree. |

**What you can change**

* **28 presets** — Midnight Aurora, Obsidian Pro, Ocean Depth, Forest Zen, Solar
  Light, Sakura, Cyber Neon, Nordic Minimal, Sunset Glow, Royal Violet, Coffee &
  Paper, Terminal Matrix, Arctic Ice, Lavender Mist, Desert Sand, Rose Gold,
  Cherry Blossom, Deep Space, Retro Synthwave, Vintage Newspaper, Pastel Rainbow,
  Monochrome Ink, Emerald Luxury, Arctic Night, Autumn Leaves, Golden Hour,
  Material You and System Adaptive — plus the Legacy look the app shipped with.
  Favourites (★), most-recent list, search and light/dark filters are all on the
  themes tab, and each card shows a real miniature of the palette.
* **Free / light / dark / system / scheduled** — "system" follows
  `prefers-color-scheme`; "scheduled" swaps to the preset's light palette at a
  time you pick (default 07:00 → 19:00) and is re-checked every minute, so the
  app can change with the light without a reload.
* **Custom themes** — every colour role has a colour picker *and* a HEX field.
  A live WCAG contrast ratio is shown against the page background, saving is
  blocked below 4.5:1, and the twelve-plus controls cover background, surface,
  panel, text, secondary text, border, accent, second accent, success, warning,
  danger, shadow and scrim.
* **24 textures**, chosen independently for **four** surfaces — page, cards,
  dashboard widgets and the navigation rail — each with its own strength and,
  for the page, cards, widgets and rail, its own scale; a global grain overlay
  and the card blur slider sit on top. Strength is a real alpha ramp
  (`color-mix()` against the surface colour), so a slider at zero leaves the
  surface exactly as it was rather than half-textured.
* **Typography** — 13 families, all with system fallbacks, plus separate
  heading/body choice, size, weight, line height, letter spacing and heading
  scale. Nothing is fetched from a font CDN, so it works offline.
* **8 card presets** — Flat, Minimal, Outlined, Elevated, Neumorphic, Gradient,
  Compact and Glass — plus radius, padding, gap, border width and shadow
  strength. Glass blur is offered only to mouse-driven screens; it is never
  resurrected on a phone.
* **Import / export** — a versioned `scheduler-appearance` v1 document. The
  importer validates the schema, the version, every colour (rejecting `url()`,
  `javascript:` and anything that is not a plain colour), the theme count (40)
  and the file size (256 KB), and clamps every setting to a known value. A
  foreign or damaged file is refused with a readable message and nothing is
  applied.

The studio opens from the **Theme** button in the header actions and from
Settings → Appearance. It uses the app's own dialog, so focus trapping, Escape
and the mobile sheet behave exactly as elsewhere.

**Accessibility and honesty**

* Every preset is checked by the test suite: body text is measured at ≥ 7:1 and
  secondary text at ≥ 4.5:1 against its own background, so no preset can ship a
  theme that fails WCAG 2.2 AA.
* Motion is opt-in per element. Four independent switches — **task**,
  **navigation**, **button** and **widget** — plus the Off / Subtle / Balanced /
  Dynamic / **Custom** presets; choosing a preset sets the switches and the
  duration scale together, and moving one by hand is what makes it *Custom*.
  Turning a switch off removes the transition or keyframes outright, it does not
  merely slow them down.
* Nothing animates on a phone beyond what the app already did, and
  `prefers-reduced-motion` overrides every switch — the test suite asserts that
  every rule that animates is gated on one of the four switches and that the
  reduced-motion block comes last.
* Reset returns to the Legacy look and touches **no schedule data** — the test
  suite compares the stored schedule before and after.

## 10. Google Calendar and PWA (Milestone 5)

**Two-way sync.** The merge engine (`js/integrations.js`) is complete and tested:

* pull — an event with no link becomes a one-day task on its date;
* re-running the same merge changes nothing (idempotent);
* an event that changed remotely updates its local task;
* a task edited locally and linked to an event becomes a **push candidate**, not a
  re-created task;
* a change on **both** sides is reported as a conflict and is *not* applied — your
  local edit survives, and the dialog shows both versions;
* every applied merge is one undo step.

It talks to Google only through the existing OAuth path (`gcalFetch`) and only
when a token is present. With no client ID the dialog says **Not configured**,
no request is made, and the merge can be demonstrated with clearly-labelled
sample events that write nothing until you press the button. Reading uses the
`calendar.events` scope the Connect button already requests and is limited to the
primary calendar; the JSON/ICS import and export keep working with no Google
account at all.

**PWA.** The manifest declares four shortcuts — Quick add, Focus, Journal,
Habits — each arriving as `?action=…`, opening exactly one sheet and then
removing the parameter so a refresh does not repeat it.

**Native home-screen widgets are not something a PWA can draw.** No web app,
including this one, can render a widget on the Android launcher. The manifest
shortcuts are the real equivalent; a home-screen widget would need a separate
native (or Trusted Web Activity wrapper) build that this repository does not
contain, and nothing in the UI pretends otherwise.

## 11. Tests

The repository ships a jsdom test suite:

```bash
npm ci --ignore-scripts
npm test
```

It covers date changes, overnight blocks, one-day tasks, completion states,
search/filter, undo, backup/restore validation, hostile input (XSS/`javascript:`
links), the offline queue and cloud conflict handling — plus the round-11
features: a **legacy-seed regression** (an old store boots with zero errors and
every seeded key byte-identical), global search, pinning, the focus log, streak
records, freezes and the comparison/radar charts. Suite **AB** drives the real
sign-in flow against a stand-in Firestore: an account switch wipes and reloads
instead of uploading someone else's schedule, an unclaimed local copy is only
imported after an explicit answer, applied cloud documents are never echoed
back up, and an unscheduled queue never pretends to be `Syncing…`.
Round-17 suite **AE** proves the thinning keeps every score identical, packs the
ticks and leaves a thinned day read-only; round-18 suite **AF** proves the
home-page dialog saves notes/links/checklist into both one-day and repeating
tasks (escaped, with `javascript:` links dropped), that a 23:30 → 00:30 task is
saved as an overnight block (while start = end is still refused), that Undo
switches itself off after 15 s without a reload, and that a task accepts exactly
one reschedule — with the button coming back when the copy is deleted.
Round-20 suite **AG** covers the positions-follow-tasks remap, the tolerant
times, the past-date refusals, the quota toast, `checkStates` in the cloud
document, a focus session that ticks its own day, the overnight focus timer, a
hostile category colour, the “+N more” row, the future-only group tabs, the
rain's motion guards, the escaped avatar URL and the orphan pruning.
Round-21 suite **AH** pins the phone-dialog rules in place: the device-width
viewport with its notch/keyboard hints, the 16px controls that stop the focus
zoom, the full-height sheet, one field per row, the scrolling editor tabs and the
finger-sized buttons — while asserting the desktop 720px sheet is untouched.
Round-22 suite **AI** pins the phone's solid-card mode in place: no `backdrop-filter`
on a touch screen, opaque card/status colours, a scrolling page background, no
sticky hover transforms and the lighter rain — with the desktop glass still
asserted.
Round-24 suite **AJ** holds the dialog invariants: a closed sheet is not painted,
an open one is, a half-open one is healed at boot and on `visibilitychange`, a
suppressed `confirm()` cannot trap the user, closing restores scrolling at once,
a broken editor closes itself, and the phone layout is never zoomed below its own
width.

## 12. Data safety

* Existing `localStorage` keys and formats are unchanged; all new features use
  new keys (`sched_prefs_v1`, `sched_templates_v1`, `sched_reminders_v1`,
  `sched_skipped_v1`, `sched_check_states_v1`, `sched_snapshots_v1`,
  `sched_sync_meta_v1`, `sched_pending_writes_v1`).
* Round 17 adds two keys, both validated on read and additive in the cloud:
  `sched_ticks_packed_v1` → `ticksPacked` (`{ "YYYY-MM-DD": "1011…" }`, one
  character per block index, at most 512) and `sched_history_meta_v1` →
  `historyMeta` (`{v:1,window,packedFrom,packedTo,lastPruneAt,thinnedDays}`,
  anything unreadable becomes "no thinning yet"). Thinning only removes entries
  from `completion`, `dayTasks`, `lateMarks` and checklist states **after** the
  day's score has been written to `sched_score_archive_v1` — that key now also
  keeps a `0/N` day, so a missed day stays missed instead of becoming "nothing
  planned".
* Two more keys keep accounts apart: `sched_local_owner_v1` (`{uid,name,email,at}`,
  junk or a partial object degrades to “unknown owner”, never throws) and
  `sched_account_backup_v1` (the last copy taken off the device when another
  account signed in; validated on read, ignored when malformed). Only the app's
  own keys are ever removed — nothing else on the origin is touched.
* Round-11 state lives in four more keys, each with an additive top-level cloud
  field of the same meaning:
  * `sched_pins_v1` → `pins` — `{ "<task id>": {at} }`, bounded by task count.
  * `sched_focus_log_v1` → `focusLog` — newest-first sessions, capped at 200.
  * `sched_streak_records_v1` → `streakRecords` — best streak + `breaks` /
    `recoveries`, each capped at 20 entries. Backfilled **once**, only when the
    key has never existed.
  * `sched_freezes_v1` → `freezes` — `{ "<YYYY-MM-DD>": {at} }`, one grace day
    per calendar month.
  Every loader validates its input and falls back to defaults in memory without
  rewriting what is stored, and each field is applied from the cloud only when
  the document actually carries it (“absent = leave as is”).
* Schedule blocks gained an **optional `id`** used only by pins. It is additive,
  minted in memory at load and written by the next ordinary save; an existing id
  is never regenerated, and the completion map still keys recurring tasks by
  block index exactly as before.
* **Reset** keeps the history that describes the past — the score archive, the
  **streak records**, the **focus log** and which **freezes** were used. It
  clears **pins**, because their tasks are gone. Backups and snapshots carry the
  new keys additively: restoring an older file leaves the current pins / records
  / freezes untouched.
* Loading never migrates or rewrites stored data; unknown/extra fields are
  ignored, missing ones fall back to defaults.
* Snapshots are taken automatically **before** reset, restore and template
  application (up to 3, in `sched_snapshots_v1`) and can be restored from
  Settings → Snapshots.
* Export is read-only. Only a confirmed **Restore** or **Reset** ever replaces
  data. Reset still keeps the streak and the streak/heatmap map.
* Round 20 adds **no new localStorage keys**. The only storage change is
  behavioural: writes go through `lsSet()`, which reports a full device instead
  of swallowing the error, and the existing `sched_check_states_v1` gains an
  additive top-level cloud field (`checkStates`) next to `pins`/`reminders`.

## 13. Settings, toasts and theme consistency (round 40)

Settings used to be a fourth tab inside the Schedule Editor: one long scroll with
the theme controls, the card lists, the calendar, storage, snapshots and the
danger zone side by side — next to a **Save Changes** button that saved nothing
there, because every control already saved on change. Round 40 makes it a
surface of its own.

### 13.1 Where preferences live now

| Where | What it is |
| --- | --- |
| `js/settings.js` | the page: rail, categories, search index, routing, saved indicator, category reset. Every control calls the function that already owned that preference (`setPref`, `setAppearance`, `setFx`, `setAnimPreset`, `setWorkspaceLayout`, `setCardHiddenFromSelect`, `setQuiet`, `setFocusPref`, `setRemindersMaster`, …), so there is no second source of truth. |
| `css/settings.css` | the page only — a 300 px rail plus one category on a desktop, a category list that becomes a category screen on a phone. |
| `js/appearance.js` | now renders into every `[data-ap-root]`, so Settings *embeds* the studio instead of copying it. |
| `js/ambience.js` | now renders into every `[data-fx-root]`, same idea for the effects panel. |
| `js/workspace.js` | now renders into every `[data-ws-root]`, so the layout/widget editor is embedded in settings too. |

The editor keeps **Tasks → Categories → Groups**. Anything that still asks for
the old `settings` tab — a stale bookmark, a console call — is redirected to the
page instead of rendering a second copy.

### 13.2 The fifteen categories

`Personalization`: General, Appearance, Animations & Effects, Dashboard &
Widgets, Navigation · `Productivity`: Schedule & Tasks, Goals & Habits, Focus &
Sound, Notifications · `Account & data`: Integrations, Account & Sync, Data &
Backup · `System`: Accessibility, Advanced, Danger Zone.

* **Desktop** is two columns: a sticky rail (title, search, four groups, account
  footer, saved indicator) and one category beside it.
* **Phone** is the native pattern: the categories *are* the screen, and choosing
  one slides in that category with a Back button. The desktop layout is never
  squeezed into one column. Safe-area insets are respected at both ends.
* **Search** matches a row's name, description and keywords, the category's own
  keywords, and a small synonym map (`rain` → effects, `backup` → data, `notif`
  → notifications, …). Results open the category, scroll to the exact row and
  highlight it. The index is built by rendering each category into a detached
  node, so it can never drift from what is on the page.
* **State**: the last category is remembered (`scheduler.settings.section`),
  scroll position is kept per category, `#settings/<category>` deep-links,
  `Escape` steps back one level (category → list → closed), `/` focuses search
  and ↑/↓ move through the rail.
* **No re-render per toggle**: a change updates only the row's own label, the
  “Saved” indicator and, where relevant, a mirror — focus and scroll survive.
* **Category reset** exists only where a default is meaningful, and says what it
  touched. Danger has none: its actions are already explicit.

### 13.3 Appearance, motion and effects

The studio has six tabs (Themes, Colours, Textures, Typography, Cards, Import /
export) and a **Motion ↗** link. Animations and background effects moved to their
own Settings category, so the same value never has two homes. The theme gallery
previews each theme as a miniature app (sidebar, header, two rows, three chart
bars and a heatmap strip drawn from that theme's own colours), and can be filtered
and favourited. Aiming at an effect swatch previews it for a couple of seconds and
puts your saved effect back — one preview at a time, nothing written to prefs.

### 13.4 Toasts — one system

`toast(message, actionLabel?, action?, {type, desc, duration, id, icon})`:

* `success` / `info` / `warn` / `error`, each with its own icon and accent colour
  taken from the theme tokens; errors are `role="alert"` with an assertive live
  region, everything else `role="status"`.
* An optional action (“Undo”) and a labelled dismiss button; at most **three** on
  screen, oldest evicted first.
* The same `id` **refreshes** the live toast instead of stacking — which is why a
  slider speaks once when it settles, not on every pixel.
* Bottom-centre on a phone, bottom-right from 700 px up; `pointer-events:none` on
  the stack so it never blocks the page.
* Booting applies stored preferences, and none of that is a decision the user
  just made, so announcements stay quiet for the first 1.2 s (`endBootQuiet()`).
* Nothing claims a cloud upload that did not happen: “saved” means saved here.

### 13.5 Background, layers and tokens

The page background is `var(--app-bg)` on **`html, body`** with `body` at
`min-height:100vh/100dvh` — no shorter inner box that cuts the background off
mid-page. Layers, bottom to top: theme background → gradient → texture → effects
canvas → content → dialogs → toasts. Every decorative layer is
`pointer-events:none`; only the content takes input.

Colours come from tokens (`--app-bg`, `--app-surface`, `--app-text`, `--app-dim`,
`--app-border`, `--app-accent`, `--app-ok/warn/bad`, `--app-chart-*`,
`--app-heat-0…4`) with the legacy value as the fallback in every `var()`. Theme
derivations are scoped to `body[data-appearance="themed"]`, so the classic look is
untouched. Applying a theme also updates `<meta name="theme-color">`, sets
`color-scheme`, and fires `appearancechange`, which restarts the effects canvas
only when the effect colour follows the accent.

### 13.6 Tests for this round

`npm test` — **1601 assertions, 0 failures** (1520 at r40, plus the round-41 suite). The new suites cover: the page's
fifteen categories and four groups, one category at a time, remembered category,
search by name/synonym with deep link and highlight, the mobile list→detail flow
and its stylesheet rules, category resets not touching other categories, the
embedded studio/effects/layout editors (one host, no duplicate ids), the toast
system (dedupe, cap, variants, actions, dismiss), the layer/token rules, the
theme-colour → browser-chrome wiring, effect previews, and a guard that every
script and stylesheet the page loads is precached by the service worker.

> No browser was available in this environment, so there are no before/after
> screenshots and no claim of pixel-level visual verification. Everything above
> was verified through the jsdom suite and by reading the shipped CSS/JS.

## 14. Round 41 — the “my settings revert” bugs

Reported: a theme or a motion effect is chosen, applied, and then gone after a
reload. It was not one bug. Twelve were found; all are fixed and each has a test.

| # | Symptom | Cause | Fix |
| --- | --- | --- | --- |
| 1 | Background effect (and speed, density, opacity, frame cap, colour, celebrations, the four element switches, preset) reset to None on reload | `normalizePrefs()` had no branch for `prefs.fx`, and it runs on every load, so the block was dropped and rebuilt from defaults | `DEFAULT_FX` + `normalizeFxPrefs()`; the block is part of the preference shape |
| 2 | Focus mode, work/break/long lengths, cycle, chime and ambience reset on reload | Same hole for `prefs.focus` | `DEFAULT_FOCUS` + `normalizeFocusPrefs()` |
| 3 | Changing *any other* preference (density, accent, contrast…) silently reverted the effect and the focus timer in the same session | `setPref()` rebuilds `prefs` through `normalizePrefs()`, so the same missing branches wiped them | the same two branches; covered by “nothing else can quietly reset motion or focus” |
| 4 | Signing in on another device lost motion and focus | `applyCloudDataInner()` normalises the cloud `prefs` through the same function | same branches |
| 5 | A theme, texture, typography or card change never reached the account (so a reload with sync on applied the older cloud copy and the theme reverted) | `setAppearance()` called `savePrefs(!!opts.silent)` — the flag was inverted, so an ordinary change passed `sync=false` and stayed local | `savePrefs()`, the same debounced path every preference uses |
| 6 | Motion and the focus timer never reached the account either | both called `savePrefs(false)` | `savePrefs()` (cloud writes are debounced by 700 ms, so sliders do not spam) |
| 7 | Dashboard layout, widget order/span/hidden and the navigation position reset to Balanced on every reload | `prefs` is loaded in `features.js`, which is parsed *before* `workspace.js`, so `normalizeWorkspace` did not exist yet and the block was dropped; `DEFAULT_PREFS.workspace` was `null` | the raw block is carried through the first load and validated by `completePrefsOnBoot()` in `init()` |
| 8 | Reloading inside the 700 ms write window (or while offline) visibly reverted the last change | the initial cloud load applied the older document before queued writes were flushed | a queued `prefs` write now wins over the older cloud copy on that device |
| 9 | On a browser that defines `Notification` as `undefined` (some webviews) the whole Notifications category threw — and Settings search with it, because the index renders every category | `'Notification' in window` was true for a key with no value | test the value; and a category that throws can no longer take the index or the page down |
| 10 | A blocked or failed canvas could break the whole app: the analog mini-clock draws while `schedule-logic.js` is parsed, and a throw aborted the rest of the file, leaving `clockEl` uninitialised and the first render throwing | no guard around a decorative IIFE | wrapped in `try/catch` with a console note |
| 11 | Choosing “Light” on a dark-only theme did nothing and said nothing | the palette falls back to the theme's only palette | the studio now says so, and keeps your choice for a light theme |
| 12 | An effect chosen on a phone was simply never drawn, which looks like a broken setting | effects deliberately do not run on phones, in hidden tabs or under reduced motion | the effects panel states the reason instead of staying silent |

Everything above is covered by the round-41 suites **BB–BH**: a real reload (the
second page boots from the exact bytes the first one stored), the same settings
after an unrelated preference change, the cloud shape, the queued-write window,
a browser with no `Notification`, the canvas guard and the effects-panel notice.

---

## 15. Round 42 — the controls that did nothing

Reported: textures, cards and animations could not be selected at all, Settings
reopened on whatever category was last used, density and contrast "did not
switch", a chosen effect never ran on the phone, the card picker ignored the
active theme, "Customise cards" was in the shipped navy, there was no habit
tracker anywhere, and almost nothing confirmed that it had saved.

Every one of those is a real defect. Two of them were single-line bugs with a
large blast radius; the rest were missing feedback, so a working control looked
dead. All ten are fixed and the round-42 suite (**BI**) holds each one.

| # | Symptom | Cause | Fix |
| --- | --- | --- | --- |
| 1 | Every texture swatch was unclickable — the click did nothing and the console showed `SyntaxError: Unexpected token '}'` | the handler was built as `onclick="setAppearanceTexture('page',${JSON.stringify(id)})"`, so the double quotes inside `JSON.stringify` closed the HTML attribute and the browser saw `setAppearanceTexture('page',` | the id is interpolated as a single-quoted, attribute-escaped argument; the chosen swatch now also carries `.on`, `aria-pressed` and a ✓ |
| 2 | Every slider in the Appearance Studio (texture strength/scale, type size, radius, padding, shadow…) moved one step and then jumped back; the keyboard was thrown to the body after each select | `setAppearanceTexture/Type/Card` re-rendered the whole tab on **every** `input` event, destroying the thumb under the finger, and the focus restore looked for an `id` that none of the controls have | continuous controls never rebuild the DOM (the page behind the panel is the feedback); discrete ones repaint and focus is restored by `aria-label` |
| 3 | The speed/density/opacity/colour controls in Animations & Effects had the same one-step-then-stop behaviour | `setFx()` called `renderFxStudio()` unconditionally | only discrete changes (effect, frame cap, colour-follow, celebrations, the four switches, preset) repaint the panel |
| 4 | Settings always reopened on the category you looked at last (usually Notifications), from every entry point | `openSettingsPage()` fell back to `localStorage['scheduler.settings.section']` | with no explicit section it is always **General**, and every open lands on a category, never the phone list; the list is one Back away |
| 5 | Density and Contrast saved the value but the segmented control stayed on the old option, with no message — it read as a toggle that does nothing | the setters called `setPref()` only; nothing repainted the page and nothing spoke | `stApply()` = save + repaint in place (scroll kept) + toast; used by density, contrast, text size, streak freeze, navigation, focus preset and the dashboard order |
| 6 | "Accent (classic look)" duplicated what a theme already owns | — | removed from Settings → General; a theme (or the studio's Colours tab) is the single source of accent |
| 7 | "What the studio holds" was an explanation row in Settings → Appearance | — | removed |
| 8 | There was no habit tracker to find: `openHabitTracker()` existed but only the command palette and the workspace viewer called it | no visible entry point | a **Habits** button in the top bar (next to Theme), a Habits row in Settings → General, a clearer empty state, and a confirmation for opening, adding, ticking and deleting |
| 9 | A background effect chosen on a phone was confirmed and then never drawn, so the setting looked broken | `fxAllowed()` refused every viewport under 700 px or any coarse pointer | the phone exclusion is gone (30 fps and the part cap keep it cheap); reduced motion, a hidden tab and Animations: Off still stop it, and the panel still says which applies |
| 10 | "Customise cards" rendered in the shipped navy whatever the theme | `.pick-*` in `styles.css` hard-coded `#6a8aaa`, `#2adc9e` and `rgba(92,232,255,…)` | the picker reads `--app-surface-2`, `--app-text`, `--app-dim`, `--app-border`, `--app-accent` and `--app-ok`; `:root` defaults are the legacy palette, so nothing changed for people on the original look |

Two long-standing test fixtures were clock- and calendar-dependent and failed
outside Mon–Fri / 06:00–23:30; both now assert against the Monday seed and a
full-day block, so `npm test` is reproducible at any hour.

Coverage: **1658 assertions, 0 failures.** The new suite BI walks the exact
reported path — open Settings from a category you were last on, flip density,
pick a texture, move a slider, open the card picker, add and delete a habit,
choose an animation preset and an effect — and asserts the value, the DOM
state, the repaint and the toast at each step.

---

## 16. Round 43 — the holes in the insight grid, and an effect nobody could see

Reported: the insight cards leave big empty gaps and do not line up, and the
background effects still look like they do nothing even with Digital rain chosen
and the Dynamic preset on.

### 1. The gaps had three separate causes

| Cause | What it did | Fix |
| --- | --- | --- |
| `align-items:start` on `.insight-grid` | every card kept its own height, so each row ended in a staircase of empty space below the shorter cards | `align-items:stretch` — the cards in a row share its height and their bottom edges line up |
| `style="grid-column:1/-1"` on the Weekly-goals and Completed-time-trend cards | those two forced a new row while the row above still had empty columns — the large holes in the screenshots | both are ordinary cards now; the grid itself decides where they sit |
| `repeat(auto-fit,minmax(250px,1fr))` | the column count changed at arbitrary widths, so nine cards could land 4+4+1 and leave three cells empty | an explicit count — **3 columns above 1100 px, 2 from 701–1099, 1 on a phone** — plus `grid-auto-flow:dense` and two "fill the last row" rules (`:last-child:nth-child(3n+1)` and `(3n+2)`) so a remainder of one or two cards fills its row instead of leaving holes |

There was a fourth, hidden one: `applyWorkspace()` cleared `style.gridColumn` on
every insight card — including in the Balanced layout, where no board exists — so
the two wide cards **lost** their span on the first paint and the panel came out
4+4+1. That is why the first screenshot (daily) shows narrow goal/trend cards
while the later ones (weekly, monthly, re-rendered) show them wide. The clear now
only touches spans the workspace itself set.

### 2. The effect was running, but you could not see it

The engine was working the whole time — a canvas existed, the rAF loop ran at
30 fps, and the panel's reason line was empty (so not reduced-motion, not
Animations: Off). What was wrong was **how much it painted and where**:

| Cause | Fix |
| --- | --- |
| `fxCount()` produced **48 particles**, i.e. ~58 one-pixel streaks on a 1568 px screen — most of them behind the opaque cards that cover most of a dashboard | the field is now **110 particles** at density 100 (≈133 on a 1568×1000 screen), area-floored so a large display gets a real field and capped at 340 |
| the rain streaks were 30–120 px long and 0.6–1.8 px wide | 40–170 px and 0.8–2.2 px — the scene reads at a glance |
| the canvas sat at `z-index: 0` with `opacity: 0.9`, so it was painted under the ambient wash *and* dimmed a second time on top of the per-particle alpha | `z-index: 2` (above the ambient wash, still below the app column at 10), `opacity: 1`, and `mix-blend-mode: screen` so particles add light to the page |

`fxCount()` also no longer throws when the canvas does not exist yet (the panel
can ask for the number before the first effect runs).

Coverage: **1677 assertions, 0 failures** — the round-43 suite **BJ** checks the
grid rules, that no card carries an inline span after boot, that a Balanced
dashboard never clears a span it did not set, that the field is ≥125 particles on
a 1568×1000 screen, and that the canvas paints above the ambient layer without
ever eating a click.

---

## 17. Round 44 — the ring that followed the cursor, and a field for “what is on”

### 1. Motion in use

Settings → Animations & Effects now has a **second field directly under the
“Animation, effects and celebrations” row**: *Motion in use*. It reads the live
preference and says, in one sentence, what the app is actually running —

> Dynamic preset · Digital rain · 30 fps
> Balanced preset · no background effect · 30 fps
> Animations off · nothing moves · no background effect

It is a `role="status"` live region styled as a status pill (a dot in the theme
accent, not another button), and `fxRefreshSummary()` rewrites it in place on
every change — choosing an effect, choosing a preset, turning an element switch
off — so it never needs a reload or a reopening of the category.

### 2. The selected outline jumped to whatever you hovered

The swatch outline is `.fx-swatch.on`, driven by the **saved** effect. It moved
because *hovering* called `fxPreviewEffect()`, which called `setFx('effect', …)`
— and `setFx()` is the apply-and-save path: it wrote `prefs.fx.effect`, saved it
(locally and to the cloud), repainted the panel and announced it. So:

* the ring followed the cursor instead of staying on your choice;
* a hover was enough to change what you had saved;
* clicking a new effect could be **silently undone** two seconds later, when the
  preview's restore timer fired and put the old effect back — and because the
  preview path was "quiet", neither the hover nor that revert said anything,
  which is why a new choice appeared to apply without a confirmation.

A preview is now a runtime scene and nothing else:

| Before | After |
| --- | --- |
| `fxPreviewEffect()` → `setFx()` → write + save + repaint + sync | `fxPreviewId` (module state) + `restartAmbientEffect()` — no preference, no save, no repaint |
| the canvas drew `fxPrefs().effect` | the canvas draws `fxShownEffectId()` = preview if one is running, otherwise the saved effect |
| mouseleave/blur/timer → `setFx(prev)` (announcement suppressed) | `fxPreviewCancel()` → clears the runtime scene and redraws the saved effect |
| `onclick="setFx('effect', …)"` | `onclick="fxChooseEffect(…)"` — cancel any preview first, then apply, save and confirm |

`setFx('effect', …)` still announces *“Background effect applied: <name>.”*, and
now nothing can undo it. The ring stays on the chosen swatch the whole time the
cursor is elsewhere.

Coverage: **1704 assertions, 0 failures** — suite **BK** hovers a swatch (saved
effect and ring unchanged, canvas previewing), clicks it (saved, ring, toast and
the *Motion in use* field all update), leaves the tile and confirms the choice is
still there, hovers a second tile, and checks the field follows a preset change
and the Off preset's sentence.

---

## 18. Round 45 — one frame per control, and pickers you can see before you choose

### 1. Two outlines on Day/Week/Calendar and on both search fields

The themed layer (`body[data-appearance="themed"]`, i.e. *every* theme) styles
"controls" as a list: `.tab, .dbar-btn, .dbar-nav, .vs-btn, .mini-tool, …` each get
`border: var(--app-border-w) solid var(--app-border)` and their own radius.

Two of those were not loose controls:

| Element | Why it doubled | Fix |
| --- | --- | --- |
| `.vs-btn` (Day / Week / Calendar) | it is one segment **inside** `.view-switch`, which already draws a border — so each segment drew its own outline and radius inside the wrapper's | `.vs-btn` removed from the list; `.view-switch` draws the single frame, the segments only fill (and the pressed one is a fill, not an outline) |
| `#task-search` (dashboard) and `.st-search input` (Settings) | the wrapper (`border`, radius, surface) frames the field; the generic themed `input:not(…)` rule then gave the `<input>` its own border, radius and surface **inside** that frame | `.search-wrap input` and `.st-search input` are reset to `border:0; background:transparent; radius:0`, and the wrapper's `:focus-within` shows the accent |

Because both rules live in the theme-agnostic themed layer, the fix covers every
theme at once — the defect was never in the palettes.

Verified by loading the real `styles.css` + `themes.css` into a document, setting
`data-appearance="themed"` and reading the cascade: `.vs-btn` border `1px → 0px`,
radius `11px → 0px`, search `<input>` border `1px → 0px`, background
`rgba(10,26,58,.92) → transparent`, while the wrapper keeps its single `1px`.

### 2. Cards and Typography are preview pickers now

Both tabs used `<select>` menus: the only way to see a card style or a font was to
apply it and look at the page. They now use the same pattern as the texture
swatches and the motion swatches — a picture, a name, a ringed chosen state:

* **Cards** — eight tiles, each drawing a real 78 % demonstration card with that
  style's radius, surface, border and shadow (glass even blurs). Clicking applies
  it, the ring moves, and *"Card style applied: Outlined."* confirms it. The glass
  toggle and the six shape sliders are unchanged.
* **Typography** — 14 body-family tiles **set in their own face**, 5 heading tiles
  drawn in the stack they would apply, and 5 weight tiles drawn at 300–700 in the
  body family you have chosen. Every click applies, repaints the ring and toasts
  *"Typography updated: Poppins."* / *"Font weight updated: 700."*

Coverage: **1745 assertions, 0 failures** — suite **BL** checks the selector rules,
the computed border widths before/after under a theme, the eight distinct card
demos, the tile counts (14 / 5 / 5), the ring and the toast after each click, and
that no typography dropdown is left.

---

## 19. Round 46 — the audit list, fixed one item at a time

An audit of the shipped build produced twenty numbered faults. Nineteen are fixed
here (item 17, the heatmap's hard stop at 2030, is a product decision and was left
alone). Every row below is a behaviour that was demonstrated to be wrong before the
change and is asserted after it in suite **BT–CI**.

### Critical — things that did nothing, or lost work

| # | Was | Now |
| --- | --- | --- |
| 1 | Choosing a backup file previewed nothing: `#restore-preview` did not exist in the DOM, so the confirm step was unreachable and *Replace my data* could never appear | the preview is its own settings row with a live-region host; the file's date, task/group/category/one-day counts and the overwrite warning render, Cancel leaves the data untouched, Replace takes a snapshot first |
| 2 | Two open tabs silently overwrote each other: every save writes a whole document from memory and nothing listened for the other tab | a `storage` listener reloads only the slice that changed (schedule, groups, categories, one-day tasks, completion, prefs, pins, archive) and repaints, with a toast saying another tab changed the data |
| 3 | Typing in the journal and switching date inside 600 ms lost the text: the timer read whatever textarea was on screen when it fired | the draft is remembered **with its date**; switching date, `pagehide`, `beforeunload` and hiding the tab all flush it, and the writer never touches the DOM |
| 4 | A running focus session vanished on reload | the session state is persisted on every change (start, pause, break, resume) and restored at boot, with a stale record (over a week old) discarded |

### Dead settings — controls that promised something they did not do

| # | Was | Now |
| --- | --- | --- |
| 5 | *Unfinished tasks → Move them to today / Skip them* changed nothing at midnight | `applyCarryForward()` runs once in the day rollover: **skip** marks the tasks skipped for that day, **reschedule** copies them onto today with a `moved` record (never moving a moved copy twice), and the ended day's score is never rewritten |
| 6 | *Times per day* on a habit was stored and ignored, so a three-times habit was done after one tap | a tick increments a count (old `true` values count as one), the habit is done at the target, the row shows `n/target`, and one more tap resets the day |
| 7 | Every Google Calendar authorisation/export message went to `#set-gcal-status`, which does not exist | the row renders `#gcal-status` (role=status) and remembers the last message, so re-rendering the page keeps it |

### Wrong numbers

| # | Was | Now |
| --- | --- | --- |
| 8 | A block whose end equals its start read as *crosses midnight* → 1 440 minutes; a zero-length task added a whole day to its category and every weekly total | equal times mean **no duration**; only a strictly earlier end wraps. `calcCatMinutes()` is NaN-safe and zero-length blocks add nothing |
| 18 | `isDayKey('2024-02-30')` was accepted, so impossible dates reached the journal and one-day tasks | the key must round-trip through a real `Date` |

### Background effects

| # | Was | Now |
| --- | --- | --- |
| 9 | The effect called *None* was not none — the classic digital rain kept falling, so the switch looked broken | two honest options: **Classic rain** (the built-in backdrop, the default) and **None**, which hides the canvas as well. Coming back restores it |
| 10 | Every `input` event on the speed/density/opacity sliders rebuilt the panel, destroying the control under your finger, and re-created the canvas — forty density changes left eighty canvases | discrete choices repaint; sliders update the running scene and commit once, 140 ms after the drag (flushed on `pagehide`) |
| 11 | The rain ran on a bare `setInterval`, waking the CPU ~25×/s in a hidden tab, with animations off, and behind another effect's canvas | the loop is self-scheduling: it stops when there is nothing to draw (hidden tab, animations off, reduced motion, canvas hidden by another effect) and re-arms on visibility, `data-anim` or the canvas being shown again |

### Integrations and edges

| # | Was | Now |
| --- | --- | --- |
| 12 | Google events were placed by slicing characters 11–16 of the timestamp, i.e. in the calendar's own timezone | the timestamp is parsed and read on the device clock; all-day events stay whole days with no invented time |
| 13 | An untimed block made the Google export throw (`new Date(NaN).toISOString()`) and stall the whole run | the guard is `isFinite`, not `=== null`, so untimed blocks are skipped |
| 14 | The same mistake let a reminder fire at any hour of the day | malformed times are skipped before the window test |
| 15 | ICS UIDs contained the block's array index and the anchor was *today*, so an export tomorrow moved every event and re-adding a task above another duplicated it | the UID is the block's own id and the anchor is the start of this week |
| 16 | `gcalPushEvent()` was dead code with the same date/timezone bug in it | removed |
| 19 | A deduplicated toast was removed from the DOM directly, leaving its entry in `liveToasts` for ever | it closes through `closeToast()`, which unregisters it |
| 20 | A blocked download did nothing at all | every CSV export says *"The browser refused the download — nothing was saved."* |

### What was deliberately not changed

Item **17** — the heatmap stops at 2030 because `START_YEAR`/`END_YEAR` are fixed
constants. That is a product decision about how far ahead the app plans, not a bug,
so it is untouched.

Coverage: **1850 assertions, 0 failures** — suites **BT–CI** assert the arithmetic
(zero-length, overnight, `calcCatMinutes`, `isDayKey`), the backup preview and its
Cancel/Replace path, the habit count, the journal draft across a date switch, focus
restore and pause, the gcal status element surviving a re-render, all three
carry-forward modes, a second tab's write landing here, *None* vs *Classic rain*,
a density drag that keeps the same slider element and leaves one canvas, the toast
registry emptying, the refused-download message, the ICS identity and anchor,
untimed blocks in both exports, the reminder window, and the rain loop's four stop
conditions.

---

## 20. Round 47 — save colour edits into the theme you are using

The Colours tab had exactly one way out: *Save as my theme*, which made a copy and
switched to it. Editing the colours of **Deep Space** and wanting *Deep Space* to
keep them was impossible — pressing nothing, or saving a differently named copy,
and on reload the original palette came back.

There are now two destinations, side by side, and the first one is the default:

| Control | What it does |
| --- | --- |
| **Save to “Deep Space”** | keeps the new colours **with that theme** — applied at once, written to the saved preferences, and still there after a reload, in a new tab and (once signed in) in the account |
| **Save as a new theme** | the old behaviour: a separate `custom-…` theme that leaves the original alone |
| **Discard draft** | the old *Reset draft* |
| **Revert “Deep Space” to its original colours** | appears only when that theme carries your colours; drops the saved edit |

### How a preset can carry an edit without being rewritten

The 28 presets are constants; rewriting one would change it for every user and for
every install. So `appearance` gained an `edits` map — `{ themeId: { c, light, viz } }`
— validated on load exactly like a custom theme (every one of the fifteen colour
keys must be a real HEX or `rgba()` value, or the whole edit is dropped rather than
half applied) and merged over the preset in one place, `themeWithEdits()`:

* the theme cards in the grid draw the edited palette and say **· your colours**;
* `resolveAppearanceTheme()` / `applyAppearance()` use it, so the live page shows it;
* the Colours tab reopens with a draft built from the saved colours, not the preset.

Your own themes are different: they are edited in place inside `custom`, so they
need no override. Saving into one keeps its id, its name and its favourites.

Because `edits` lives inside `prefs.appearance`, it rides along with every existing
path: local save, the debounced account write, appearance export/import, and a
restore from a backup file. `Appearance → Reset` still clears everything.

### Three details worth naming

* **Which palette you are editing** — a theme may have a separate light palette, and
  the draft now records that it came from the dark (`c`) or light (`light`) slot, so
  an edit made in Light mode changes the light palette and leaves the dark one alone.
* **The legacy theme refuses** — *Legacy (current look)* applies no colours of its
  own, so the button is not offered and the function explains why instead of
  silently doing nothing.
* **Pinned chart colours now reach the page** — `applyAppearance()` was reading
  `palette.viz`, but pinned colours live on the theme, so a custom theme's pinned
  chart/heatmap colours were never applied. It reads `theme.viz` now.

Coverage: **1890 assertions, 0 failures** — suite **CJ** edits a colour (the page is
deliberately untouched), saves it to Deep Space (CSS variable, saved edit, toast,
“your colours” note and card label), then **boots a second document from the saved
preferences** and checks the accent, the resolved palette and the reopened draft are
all the saved ones while Midnight Aurora is untouched; it then reverts. Suite **CK**
saves into a theme of your own, and checks the Legacy refusal. Suite **CL** checks
that pinned chart colours are applied and released.

## 21. Round 50 — the thirty things the audit said were missing

Round 49 was an audit, not a change: thirty-one things a person installing this as
an app would expect and would not find. They are all in now. Nothing about the
existing behaviour was replaced — every new capability is opt-in, and an old
schedule opens exactly as before.

### What was added, and where it lives

| # | What you expect | Where it is |
| --- | --- | --- |
| 1 | *There is a new version* → a prompt to reload | a bar at the top; the worker broadcasts `UPDATE_READY`, **Reload** posts `SKIP_WAITING` |
| 2 | Where “now” is on the day | a single red line with the time, in the day view |
| 3 | Duplicate a task / copy a day | row menu **Duplicate**, and **Copy a day** in the day menu |
| 4 | Tick several tasks, then act once | **Select** in the day controls: done / move / delete / tag |
| 5 | Tags as well as categories | row menu **Tags**; chips on the row; `#tag` in the search box |
| 6 | Repeat every N days or weeks, until a date | row menu **Repeat**: every, unit, anchor, until, count |
| 7 | Alternate A/B weeks | Schedule settings → **Alternating weeks**; swaps the group on odd weeks |
| 8 | Drag a task to another day | drag any week-board item onto another column |
| 9 | Log time without starting a timer | row menu **Log time**; total shown as `⏱ 45m` |
| 10 | Skip a habit day (holiday, illness) | **Skip** on the habit row; neutral in the streak |
| 11 | A reminder for a habit, not just a task | **Bell** on the habit row (time of day) |
| 12 | A note per habit per day | **Note** on the habit row, kept per date |
| 13 | Deleting a journal entry must not come back | deleting cancels the pending autosave and the draft |
| 14 | No journal entries in the future | the writer, the picker and the mood setter all refuse |
| 15 | Search the journal | the search box in the journal header |
| 16 | Export / print the journal | **Export .md**, **Print** — and the journal is in the backup |
| 17 | Prompts, and “start from yesterday” | a prompt chip and **Start from yesterday** |
| 18 | A daily target per category | Goals settings → **Daily targets**, progress under the day |
| 19 | A task bell that works with reminders off | setting one turns the master switch on, and says so |
| 20 | Reminders with the app closed | Background reminders in Notifications (needs Chromium's `periodicsync`) |
| 21 | Reminders for other days and other groups | yes — the check walks every date, not just today |
| 22 | Snooze a notification | **Snooze 10 min** in the notification, and in the row menu |
| 23 | A backup that includes habits and journal | `collectBackup` now carries habits, journal, time log and habit meta |
| 24 | A notification history | Notifications settings → **Reminder history** |
| 25 | Automatic backups | once a day, keeping the previous copy; restore from Data settings |
| 26 | A layout that survives a phone | widths, tap targets and the batch bar at ≤560 px |
| 27 | A lock on the journal | a PIN (PBKDF2-SHA256, 120k rounds), 10-minute unlock window |
| 28 | Share a day or a week | **Share** — `navigator.share`, clipboard, or a text box to copy |
| 29 | The focus overlay traps focus | focus moves in, Tab cycles, Escape closes and hands it back |
| 30 | Keyboard: `j` `k` `x`, and a list of them | `?` opens the sheet; `n`, `b`, `t`, `f`, `g`, `1-4`, `Esc` |
| 31 | An `h1` and a skip link | a screen-reader `h1` and a `.skip-link` to `#blocks` |

### The three that needed real engineering

**Recurrence is a rule on the block, not a copy per date.** `b.rec` is
`{every, unit:'day'|'week', anchor, until, count}`, normalised by
`normalizeBlockRec()` and evaluated by `blockOccursOn()`. A rule with no anchor is
anchored to Sunday 2000-01-02 so that “every 2 weeks” means the same weeks on every
install; an explicit anchor wins, so moving a task re-anchors the series rather than
silently shifting every past date. A block with no `rec` takes the old path — that
is what keeps 4,000 existing schedules byte-identical.

**Alternating weeks are a view of the group, not a second schedule.** `altWeeks`
holds `{a, b, anchor}`; `altWeekGroupFor()` swaps `a` for `b` on odd weeks inside
`baseGroupForDate()`, so every existing reader — day list, week board, streaks,
backup — sees the right week without knowing the feature exists. Turning it off
deletes the preference and re-resolves, rather than leaving a stale mapping.

**Reminders with the app closed cannot be done without a server.** There is no
push service here and no FCM key, so the app writes the next 24 hours of reminders
into a Cache entry (`/__sched_reminder_plan`) that the service worker reads on a
`periodicsync` event, keeping the last 45 minutes' worth and remembering what it
already showed in `/__sched_reminder_sent`. Chromium fires `periodicsync` on its
own schedule — as often as every few minutes for an installed app, but never
sooner than the browser decides. The app says exactly that in Notifications
instead of promising more.

### The journal lock is a gate, not encryption

The PIN is stretched with PBKDF2-SHA256 (120,000 rounds, 16-byte salt) where
`crypto.subtle` exists, with a plain FNV fallback for `file://`, and stored as
`{salt, hash}` in `sched_journal_lock_v1`. It hides the journal in the app and
requires the PIN to open it again, for ten minutes at a time. It does not encrypt
what is in `localStorage`: anyone with DevTools can still read it. That is stated
on the settings row rather than implied otherwise.

### The day overview, rebuilt (added after the first review)

The card above the day said **“1 of 2 done · 50%”** over a list of five blocks, printed
**“0m focused”** while the time log said otherwise, and carried five buttons of three
different kinds. It is now one row, and each of those is fixed:

| Before | Now |
| --- | --- |
| 50% of *tracked* categories only | **every block counts**; when the tracked set differs the card adds “2 of 4 in categories you track” instead of quietly changing the maths |
| headline is a count (“1 unfinished”) | the headline is **the task**: “Right now · Typing, Leetcode…”, or a sentence when there is none — “All done for today”, “2 unfinished”, “Nothing scheduled for this day” |
| “Then …” only when nothing is running | a running block shows **time left *and* what comes after it** |
| “0m focused” ignores the time log | “**25m focused · 45m logged**” |
| progress bar with no scale | bar coloured by **pace** — “1 behind the clock”, “On pace”, “2 ahead of the clock” |
| five buttons, three kinds | **Start focus / Complete / Replan N / Plan day** and one **⋯** overflow: Study, Review, Day tabs & filters, Customise cards |
| “Tomorrow · 7:00 AM · Exercise” floating | tomorrow appears only when nothing is left today, under a dashed divider, as “Next up · Tomorrow 8:00 AM — Slow morning” |
| “No tracked tasks” | “Nothing scheduled for this day”, with what to do about it |

Layout: two columns at ≥900 px (the day on the left, the numbers on the right behind a
rule), one column below that, and at ≤560 px the actions share the width and the
overflow opens leftwards so it cannot fall off the screen.

### Two things the card got wrong in use (r51)

* **The ⋯ menu opened behind the task list.** The themed card presets put
  `backdrop-filter` on `.plan-hero`, which makes it a stacking context — and the
  task rows carry the same filter, so they painted over the menu. The card now
  raises itself while a menu is open (`#today-summary:has(.po-more[open])`, with a
  `po-open` class as the fallback for browsers without `:has`), and drops back
  afterwards. Nothing else on the page moved.
* **Day tabs, the filter bar and the category legend vanished on reload.** They
  were a session-only class on `<body>`. They are now `prefs.dayTools`, so
  `toggleDayTools()` writes the layout preference and `applyPrefs()` restores it
  at boot — the same path as density, contrast and the hidden cards. The ⋯ item
  reads its pressed state from the preference instead of the DOM.

### The day overview is a card too (added after the first review)

The “right now / up next” panel above the day was the one piece of the dashboard
that *Customise cards* could not touch. It is now a card of its own — `overview` —
listed first under **Summary cards** in both places that own the layout: the
**⚙ Customise cards** picker at the top of the day, and **Settings → Dashboard →
Cards on the dashboard**. Unticking it removes the panel (not an empty box) and the
choice rides along with `prefs.hiddenCards`: local save, account sync, backup, and
“Show all cards”. It still only appears in Day view.

### Things that stayed honest

* **Time log** is minutes against a task key, capped at a day; it appears on the row
  and in the backup, and the timer still exists for those who want it.
* **Tags** are capped at five per task, trimmed, and de-duplicated case-insensitively;
  a `#` prefix in the search box searches tags alone.
* **Copy a day** refuses to duplicate what is already there, and “include the
  repeating schedule” makes one-day copies so the copy can be edited on its own.
* **Automatic backups** skip themselves when the JSON is over 900 KB, so a huge
  history cannot wedge the day.
* **Share** never throws: `navigator.share`, then the clipboard, then a text box.

Coverage: **2118 assertions, 0 failures** — suites **CM–DD** are new. They check the
update bar, the single now line (and that re-rendering never stacks a second one),
duplicate/copy-day, batch done/delete, tags and `#` search, fortnightly and every-3-days
series with end dates and counts, A/B week swapping and turning it off, the time log's
caps, habit skip being neutral in a streak, habit reminders firing once and never on a
skipped day, the journal's future guards and cancelled autosave, search, Markdown, the
PIN gate, a backup that carries habits/journal/time log, snooze keeping a reminder out
of the worker plan, per-category targets, share text, `j`/`x`/`?` and typing never
stealing them, and the focus overlay's Escape. **DD** also asserts the page has exactly
one `h1`, a skip link, and that every new settings row is present. **DE** checks the
day overview as a card: shown by default, removed with no empty box when unticked,
written with the layout, listed in both pickers and restorable from either. **DF**
checks the rebuilt card: an untracked block counted in “1 of 4 done”, “Right now”
naming the running task with its minutes left and the task after it, the manual time
log in the minutes line, the pace note and the bar's colour, Study/Review moved into
the overflow, the “all done”, “unfinished” and “nothing scheduled” headlines, tomorrow
appearing only under a divider, and a future date carrying no pace line. **DG**
covers the two fixes above: the card lifts only while its menu is open (both the
`:has()` rule and the class), and the day-tools preference survives normalisation,
a reload, and being turned back off.

