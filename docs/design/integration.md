# Dayweave integration

## Data and migration

Arrangements stores independent Events in `calendarEvents` and shared RFC 5545 rules in `recurrences`. Legacy course rows remain as migration and import provenance. The month/week UI and outgoing ICS feeds use persisted Events. See `arrangements.md` for periods, precision, stable occurrence ledgers, source imports, export subscriptions and rollback checkpoints.

The 2026-12-09 source candidate (client 0.5.26, server 0.2.20, OpenAPI 2.13.0) uses encrypted business protocol 4 for multiple daily slots and completion events with a slot ID. The documented production release (client 0.5.25, server 0.2.19) uses protocol 3. Both use JSON schema v2. Roll out protocol 4 to the hub first and then to every paired client before resuming business sync. See `sync.md` and `task-system.md`.

Automatic device observations are deliberately outside this JSON: local WAL SQLite stores events and upload/download cursors, and the existing encrypted hub gains a separate `/usage` exchange. AW/Work Review imports are explicit and read-only against the selected external source. The timeline and records-statistics pages project both domains without creating manual records, points or task completion. See `automatic-records.md` for source identity, native permission, backup and rollout boundaries.

One validated v2 JSON file owns tasks/lists/tag colors, timelog and schedule. v1 backups migrate deterministically before validation, including Task IDs and linked `taskId` values. See `task-system.md` for the field inventory, original checkpoint and coordinated upgrade. Legacy Pomodoro fields are read for backup compatibility. Original Clearlist v1 files are accepted by defaulting new fields. Open Timelog backups use the original conflict-aware domain merge. Imports are explicit and read the selected backup. Local deltas apply changed fields and collection rows, and task edits merge independent dates, subtasks and completion events. The timer snapshot is compared atomically. Hub synchronization uses its own three-way merge for changed entities and fields, with domain rules for tasks and timing.

Task `estimatedMinutes` and `actualMinutes` are independently optional/nullable, finite nonnegative minute values; zero and fractional minutes are valid. Omission preserves legacy data and an unrelated PATCH must retain existing values; explicit `null` clears a value. The common new/edit form never fills actual time from records: saved, non-deleted records linked by `taskId` provide a separate read-only cumulative reference, excluding a running timer. Recurring tasks inherit the estimate but start each occurrence with no actual value. Task deltas and synchronization merge these properties as independent fields.

Tasks use `dates` (business date → `null`, one same-day slot ID, or an array of up to 48 distinct same-day slot IDs in protocol 4). The key `∞` accepts only `null`. Synchronization merges independently edited dates by key and same-day slot membership by ID. Completion events preserve their stable IDs and may carry `planGroupId`. Task `difficulty` is manually selected (`easy`/`medium`/`hard`), with `easy` as the migration default for legacy v1 tasks. Repeat rules are keyed by Task ID prefix in shared state. The hub generates tasks ahead of time using Cron and date offsets. See `task-system.md`.

## Timezone

Default Asia/Shanghai for all schedule days, task dates and time-record grouping. Host system timezone stays unchanged. IANA regions and fixed UTC offsets are supported. Course wall clocks resolve using the course/semester timezone and Temporal; stored occurrences use UTC epoch. Device-local secondary labels are display only. Recurring courses use semester start Monday, teaching weeks, weekday, start/end, exceptions. ICS imports expand bounded recurrence while preserving absolute instants.

`schedule.periods` configures the course-grid ruler: 1–30 ordered `{start, end, section}` entries, with `HH:mm` wall clocks and `morning` / `afternoon` / `evening` sections. An individual section may have zero entries, but the whole day cannot be empty. Ends must follow starts; entries must follow time and section order without overlap (adjacent boundaries are allowed). Missing periods in an old schedule receive an independent copy of the default ruler. This is display/editor configuration: changing it never rewrites a course's own `start`/`end` or changes occurrence epoch instants. It participates in the existing schedule transaction, backup and synchronization path. `PATCH /schedule` accepts explicit periods and must preserve them when only another setting is patched; its partial input must not apply the storage default to an omitted field.

`schedule.displayDays` stores the desktop Event week-view preference (`"auto"`, `5`, or `7`). Automatic mode uses `eventDayCount` to check weekend coverage of non-deleted Events in the schedule timezone. Event ends are exclusive, including those at Saturday midnight. Fixed five-day mode hides weekend columns in that view and preserves the data for the month view, API, widgets and calendar feeds. On phones, both Task and Event weeks display five day columns at a time and scroll horizontally through all seven. The Event period ruler stays pinned to the left. This preference uses the same schedule transaction, backup and field-level sync merge. Unrelated API updates and course imports preserve it.

## Widgets

Native RemoteViews, 2x2 and 4x2 variants, :widgetProvider process, miui exposure updates, no WebView dependency. Read committed unified data and calculate next occurrence with java.time. Show current/next class, absolute date, classroom, zone and Chronometer to next boundary, styled as a Material You widget (dynamic color on Android 12+, see platforms.md). Update on writes, boot, clock/timezone change, exposure, periodic and inexact boundary alarm. Android may delay alarms; no exact-alarm permission is required. App pin request is optional; launcher always allows manual add.

## AI API

Authenticated loopback HTTP at 127.0.0.1:49731/api/v1, token discovery api.json, OpenAPI and CLI. ROG can run the app or standalone headless API against its own profile; remote control uses SSH forwarding rather than public unauthenticated listeners. Unified context includes today tasks, active timers, current/next courses and epoch instants. All writes share the same storage queue as UI; If-Match prevents stale writes.

OpenAPI 2.1.0 introduced historical record task links (POST/PATCH, `null` clears and omission preserves), exact `taskId` record filtering and caller-supplied UUID-sequence IDs on task creation. Explicit links validate the latest task inside the existing transaction and accept any existing, non-deleted task, including completed tasks. AI Decision resolves task references before sparse record PATCH or timer configure with If-Match. The task completion endpoint works during a timer, and the completion timestamp records when the request completed the task. See `api.md` and `task-system.md` for the current contract.

## Synchronization

ROG owns an optional encrypted LAN listener at 49732; AI loopback and synchronization share StateService. Read sync.md before changing merge or transport logic. Android sync runs while the app is open; system background freezing is explicitly shown in settings.

## Visual direction

Pixel / Material 3 Expressive is the selected product design as of 2026-12-02 and is merged into main. Shared HCT semantic colors, local fonts/icons, surfaces and motion are specified in material-expressive.md. The five global pages are tasks, records, goals, arrangements and statistics. Records has timeline/timer; goals has ongoing/completed, short titles with separate descriptions, pure-text experience entries and manual archive/restore. Android native widgets retain Pixel Material You system colors and typography. Shared tabs animate on click/swipe, with the same state owner across the phone/desktop breakpoint. See mobile-interface.md and architecture.md.
