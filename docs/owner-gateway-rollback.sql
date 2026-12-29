-- Only for an unused diagnostic after disabling it on all deployments.
-- A single atomic statement. Never remove a claim, including an ambiguous attempt.
do $rollback$
begin
  perform set_config('lock_timeout','3s',true);
  lock table public.owner_gateway_check in access exclusive mode;
  if exists (select from public.owner_gateway_check) then
    raise exception 'STOP. Diagnostic already claimed. Retain the record and reconcile.';
  end if;
  drop table public.owner_gateway_check restrict;
end
$rollback$;
