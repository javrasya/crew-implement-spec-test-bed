# Event RSVP Service

An in-memory HTTP service that accepts Event registrations up to a fixed Capacity, queues overflow registrations on a Waitlist, and promotes the earliest Waitlisted RSVP when a Confirmed RSVP is cancelled.

## Language

**Event**:
A scheduled gathering with a trimmed title (3–100 characters), a fixed Capacity (integer 1–1000), and a future `startsAt` timestamp in ISO-8601 format with an explicit timezone (`Z` or `±HH:MM`).
_Avoid_: Meeting, session, activity

**Capacity**:
The maximum number of Confirmed RSVPs an Event can hold at one time.
_Avoid_: Limit, max attendees, seat count

**RSVP**:
An active registration for a specific Event, identified by a unique id and a normalized (trimmed, lowercased) attendee email plus display name (1–80 characters after trimming).
_Avoid_: Booking, ticket, registration, sign-up

**Confirmed RSVP**:
An RSVP that holds one of an Event's Capacity spots (`status: "confirmed"`).
_Avoid_: Accepted RSVP, active attendee, seated guest

**Waitlist**:
The FIFO queue of overflow RSVPs for an Event that is at Capacity, ordered by 1-based `position`.
_Avoid_: Standby list, overflow queue, backlog

**Waitlisted RSVP**:
An RSVP placed on an Event's Waitlist because no spots were left when it was submitted (`status: "waitlisted"` with a 1-based `position`).
_Avoid_: Queued RSVP, pending RSVP, standby

**Promotion**:
The automatic transition of the earliest Waitlisted RSVP (`position: 1`) to a Confirmed RSVP when a Confirmed RSVP is cancelled, shifting the remaining Waitlist positions down by one.
_Avoid_: Upgrade, bump, auto-confirm

**Spots Left**:
The remaining open Capacity on an Event (`capacity - confirmedCount`, always `>= 0`).
_Avoid_: Remaining seats, availability, free slots
