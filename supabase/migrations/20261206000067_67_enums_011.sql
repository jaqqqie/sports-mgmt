-- 67 schedules: enum labels (data-model 011 §1). Alone in its migration: a new label can't be used in the transaction that adds it.
-- The order of the labels equals contracts/api.md's lists (PERMISSION_KEYS, NOTICE_KINDS).
alter type app.permission_key add value 'schedules.read';
alter type app.permission_key add value 'schedules.manage';
alter type app.permission_key add value 'own_team_schedules.read';
alter type app.permission_key add value 'own_team_practices.manage';
alter type app.notice_kind add value 'schedule_event_added';
alter type app.notice_kind add value 'schedule_event_changed';
alter type app.notice_kind add value 'schedule_event_cancelled';
alter type app.notice_kind add value 'schedule_event_removed';
alter type app.notice_kind add value 'staff_schedule_event_added';
alter type app.notice_kind add value 'staff_schedule_event_changed';
alter type app.notice_kind add value 'staff_schedule_event_cancelled';
alter type app.notice_kind add value 'staff_schedule_event_removed';
