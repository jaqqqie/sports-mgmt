-- 58 enum labels for feature 008b, league admin (data-model 008b §1). Alone: a new enum label can't be used in the
-- transaction that adds it, so migration 59 is the first to use them. No new notice_kind or consent_purpose (FR-014).
alter type app.role_scope add value 'league';
alter type app.permission_key add value 'league.read';
alter type app.permission_key add value 'league_admins.read';
alter type app.permission_key add value 'league_activity.read';
