-- 51 office roles for feature 007 (data-model 007 §2): registrar and treasurer as data, and the admin-area MFA rule.
alter table app.permission add constraint permission_admin_area_needs_mfa check (area <> 'admin' or needs_mfa);

select ops.define_role('registrar', 'Registrar', 'Registrars',
  'Sees seasons, divisions and teams. Registrations and eligibility documents come later. Needs the Face ID step.',
  true, 'org', true, null, null, 12::smallint, array['season_setup.read']::app.permission_key[]);
select ops.define_role('treasurer', 'Treasurer', 'Treasurers',
  'Sees seasons, divisions and teams. Payments and reports come later. Needs the Face ID step.',
  true, 'org', true, null, null, 14::smallint, array['season_setup.read']::app.permission_key[]);
