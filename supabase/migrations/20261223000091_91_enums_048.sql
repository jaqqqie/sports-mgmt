-- 91 the coach's emergency page (048): the permission label, alone in its migration (a new label can't be used in the
-- transaction that adds it). Order = PERMISSION_KEYS.
alter type app.permission_key add value 'own_team_emergency.read';
