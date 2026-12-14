-- 76 registration fees: permission labels (data-model 013 §1). Alone in its migration: a new label can't be used in the
-- transaction that adds it. Order = PERMISSION_KEYS.
alter type app.permission_key add value 'fees.read';
alter type app.permission_key add value 'fees.manage';
