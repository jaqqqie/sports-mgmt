-- 81 clear a password set before the address was proven (025, spike S1, research R2).
-- An invite is tied to the signed-in email, which is only safe while someone who can read that mailbox proved it.
-- A stranger can sign up with a password for an address that has no account yet; the owner then receives a
-- "Your sign-in code" email, and any way of confirming the address (the code, or the app link in the same email)
-- left the stranger's password valid. So at the moment the address is first proven (email_confirmed_at goes from
-- null to a value) the stored password is thrown away: a password set before the proof never works.
-- An address already confirmed is untouched (admin-set passwords, e2e personas, email change keep working).
-- Kept tiny and unable to raise: a failing trigger on auth.users would block sign-ins. Nothing is granted to clients.
create function app.clear_unproven_password() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    new.encrypted_password := '';
  end if;
  return new;
end $$;

revoke all on function app.clear_unproven_password() from public, anon, authenticated, service_role, api_service;

create trigger clear_unproven_password before update on auth.users
for each row execute function app.clear_unproven_password();
