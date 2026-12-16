# Studying with Friends

The **Study together** section at the top of **Friends** provides three ways to study alongside friends in both the web and desktop apps:

- **Open desk:** open a room for all accepted friends or specific invitees. Everyone runs their own independent timer. Desks close automatically after 12 hours or when the host ends them.
- **Focus round:** run a shared server-timed focus countdown followed by a break. Late joiners see the exact remaining time, and the shared clock never starts, pauses, or stops your personal timer.
- **Scheduled session:** plan a group session up to 90 days ahead and invite friends. Accepting before the start time creates a personal canonical study plan visible in Calendar, Study timer, and Folio, using your normal reminder settings.

## Inside a Session

Each room shows current participants, pending invitations, a private task field to start a new personal timer, and controls to join, leave, or end the room. **Study timer** displays a compact shared clock with a link back to Friends. If you already have a personal timer running, it always takes precedence over launching a planned session.

Below **Study together**, the rest of the Friends page holds requests, the study-time leaderboard, cheers, groups, and upcoming exams, with friend addition and profile/sharing controls in dialogs.

## Cancellations and Personal Plans

Invitations can be declined or withdrawn at any time. Leaving a room cancels an untouched personal plan created from that invite. If the host cancels the session, untouched plans are cancelled for all participants. Running and completed study sessions are never modified or cancelled. Plan cancellations emit standard canonical-session feed events so sync identifiers remain consistent across devices and Folio.

## Privacy, Blocking, and Access Control

- Access is enforced through authenticated RPCs in `supabase/migrations/0043_friend_study_sessions.sql`, with row-level security enabled and no direct client table grants.
- Blocking is handled by `supabase/migrations/0044_friend_blocks.sql`, which also enables friend requests by default for new profiles while keeping existing friendships and sharing preferences unchanged.
- Only the host can invite participants or end a room, and invitees must be accepted friends of the host.
- Joining a room shares display names and attendance only, never your personal subjects, tasks, or exam records.
- Invitation alerts follow your existing Friends notification toggle and quiet hours.

## Limits and Timing

- Up to 20 active or upcoming hosted sessions per user
- Up to 32 invited friends per session
- 100-session visible window
- Presence refreshes every 10 seconds while the app is open

Shared clocks tick locally using Focal's server-clock estimate, while personal timer controls and alerts remain independent even when a shared break begins. Desktop layouts place session details and participants side by side; narrow screens stack participants underneath. Status indicators always include text labels, controls preserve keyboard focus, and live countdowns stay outside ARIA live regions.
