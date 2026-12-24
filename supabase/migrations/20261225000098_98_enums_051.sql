-- 98 start a league or club (051): enum labels. Alone in its migration: a new label can't be used in the transaction that
-- adds it. The order of the notice labels equals NOTICE_KINDS, the permission's equals PERMISSION_KEYS.
alter type app.permission_key add value 'league_clubs.manage';
alter type app.notice_kind add value 'admin_approved';
alter type app.notice_kind add value 'admin_declined';
