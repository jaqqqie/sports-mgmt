-- 64 rosters: enum labels (data-model 010 §1). Alone in its migration: a new label can't be used in the transaction that adds it.
alter type app.permission_key add value 'rosters.manage';
alter type app.permission_key add value 'own_team_rosters.read';
alter type app.notice_kind add value 'registration_team_put_on';
alter type app.notice_kind add value 'registration_team_moved';
alter type app.notice_kind add value 'registration_team_taken_off';
