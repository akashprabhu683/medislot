# Physical Database Design Review — 06

Status: Review specification, not SQL.

Scope: waitlist entries and offers, notifications and delivery logs, clinic reminder settings and intervals, doctor and clinic reviews, and audit logs.

The approved ERD identifies these tables and their primary/foreign-key relationships. Additional attributes and lifecycle rules remain to be specified. Proposed constraints must be validated against the final business rules before SQL generation.

## Tables

- appointment_waitlist: id, patient_id, doctor_clinic_service_id.
- waitlist_offers: id, waitlist_entry_id.
- notifications: id, recipient_profile_id, optional appointment_id.
- notification_logs: id, notification_id.
- clinic_reminder_settings: id, clinic_id.
- clinic_reminder_intervals: id, reminder_settings_id.
- doctor_reviews: id, appointment_id, doctor_id.
- clinic_reviews: id, appointment_id, clinic_id.
- audit_logs: id, optional actor_profile_id, optional organization_id, optional clinic_id.

## Integrity proposals

1. Index foreign-key columns used for ownership, tenant scoping, and lookup.
2. Consider one active waitlist entry per patient and service only after preferred-date and time-window requirements are settled.
3. Make waitlist offer acceptance and its associated slot reservation atomic and idempotent. Validate patient, service, offer, and slot consistency.
4. Decide whether an offer can be linked to one reservation ever or one active reservation; do not add a unique constraint until that rule is confirmed.
5. Enforce one reminder-settings row per clinic with a unique clinic_id. Define interval units before constraining interval values.
6. Enforce at most one doctor review and one clinic review per appointment using unique appointment_id constraints, consistent with the ERD. Verify the reviewed doctor/clinic against the appointment's service.
7. Set notification recipients and audit actors from trusted identity context, not arbitrary client input.
8. Keep notification delivery attempts and audit events append-oriented. Define retention and correction procedures.
9. If audit_logs contains both organization_id and clinic_id, validate that the clinic belongs to that organization.
10. Reminder workers must re-check appointment state and use the clinic timezone immediately before sending.

## Deferred attributes

Waitlist dates, time preferences, priority, status and expiry; offer slot, status, expiry and token; notification category, content, channel, read state and deduplication key; provider attempt details; reminder interval units and quiet hours; review rating, text and moderation; audit event type, entity reference, timestamp, correlation and retention metadata.

## Required tests

- Waitlist and notification ownership isolation.
- Expired or mismatched offers cannot be accepted.
- Concurrent offer acceptance cannot create duplicate active reservations.
- Notification retries do not duplicate logical notifications.
- Cancelled or rescheduled appointments do not receive stale reminders.
- Reminder calculations use clinic-local time.
- Reviews cannot be submitted for another patient's appointment or an unrelated doctor/clinic.
- Duplicate reviews per appointment are rejected.
- Audit actor identity and tenant scope are validated.
- Ordinary roles cannot rewrite historical audit events.

## Outcome

The remaining workflow tables from the ERD are documented at relationship level. Column details not present in the ERD remain deferred. This document does not generate migration SQL.