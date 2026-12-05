-- 61 enum labels for feature 009, registration (data-model 009 §1). Alone: a new enum label can't be used in the
-- transaction that adds it, so migration 62 is the first to use them. No new consent_purpose (the notice kinds fall to
-- guardian_notices) and no new role_scope.
alter type app.permission_key add value 'registrations.read';
alter type app.permission_key add value 'registrations.manage';
alter type app.notice_kind add value 'registration_made';
alter type app.notice_kind add value 'registration_withdrawn';
alter type app.notice_kind add value 'registration_placed';
alter type app.notice_kind add value 'registration_moved';
alter type app.notice_kind add value 'registration_removed';
