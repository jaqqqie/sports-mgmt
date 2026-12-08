-- 70 team chat: enum labels (data-model 012 §1). Alone in its migration: a new label can't be used in the transaction that adds it.
-- The order of the labels equals contracts/api.md's lists (PERMISSION_KEYS, NOTICE_KINDS, the push statuses).
alter type app.permission_key add value 'team_chats.read';
alter type app.permission_key add value 'team_chats.moderate';
alter type app.permission_key add value 'chat_reports.manage';
alter type app.permission_key add value 'own_team_chat.participate';
alter type app.permission_key add value 'own_team_chat.moderate';
alter type app.notice_kind add value 'admin_chat_post_reported';
alter type app.notice_kind add value 'chat_report_closed';
alter type app.notice_kind add value 'staff_chat_report_closed';
alter type app.notice_kind add value 'admin_chat_report_closed';
alter type app.push_status add value 'skipped_chat_rule';
