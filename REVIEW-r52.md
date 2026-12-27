# Scheduler r52 · Local review

This build starts from commit aca396d. The standalone preview opens in Brave with local sample data, without Firebase or external network requests. It uses fallback fonts. The source version retains the existing account and integration code. Keep personal backups out of the preview.

## What to try

1. Compare **Done**, **Insights** and **Calendar**. The same two completions out of four tracked tasks read 50% even with a fifth block for lunch. **All** includes lunch. Existing streak and heatmap scoring and frozen records keep their original rules.
2. Try Quick Add with “Algebra tomorrow at 6 pm for 45 minutes”. Category suggestions use available labels. A manual choice takes precedence.
3. Open Reschedule. Suggestions respect planning hours, other tasks and overnight spillover. Manual entries are checked for overlap again on submission.
4. In **Plan**, choose working hours and optionally enable early completion, then select **Update times**. Early completion is off by default and applies on this browser only. Blocked tasks remain restricted.
5. Use **More → Log time** for work done outside the Focus timer. The remaining estimate subtracts manual minutes and linked focus time. Logging time alone does not mark the task complete.
6. Add drafts in **Plan** or select eligible missed tasks. Preview scheduling with the optional balancing and splitting controls. Balancing favors days with more open time. Splitting only applies when no whole slot fits and reserves a minimum of 15 minutes per part. A task stays untouched unless all its parts fit. Accept only after reviewing the dates. The existing 15-second Undo applies.
7. During a gap, select **Find a task**. The app considers the available interval, deadlines, priority and recent completion patterns. The review includes recorded overruns, unfinished work, a seven-day comparison and a link to plan the next day. After your configured finish time, the strip changes to **End of day**. It does not interrupt you or move work automatically.
8. Check **Settings → Notifications** for permission and background registration status. Periodic checks are browser-controlled. A successful test notification cannot guarantee exact delivery with Brave closed.

## Reproduce the checks

Use Node 26 with the package lock. From the extracted Scheduler directory run

```sh
npm ci
npm test
BRAVE_PATH="/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" npm run test:browser
```

The browser tests launch disposable profiles, serve the local application on a loopback port and use synthetic schedules. Cloud write failures are simulated. The optional LOCAL_PREVIEW environment variable accepts the path to the separate standalone HTML file for a smoke test. No live account, real phone, production Firebase writes or operating-system wake schedules are used for verification.
