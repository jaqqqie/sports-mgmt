#!/usr/bin/env bash
# Static checks over SQL migration files (plan §Project Structure). Fast, no database needed.
#   scripts/checks/sql-static.sh FILE.sql...
# Fails (exit 1) when, across the given files:
#   1. a CREATE TABLE has no matching ALTER TABLE ... ENABLE ROW LEVEL SECURITY;
#   2. a GRANT gives INSERT/UPDATE/DELETE/TRUNCATE/ALL to anon, authenticated or service_role;
#   3. a SECURITY DEFINER function lacks SET search_path = '';
#   4. a CREATE VIEW lacks security_invoker = true.
# This is a text check, a first line of defence; pgTAP catalog tests (010_catalog_guards.sql) are the
# authoritative ones. With no files it passes (no migrations yet).
set -euo pipefail

if [[ $# -eq 0 ]]; then
  exit 0
fi
for f in "$@"; do
  [[ -f "$f" ]] || { echo "sql-static: no such file: $f" >&2; exit 2; }
done

exec perl -e '
use strict; use warnings;
my $failed = 0;
my (%tables, %rls);   # across ALL given files: RLS may be enabled in a later migration (data-model §8: 08_rls)
sub fail { my ($file, $msg) = @_; print STDERR "sql-static: $file: $msg\n"; $failed = 1; }
sub norm_name { my $n = lc shift; $n =~ s/"//g; $n =~ s/\s+//g; return $n; }

for my $file (@ARGV) {
  open(my $fh, "<", $file) or die "cannot open $file: $!";
  local $/; my $sql = <$fh>; close $fh;

  # Drop comments, lowercase, collapse whitespace.
  $sql =~ s{/\*.*?\*/}{ }gs;
  $sql =~ s{--[^\n]*}{ }g;
  $sql = lc $sql;
  $sql =~ s/\s+/ /g;

  # SECURITY DEFINER: split the file into CREATE FUNCTION statements (body kept), then look at the
  # attributes before the body and after it.
  while ($sql =~ /create (?:or replace )?function ([\w".]+) ?\(/g) {
    my $name = $1;
    my $start = pos($sql);
    my $stmt = substr($sql, $start);
    # The statement ends at the first semicolon that is outside a dollar-quoted body.
    my $out = ""; my $rest = $stmt;
    while ($rest =~ /^(.*?)(?:(\$\w*\$)(.*?)\2|;)/s) {
      my ($pre, $tag, $body) = ($1, $2, $3);
      if (defined $tag) { $out .= $pre . " BODY "; $rest = substr($rest, length($pre) + length($tag) * 2 + length($body)); }
      else { $out .= $pre; last; }
    }
    next unless $out =~ /security definer/;
    unless ($out =~ /set search_path ?(?:=|to) ?(?:\x27\x27|"")/) {
      fail($file, "SECURITY DEFINER function $name must have SET search_path = \x27\x27");
    }
  }

  # Remove dollar-quoted bodies so statement splitting is safe.
  my $flat = $sql;
  $flat =~ s/(\$\w*\$).*?\1/ BODY /g;
  my @stmts = split /;/, $flat;

  for my $s (@stmts) {
    $s =~ s/^\s+|\s+$//g;
    if ($s =~ /^create (?:unlogged )?table (?:if not exists )?([\w".]+)/) {
      $tables{norm_name($1)} = $file;
    } elsif ($s =~ /^alter table (?:only )?(?:if exists )?([\w".]+) .*enable row level security/) {
      $rls{norm_name($1)} = 1;
    } elsif ($s =~ /^create (?:or replace )?(?:temp(?:orary)? |recursive )*view ([\w".]+)/) {
      my $v = $1;
      fail($file, "view $v must be created WITH (security_invoker = true)")
        unless $s =~ /security_invoker ?= ?(?:true|on|1|\x27true\x27|\x27on\x27)/;
    }
    if ($s =~ /\bgrant\b/ && $s =~ /\b(?:insert|update|delete|truncate|all)\b/
        && $s =~ /\bto\b.*\b(?:anon|authenticated|service_role)\b/ && $s !~ /^revoke/) {
      fail($file, "DML grant to anon/authenticated/service_role: " . substr($s, 0, 100));
    }
  }
}
for my $t (sort keys %tables) {
  fail($tables{$t}, "table $t has no ALTER TABLE ... ENABLE ROW LEVEL SECURITY in any migration") unless $rls{$t};
}
exit $failed;
' -- "$@"
