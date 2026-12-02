-- 24 enums for feature 004 (data-model 004 §2). New types, not `add value`, so migration 25 can use them at once.

create type app.sport          as enum ('tackle_football', 'flag_football', 'cheer');   -- FR-001
create type app.division_basis as enum ('grade', 'age');                                -- FR-007; enum order is the FR-008 sort order
