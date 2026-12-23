-- 95 places and waitlist (050): enum labels. Alone in its migration: a new label can't be used in the transaction that adds it.
-- The order of the labels equals NOTICE_KINDS.
alter type app.notice_kind add value 'waitlist_joined';
alter type app.notice_kind add value 'waitlist_left';
alter type app.notice_kind add value 'place_offered';
alter type app.notice_kind add value 'place_offer_taken_back';
alter type app.notice_kind add value 'waitlist_removed';
