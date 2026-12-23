-- 88 sign-up questions (047): permission labels, alone in their migration (a new label can't be used in the transaction
-- that adds it). Order = PERMISSION_KEYS. The item type is new, so migration 89 can use it at once.
alter type app.permission_key add value 'registration_details.read';
alter type app.permission_key add value 'guardian_restrictions.manage';

-- Order = SIGNUP_ITEMS: the three always asked, then the switches.
create type app.signup_item as enum (
  'address', 'contact_1', 'health',
  'second_guardian', 'contact_2', 'school', 'doctor', 'insurance',
  'jersey', 'pants', 'helmet', 'height_weight', 'tshirt', 'shorts',
  'tackle', 'jersey_numbers', 'volunteer', 'siblings');
