# Phase 2 · Group planning and Smart Catch Up

**18 December 2026 · Local pilot implementation**

[Setup](../README.md) · [Pilot scorecard](ROADMAP.md#pilot-scorecard) · [Everyday messaging](PHASE-1.md)

## Try Weekend Club

Run `npm run demo` after installing dependencies. Open [Vibely](http://127.0.0.1:5180) as `riya@example.com` and sign into another browser profile as `mira@example.com`. Both passwords are `local-fixture`. The local demo resets when stopped.

1. As Riya, select **Catch up** beside Weekend Club in the inbox. Compare the old and new start times. Open **Source** on the time change to see Mira’s message in context. Return with the arrow.
2. Select **Mark changes reviewed**. The message remains unread. The camera question stays on the list until you reply directly in chat, choose **Done**, or it falls outside the review window.
3. Choose **Going** to confirm the new time. Open **Plan** to see responses, follow changes and set a personal reminder.
4. As Mira, open the plan from the conversation header and change the meeting point. Check that Riya’s previous answer moves out of the current count and the old reminder is cleared. Try a punctuation correction as well.
5. In **Decisions**, review the meeting point. As the decision author or group admin, reopen it, resolve it with new wording and compare versions in **History**.
6. As Mira, complete the plan. Long-press or right-click a permanent message, or focus **Planning actions** with the keyboard. Choose **Make a plan**. Only selected text is prefilled. A poll choice can fill the form, and the organizer confirms before posting.

![Reviewing a changed time, decision and direct question from the inbox](screens/catch-up.png)

[Desktop conversation](screens/weekend-club.png) · [Phone in dark mode](screens/mobile-dark.png) · [Organizer controls](screens/group-plan.png)

## What the group controls

Planning starts off in other groups. A group admin can use **Conversation options → Enable planning** after members consent. **Planning settings** turns it off again, hides the history and clears reminders and follows. Re-enabling restores the shared records.

- Each group has one active plan and one organizer. Members can respond **Going**, **Maybe** or **Can’t make it**. Only the organizer edits and closes the plan. If they are removed, a group admin can close it. Group posting restrictions apply to publishing plans and decisions.
- Times use the chosen time zone. The editor checks daylight saving transitions and offers both instants for a repeated local hour. When the time, time zone or meeting point changes, earlier responses no longer count. Minor punctuation corrections stay in history and leave the response version alone.
- **Follow this plan** gives private in-app change alerts. **Remind me** schedules one alert for 10, 30 or 60 minutes or one day before the start. These controls are independent. Alerts respect chat mutes, use generic text and require an online session. Delivery is best effort. The worker checks once per minute in the server and every 30 seconds in the demo.
- Smart Catch Up uses recorded changes since your last private review. It checks up to 20 recent visible text questions mentioning your username within seven days and excludes questions with a visible direct reply from you. It does not infer agreements or send chat content to an AI provider. **Done** only clears your own question. Reviewing changes never acknowledges an RSVP.
- Decisions are human-entered outcomes. Members can link a poll or message, and the author or an admin can revise or reopen the outcome. The pilot retains up to 50 decisions and 120 recent group changes. Older history can roll off.

## Privacy and implementation

Use fictional or non-sensitive data with informed testers. **Vibely’s server can read chat and planning data.** New group members can see shared planning records. Plan details, responses and published decisions are group-visible. These records have their own lifetime even when the original message is deleted. View-once and expiring messages cannot be linked. The service stores message references and checks source visibility again before showing context or dispatching a reminder. Removing a member clears their response, review state, follows and reminders.

The authenticated `/api/planning/:id` endpoint reads a viewer-specific snapshot and applies named actions. A hidden field on the group document keeps private state out of ordinary chat queries. Conditional writes protect plan edits, attendance versions and reminder claims. Concurrent writes retry against the latest snapshot. A stale edit requires review. Offline responses are never queued for automatic replay. Socket events carry group identifiers and prompt an authorized refresh.

## Verification and remaining work

Run `npm run verify`. Stop the demo to free ports 5179 and 5180, then run `npm run test:browser` with Playwright Chromium or `PLAYWRIGHT_CHANNEL=chrome npm run test:browser` with local Chrome.

Client tests cover response counts and clock transitions. API tests cover permissions, simultaneous responses, stale versions, source removal, questions, private reviews, decision changes and concurrent reminder workers. Browser tests cover two accounts, group opt-in, phone widths, keyboard access, offline recovery, muted alerts and conflicting edits.

The [pilot scorecard](ROADMAP.md#pilot-scorecard) still needs consenting participants, timing comparisons with the existing poll and pin flow, and four weeks of repeat-use observations. The embedded history and single-server socket delivery target small groups. Test larger workloads, cross-server notification delivery, recovery and privacy controls before a wider release.
