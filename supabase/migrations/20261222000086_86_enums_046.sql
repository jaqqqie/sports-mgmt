-- 86 find a club (046): permission labels. Alone in its migration: a new label can't be used in the transaction that
-- adds it. Order = PERMISSION_KEYS.
alter type app.permission_key add value 'listing.manage';
alter type app.permission_key add value 'league_listing.manage';
