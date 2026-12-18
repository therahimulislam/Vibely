# Vibely product roadmap

**In progress** · [Phase 3 privacy and recovery](PHASE-3.md) is available for local testing. Wider release depends on the security review, provider trials, restore rehearsal and load testing.

Previous work includes [Phase 2 group planning](PHASE-2.md), [Phase 1 everyday messaging](PHASE-1.md) and [Phase 0 and the Grove interface](PHASE-0.md).

**Proposal · 17 December 2026** · [Current features](../README.md) · [Engineering review](ENGINEERING-REVIEW.md) · [Interactive concept](preview.html)

**Start with the group that has eighty unread messages and one important change.** A Sunday walk moved from 7 to 8. Someone promised to bring a spare camera. A friend opening Vibely on a slow connection should be able to find the new time, see who changed it and confirm a place in seconds.

The proposed first audience is recurring groups of 4–20 friends, classmates, families and hobby clubs. They already have a reason to invite one another. A single group can try Vibely for its next outing without moving everyone’s personal conversations. This audience is a hypothesis for the pilot.

## Where Vibely could win

| What people expect | What already exists elsewhere | How Vibely should compete |
| --- | --- | --- |
| Private conversations | WhatsApp describes end-to-end encryption for personal messages and calls. Telegram distinguishes synced cloud chats from end-to-end encrypted Secret Chats. [WhatsApp](https://about.fb.com/news/2026/11/whatsapp-events-brings-people-together-beyond-the-group-chat/) · [Telegram](https://telegram.org/faq) | Give people control over contact, presence and devices. Publish the exact protection of each mode. Vibely’s opt-in composer encrypts content on the device. Regular messages remain server-readable. Make reviewed default encryption a flagship release goal. |
| Catching up | WhatsApp offers optional [unread message summaries](https://blog.whatsapp.com/catch-up-on-conversations-with-private-message-summaries). Telegram supports [topics and advanced polls](https://telegram.org/faq). | Show only confirmed changes, unresolved requests and decisions that affect me. Link every item to its source. Keep ordinary banter out of the recap. |
| Planning together | WhatsApp has [events and guest RSVPs](https://about.fb.com/news/2026/11/whatsapp-events-brings-people-together-beyond-the-group-chat/) and [timed polls](https://about.fb.com/news/2026/08/were-upgrading-your-whatsapp-group-chats/). Telegram has [shared checklists](https://telegram.org/blog/checklists-suggested-posts). | Carry one plan from a message or poll through changes, reconfirmations and fallback arrangements. Make it clear when yesterday’s answer is out of date. |
| Calls in a browser | WhatsApp announced [web calling, call history and device transfer](https://about.fb.com/news/2026/07/whatsapp-web-calling-new-features/). Telegram offers [group calls and screen sharing](https://telegram.org/faq). | Compete on recovery. When a call drops, keep the plan, any unanswered question and an optional voice reply together in the same chat. |
| Useful organization | [Slack](https://slack.com/help/articles/27452748828179-Use-lists-in-Slack) can turn messages into list items. [Partiful](https://help.partiful.com/en-us/articles/15525423-using-find-a-time-to-poll-guests-on-date-and-time) lets guests vote on times. | Keep the social experience lightweight. Let friends volunteer and change their minds without creating a project board or maintaining a second calendar. |

These are published capabilities across platforms and rollouts. Availability varies. The proposed advantage is how these interactions work together. No market scan can establish that a feature is absent from every app.

## First experience to build

The [Phase 2 local pilot](PHASE-2.md) implements the group planning flow with fictional accounts. The original concept below remains available for comparison. The pilot study and wider rollout are pending.

Open [preview.html](preview.html) locally. In **Weekend Club**, try **Catch up**, follow an update back to the conversation, and confirm the new time. Switch conversations or try the narrow layout. All people, messages and actions are examples. Reloading clears changes.

### A plan that stays current

1. **Suggest.** Long-press a message or use its keyboard menu and choose **Make a plan**. Prefill only selected text. Set a name, time, time zone and optional meeting point. A poll can suggest a choice. A person confirms it.
2. **Confirm.** The creator posts a compact plan in the conversation. Anyone can choose **Going**, **Maybe** or **Can’t make it**. Keep the current version reachable from the chat header even after hundreds of messages.
3. **Change.** The organizer or designated co-host can revise it. Show the previous and new values, author, time and source. A material change to time or location asks prior attendees to confirm again. Correcting punctuation stays quiet. An old response never silently applies to a new version.
4. **Catch up.** On return, show the changes since the last review, followed by questions explicitly addressed to this person. Every item goes to its original context. Reviewing the list and reading the full chat are separate actions. No model has to read conversations to build this view.
5. **Close.** Cancelled plans cancel pending alerts. Completed plans leave the header. If the source expires, is removed or becomes inaccessible, remove its excerpt and derived reminders. Do not create plans from view-once content. Avoid copying sensitive text into notifications.

**First pilot boundary.** One active plan per group, one organizer, manual edits, versioned responses, a personal reminder and a linked change history. Reuse the group, message menu, poll, reminder and pin patterns. Add co-hosts, questions and call integration after the pilot. In the concept, the second catch-up item illustrates that later question flow.

**Failure handling.** On a simultaneous edit, show the latest version and let the organizer review before saving again. If an offline RSVP is stale, show the new details and ask again. A removed member loses access to the plan and its sources. Opening an invitation shows an audience preview and an explicit join button. Preserve the invitation through sign-in.

## Release sequence

The phases express dependencies. No team size, hosting budget, deadline or active-user baseline was supplied.

| Order | Scope | Evidence needed to continue |
| --- | --- | --- |
| 0 · Trust | Fix cross-chat state, duplicate unread counts, reconnect delivery and revocation. Restrict calling, presence and media visibility. Add block, report and recovery safeguards. Decide the encryption architecture. | Pass the [first release checks](ENGINEERING-REVIEW.md#first-engineering-milestone) with two accounts, two devices and failed connections. |
| 1 · Everyday chat | Simplify the inbox and composer. Add accurate delivery states, accessible controls, usable offline drafts, reliable deep links and a call preflight. Test the plan concept with fictional data in parallel. | A first-time visitor can join, reply, find an earlier message and recover a failed send on a phone and a laptop. No invitation or draft is lost on sign-in. |
| 2 · Small-group pilot | Ship the plan flow behind a group-level feature flag. Start with consenting testers, explicit privacy disclosures and no sensitive content. Test the same task with existing group tools as a control. | Meet the pilot criteria below. Remove distracting controls if everyday messaging slows down. |
| 3 · Wider release | Complete private messaging review and migration, production calling, push controls, backups and restore, abuse operations, performance and multi-server tests. Add the best-performing experiments. | Independent security review, documented protections, restore drill and sustained load test at expected peak plus headroom. No public scale or privacy promises ahead of evidence. |
| 4 · Expansion | Evaluate larger communities, creator channels, integrations and optional paid customization against actual usage and support costs. | Demonstrated repeated use in small groups, affordable media costs and moderation capacity. |

## Feature backlog

The [README](../README.md) lists existing features. This table separates improvements to that foundation from subsequent product bets. Use the pilot to choose which candidates to ship.

| Area | Improve first | Expand after validation |
| --- | --- | --- |
| Identity and invitations | Reliable verification and reset, preserve invitation across login, show group preview, explicit join, profile visibility controls | Passkeys, recovery codes, QR device linking, rotating contact links, multiple accounts |
| Inbox | Bring recent chats above utilities, compact filters, keyboard navigation, persistent drafts and stable scroll | Unified search across permitted chats, saved searches, jump by date, keyboard command menu, bulk archive |
| Messaging | Retry/cancel, offline queue, per-device sync, precise delivery and read states, real mention selection | Formatting, quoting selected text, threads, translations on request, recurring sends, silent delivery |
| Files and voice | Fix GIF fallback, upload retry, previews, voice waveform, playback speed and resume | Chunked transfer, quality controls, annotated images, optional on-device transcripts, link and file collections |
| Calls | Call history, missed-call actions, mic/camera check, device switcher, reconnect and audio fallback | Call links with waiting room, host handover, captions with consent, device transfer, larger rooms after capacity tests |
| Groups | Clear roles, invite expiry and limits, explicit leave and transfer, moderation history, member reporting | Topics, announcement-only channels, guest access with expiry, linked communities, tools for organizers |
| Plans | Current plan, change history, RSVP by revision, source links, private reminder | Alternate times, co-hosts, question tracking, volunteer roles, calendar export and call follow-up |
| Status and personality | Audience preview, exceptions, mute, reduced motion and readable text on media | Shared albums with contributor consent, status replies, custom sticker packs, group artwork and seasonal themes |
| Safety and privacy | Block/report, call permissions, online and read visibility, private media delivery, active session termination, account export/deletion | Verified device changes, encrypted recovery, chat lock, screen-share privacy mode and transparent moderation appeals |
| Web and accessibility | Reliable browser back, offline and reconnect states, touch targets, focus handling, screen reader labels, opt-in push with hidden preview | Regional languages, right-to-left layouts, low-data controls, text size and density, cross-device handoff |
| Operations | Error reporting without content, release tests, capacity and restore drills, admin access controls | Abuse review queue, service status, support tools, per-region latency and cost dashboards |

## 20 ideas worth testing

The first three belong together in the pilot. Treat the rest as experiments. Each should earn its place by solving a problem people encounter repeatedly.

| # | Interaction | What makes it useful |
| --- | --- | --- |
| 1 | **Catch up** | “7 → 8 am, changed by Mira.” Jump to the original message. A member can review a change without marking the conversation read. |
| 2 | **Confirm again** | When the time changes, ask only people whose earlier response is affected. No roll call in the group. |
| 3 | **Follow this plan** | A person can opt into changes for one plan while the rest of the group stays quiet. Show the exception explicitly and let them remove it. |
| 4 | **Rain check** | Agree on a backup plan in advance. The organizer switches to it once, updating the meeting point, reminder and RSVP together. |
| 5 | **What works for everyone?** | Members privately mark hard conflicts and soft preferences. Show compatible times without revealing anyone’s calendar or reason. Suppress revealing small-group breakdowns. |
| 6 | **Take turns** | A recurring group rotates an optional role such as picking a café. Skip privately and rejoin the rotation when ready. |
| 7 | **Can someone bring this?** | Turn a request for two spare chargers into two claimable slots. Close the request as soon as both are covered. |
| 8 | **Back me up** | A second volunteer can offer to cover a task if the first person drops out. Ask before reassigning it. |
| 9 | **Which question is still open?** | The author marks a question as open. One or more replies can settle it. A changed answer reopens only that question. |
| 10 | **Let me know if it changes** | Attach a personal reminder to a decision. Cancel it automatically when resolved, or replace it with a change alert if the decision moves. |
| 11 | **Quick call window** | Two friends privately pick times when a short call is welcome. Reveal only an overlap and let either person initiate. |
| 12 | **Continue by voice** | If a call breaks up, offer a new voice note attached to the unfinished topic. Recording starts only after a deliberate tap. |
| 13 | **Bring a message into a call** | Place a selected photo, poll or plan beside the call controls. Users can point to it together without broadcasting their desktop. Check access for every participant. |
| 14 | **Before we hang up** | Participants propose one takeaway. Only a confirmed line goes back to chat, with its author. No recording or transcript required. |
| 15 | **Reply to a moment** | Select a few seconds in a voice note and reply to that range. The recipient hears that part first, with the original one tap away. |
| 16 | **Save my place across devices** | Resume a voice note or thread at a personal bookmark without changing anyone else’s read receipts. |
| 17 | **Share the essentials** | Members preview a welcome note for a newcomer with the current plan and selected permitted context. Keep the rest of the old history private. |
| 18 | **Ask me later** | Choose a private return time on a request. Optionally tell the sender when to expect a reply without showing availability all day. |
| 19 | **Low-data invitation** | Open a text-only plan with time, address and RSVP before pulling media. Let the person choose which attachments to download. |
| 20 | **Group postcard** | After an outing, members contribute one photo or line to a shared illustrated card. Everyone approves their own contribution and can withdraw it. |

## Design direction

Keep familiar conversation patterns and give Vibely a recognizable personality through the details.

- **Visual identity.** A folded V, deep teal ink, warm paper, mint highlights and a restrained orange for changes. Small illustrated places make plans recognizable at a glance. Use existing Plus Jakarta Sans for headings and Inter for chat text with system fallbacks. Keep the existing Aurora theme available.
- **Inbox.** A compact brand row, search, three filters and real conversations immediately visible. Move the empty folder builder, saved collections and account actions out of the way. Hide logout under account settings. Replace the static “Synced live” label with connection state when action is needed.
- **Conversation.** Keep the header and composer stable. Use a single optional recap, naturally grouped messages and a readable line length. Put GIFs, polls, files and scheduled sending behind one attachment menu. A visible send button and an obvious retry matter more than extra animation.
- **Responsive layout.** Use a roughly 320 px inbox and flexible thread on desktop. Open the review alongside the thread when space allows. On phones use one screen at a time with a predictable back action, a keyboard-safe composer and a sheet for secondary actions.
- **Access.** Target [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/). Use 16 px body text, a 44 px touch target goal, keyboard focus and escape handling, motion preferences, status labels alongside color and high-contrast light and dark themes. Test 320 px width, 200% zoom, long names and mixed scripts.

## Pilot scorecard

These are proposed thresholds. No pilot has run yet. Run the concept study with fictional messages before enabling planning beyond consenting groups. Compare against the current Vibely flow with pins, polls and reminders. Counterbalance the order and change the examples between trials.

| Question | Proposed experiment | Continue if |
| --- | --- | --- |
| Can returning members catch up? | Give 10 people an 80-message conversation with two outdated times. Ask for the current time, who changed it and whether their RSVP counts. | At least 8 answer all three correctly within 15 seconds and the median is faster than the existing flow. |
| Would a group come back? | Pilot with 10 recurring groups for four weeks. Count groups with a second plan and responses from at least two distinct members. | At least 5 groups repeat. Interview groups that stopped. |
| Does the new design get in the way? | Compare time to send an ordinary reply, invitation completion and unwanted alerts with and without the new feature. | Ordinary replies stay within 10% of baseline, joining does not regress and every mute is respected. |
| Can people trust it? | Change time while someone is offline, remove a member and delete a source. | No stale confirmation, unauthorized preview, duplicate reminder or lost acknowledged message in the test suite. |

Collect aggregate counts and durations with consent. Exclude message text, contact graphs, files and exact locations from analytics. If people only need a better pin, ship that smaller improvement and retest.

**Commercial direction.** Make privacy, reliability, accessibility and ordinary group planning available to everyone. Explore paid group art, larger storage allowances and organizer tools only after measuring repeat use and actual costs.
