# Scheduler r49

## Sync, reminders and themes

Day Overview uses the selected card style, fonts, texture and accent. Browser tests cover 28 presets including their additional light variants. The desktop layout retains progress on the right and stacks on narrow screens.

In Settings → Notifications, use Send a test on each device. A successful response means the browser accepted the notification. OS alerts still depend on device settings. Task reminders run while Scheduler is active. This release has no background push service. On iPhone or iPad, launch from the Home Screen before requesting permission. Delivery history is local so a desktop alert does not dismiss a phone reminder.

The app distinguishes cached data from server confirmation and restores calendar links during sync. The repository rules now accept the account creation fields and validate supported data types. Hosting updates do not publish Firestore rules.

To test with a fresh isolated Firebase emulator, run `firebase emulators:exec --project demo-scheduler --only auth,firestore "npm run test:firebase"` after installing dependencies and a compatible Firebase CLI, Java and Chrome. The browser loads Firebase client scripts and uses test accounts on loopback ports only.

## Scheduler r48

This build includes the four releases on top of r47. Open index.html for a local preview, or serve the directory with `npm start` and open http://localhost:8000 to test the offline service worker. A local preview has its own storage. Before migrating, export your existing data from Settings → Data & Backup. Only restore a backup where you intend to replace the current schedule.

## 1. Reliability

- Tabs now refresh changed data independently. A habit form stays filled when another tab adds a habit. Reloading preserves numeric habit counts as well as legacy checkmarks.
- Cloud writes remain in the durable queue until acknowledged. Later edits take precedence when an earlier attempt fails.
- Calendar files support UTC, floating times and named time zones recognized by the browser. Daily, weekly, monthly and yearly rules use the bundled rrule library. Imports skip matching event identities and offer a recovery snapshot.
- Recurring imports include today and the next 56 days. All-day entries use a one-hour block at 9 am. Reimporting an existing UID skips it, so edits in an external calendar are not applied as updates. Custom timezone definitions, detached recurrence overrides and multi-day events are outside this importer’s scope.
- Quick Add tests calculate future dates. The modal opening and closing callbacks now ignore stale transitions.

## 2. Today

Choose an empty timetable, one of five daily templates, a backup or the existing sample on a fresh browser. The day summary shows tracked progress, focus time and the current or upcoming task. Open Day groups & filters for additional controls. The phone navigation appears when the customizable navigation rail is off. Quick Add offers duration buttons and expandable details.

## 3. Plan day

Set working hours and an optional high-energy period, then choose Update times. Tap a free interval to add a task. Add unscheduled work to the inbox with a duration, category, priority and optional deadline. Select tasks and choose Preview schedule. Replan missed opens a proposal for today's eligible unfinished tasks.

The planner fits whole tasks into the next seven days, earliest deadline first, then priority. It reserves breaks and overnight blocks. It does not split tasks, move future appointments, or automatically accept a proposal. Unplaced work remains unchanged. The existing one-reschedule rule applies. Accept schedule checks the proposal again and offers Undo for 15 seconds. Settings → Data & Backup contains recent recovery snapshots when storage permits.

Inbox drafts, working hours, study topics, and exam records are stored in this browser. JSON backups include them, habits and journal entries. Accepted tasks follow the existing calendar and cloud storage paths. Avoid simultaneous edits to the same record on different devices.

## 4. Study and review

- In Add, type “Revise algebra tomorrow at 6 pm for 45 minutes” or “Gym every Monday at 7 am”. Choose Fill from task text, review the fields, and add the task. The parser recognizes common English patterns locally.
- Study tracks one active exam, a mock score history, syllabus progress and a countdown. Generate study plan places proposed work in the inbox. Preview and accept it there.
- Add topics and rate recall after review. The intervals are 1, 3, 7, 14 and 30 days. Hard restarts at 1 day. Good advances one step. Easy advances two.
- Review compares scheduled durations against recorded focus time. The seven-day summary uses the current timetable and completion history, so editing recurring templates can affect past totals. Suggestions use local rules. No AI account or data transfer is required.

## Testing and deployment

Use Node.js 24 or later and installed Google Chrome. Run `npm ci --ignore-scripts`, `npm test` and `npm run test:browser`. Browser tests start a loopback server and a temporary Chrome profile. Only local requests are allowed in the tests. The included GitHub Actions workflow runs checks on pushes and pull requests. It does not publish the site.

The working copy and ZIP contain static assets, including the local rrule distribution and license. Publish the contents together to avoid mixing versions. The service worker and all versioned page assets use r48. Live Google sign-in, real Firestore failures, OAuth, device notifications and physical mobile devices require separate validation.
