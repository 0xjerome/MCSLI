-- MCSLI Learning Platform – 20261228100100: REGISTRAR (Admissions & Finance)
-- Re-runnable. Requires 20261228100000_registrar_enum.sql to have been committed first.
--
-- REGISTRAR handles day-to-day admissions and payments:
--   review cohort applications, view students and enrollments, confirm or reject
--   payments (including uploaded proof), handle support tickets, see a dashboard.
-- ADMIN and SUPER_ADMIN keep every right they already have.
-- REGISTRAR cannot manage staff or roles, edit settings, courses, content or
-- cohort configuration, read the audit log, run AI training, issue certificates
-- or exams, import data, or verify identity documents.

-- ---------------------------------------------------------------------------
-- 1. Role helpers (active account + optional staff MFA, same as is_admin)
-- ---------------------------------------------------------------------------
create or replace function public.is_registrar() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select role = 'REGISTRAR' and account_status = 'active'
    from public.profiles where id = auth.uid()
  ), false) and public.staff_mfa_satisfied();
$$;

-- Admins keep full access; registrars share the admissions and finance slice.
create or replace function public.is_admissions_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or public.is_registrar();
$$;

-- Read access to an enrollment: existing managers, plus registrars (view only).
create or replace function public.can_view_enrollment(p_enrollment_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_manage_enrollment(p_enrollment_id) or public.is_registrar();
$$;

-- Support tickets: admins, assigned trainers, and registrars.
create or replace function public.can_handle_ticket(p_ticket_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or public.is_registrar()
      or (public.is_staff() and exists (
        select 1 from public.support_tickets t where t.id = p_ticket_id and t.assigned_to = auth.uid()
      ));
$$;

revoke execute on function public.is_registrar() from public, anon;
revoke execute on function public.is_admissions_staff() from public, anon;
revoke execute on function public.can_view_enrollment(uuid) from public, anon;
grant execute on function public.is_registrar() to authenticated, service_role;
grant execute on function public.is_admissions_staff() to authenticated, service_role;
grant execute on function public.can_view_enrollment(uuid) to authenticated, service_role;
grant execute on function public.can_handle_ticket(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Read policies for the admissions / finance screens
-- ---------------------------------------------------------------------------
drop policy if exists profiles_select_registrar on public.profiles;
create policy profiles_select_registrar on public.profiles for select to authenticated
  using (public.is_registrar());

drop policy if exists courses_select_registrar on public.courses;
create policy courses_select_registrar on public.courses for select to authenticated
  using (public.is_registrar());

drop policy if exists course_months_select_registrar on public.course_months;
create policy course_months_select_registrar on public.course_months for select to authenticated
  using (public.is_registrar());

drop policy if exists enrollments_select_registrar on public.enrollments;
create policy enrollments_select_registrar on public.enrollments for select to authenticated
  using (public.is_registrar());

drop policy if exists payments_select_registrar on public.payments;
create policy payments_select_registrar on public.payments for select to authenticated
  using (public.is_registrar());

drop policy if exists payment_methods_select_registrar on public.payment_methods;
create policy payment_methods_select_registrar on public.payment_methods for select to authenticated
  using (public.is_registrar());

drop policy if exists assessments_select_registrar on public.assessments;
create policy assessments_select_registrar on public.assessments for select to authenticated
  using (public.is_registrar());

drop policy if exists assessment_attempts_select_registrar on public.assessment_attempts;
create policy assessment_attempts_select_registrar on public.assessment_attempts for select to authenticated
  using (public.is_registrar());

drop policy if exists quizzes_select_registrar on public.quizzes;
create policy quizzes_select_registrar on public.quizzes for select to authenticated
  using (public.is_registrar());

drop policy if exists quiz_attempts_select_registrar on public.quiz_attempts;
create policy quiz_attempts_select_registrar on public.quiz_attempts for select to authenticated
  using (public.is_registrar());

drop policy if exists month_overrides_select_registrar on public.month_overrides;
create policy month_overrides_select_registrar on public.month_overrides for select to authenticated
  using (public.is_registrar());

drop policy if exists lesson_progress_select_registrar on public.lesson_progress;
create policy lesson_progress_select_registrar on public.lesson_progress for select to authenticated
  using (public.is_registrar());

drop policy if exists contact_messages_select_registrar on public.contact_messages;
create policy contact_messages_select_registrar on public.contact_messages for select to authenticated
  using (public.is_registrar());

drop policy if exists contact_messages_update_registrar on public.contact_messages;
create policy contact_messages_update_registrar on public.contact_messages for update to authenticated
  using (public.is_registrar()) with check (public.is_registrar());

drop policy if exists cohort_applications_select_registrar on public.cohort_applications;
create policy cohort_applications_select_registrar on public.cohort_applications for select to authenticated
  using (public.is_registrar());

drop policy if exists cohort_application_events_select_registrar on public.cohort_application_events;
create policy cohort_application_events_select_registrar on public.cohort_application_events for select to authenticated
  using (public.is_registrar());

drop policy if exists staff_invitations_select on public.staff_invitations;
create policy staff_invitations_select on public.staff_invitations for select
  using (public.is_super_admin() or (public.is_admin() and role in ('TRAINER', 'REGISTRAR')));

-- Payment proof files: owner or admissions staff (admins already included).
drop policy if exists mcsli_proof_select on storage.objects;
create policy mcsli_proof_select on storage.objects for select to authenticated
  using (bucket_id = 'payment-proofs' and (public.storage_path_owner(name) or public.is_admissions_staff()));

-- ---------------------------------------------------------------------------
-- 3. Invitations may now name REGISTRAR. Only ADMIN / SUPER_ADMIN can grant it.
-- ---------------------------------------------------------------------------
alter table public.staff_invitations drop constraint if exists staff_invitations_role_check;
alter table public.staff_invitations
  add constraint staff_invitations_role_check check (role in ('ADMIN', 'TRAINER', 'REGISTRAR'));

create or replace function public.create_staff_invitation(p_email text, p_full_name text, p_role public.user_role, p_valid_days int default 1)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_email text := lower(trim(coalesce(p_email, ''))); v_token text; v_id uuid; v_existing record; v_days int := coalesce(p_valid_days, 1);
begin
  if not public.is_admin() then raise exception 'not authorised' using errcode = '42501'; end if;
  if p_role not in ('ADMIN', 'TRAINER', 'REGISTRAR') then raise exception 'invitations are for ADMIN, TRAINER or REGISTRAR roles only' using errcode = '22023'; end if;
  if p_role = 'ADMIN' and not public.is_super_admin() then raise exception 'only a super admin can invite administrators' using errcode = '42501'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid e-mail address' using errcode = '22023'; end if;
  if p_full_name is null or length(trim(p_full_name)) < 2 then raise exception 'name is required' using errcode = '22023'; end if;
  if v_days not between 1 and 14 then raise exception 'validity must be 1–14 days' using errcode = '22023'; end if;
  select id, role into v_existing from public.profiles where lower(email) = v_email;
  if v_existing.id is not null and v_existing.role in ('ADMIN', 'SUPER_ADMIN') then
    raise exception 'this person already has an administrator account' using errcode = '23505';
  end if;
  if v_existing.id is not null and v_existing.role = p_role then
    raise exception 'this person already has that role' using errcode = '23505';
  end if;
  if exists (select 1 from public.staff_invitations where lower(email) = v_email and created_at > now() - interval '60 seconds') then
    raise exception 'An invitation was sent to this address less than a minute ago. Wait a minute, then try again.' using errcode = 'P0001';
  end if;
  update public.staff_invitations set status = 'cancelled', cancelled_by = auth.uid(), cancelled_at = now()
  where lower(email) = v_email and status = 'pending';
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.staff_invitations (email, full_name, role, token_hash, invited_by, expires_at)
  values (v_email, trim(p_full_name), p_role, public.fn_hash_token(v_token), auth.uid(), now() + make_interval(days => v_days))
  returning id into v_id;
  perform public.fn_audit('staff_invitation.created', 'staff_invitation', v_id::text, v_existing.id,
    jsonb_build_object('role', p_role, 'email_domain', split_part(v_email, '@', 2), 'expires_days', v_days));
  return jsonb_build_object('invitation_id', v_id, 'token', v_token, 'email', v_email, 'role', p_role, 'existing_account', v_existing.id is not null);
end $$;

create or replace function public.cancel_staff_invitation(p_invitation_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare i record;
begin
  if not public.is_admin() then raise exception 'not authorised' using errcode = '42501'; end if;
  select * into i from public.staff_invitations where id = p_invitation_id for update;
  if i.id is null then raise exception 'invitation not found' using errcode = 'P0002'; end if;
  if i.role = 'ADMIN' and not public.is_super_admin() then raise exception 'only a super admin can cancel administrator invitations' using errcode = '42501'; end if;
  if i.status <> 'pending' then raise exception 'only pending invitations can be cancelled' using errcode = 'P0001'; end if;
  update public.staff_invitations set status = 'cancelled', cancelled_by = auth.uid(), cancelled_at = now() where id = i.id;
  perform public.fn_audit('staff_invitation.cancelled', 'staff_invitation', i.id::text, null, jsonb_build_object('role', i.role));
end $$;

create or replace function public.list_staff_invitations()
returns setof public.staff_invitations language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not authorised' using errcode = '42501'; end if;
  perform public.expire_staff_invitations();
  return query select * from public.staff_invitations i
    where public.is_super_admin() or i.role in ('TRAINER', 'REGISTRAR')
    order by i.created_at desc limit 200;
end $$;

create or replace function public.accept_staff_invitation(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i record; v_uid uuid := auth.uid(); v_email text; v_confirmed timestamptz; v_prev public.user_role;
begin
  if v_uid is null then raise exception 'sign in with the invited e-mail address first' using errcode = '42501'; end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid', 'message', 'This invitation link is not valid.');
  end if;
  perform public.expire_staff_invitations();
  select * into i from public.staff_invitations where token_hash = public.fn_hash_token(p_token) for update;
  if i.id is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid', 'message', 'This invitation link is not valid.');
  end if;
  if i.status = 'accepted' then return jsonb_build_object('ok', false, 'reason', 'used', 'message', 'This invitation has already been used.'); end if;
  if i.status = 'cancelled' then return jsonb_build_object('ok', false, 'reason', 'cancelled', 'message', 'This invitation was cancelled. Ask MCSLI for a new one.'); end if;
  if i.status = 'expired' then return jsonb_build_object('ok', false, 'reason', 'expired', 'message', 'This invitation has expired. Ask MCSLI for a new one.'); end if;
  select lower(email), email_confirmed_at into v_email, v_confirmed from auth.users where id = v_uid;
  if v_email is distinct from lower(i.email) then
    perform public.fn_audit('staff_invitation.rejected_wrong_account', 'staff_invitation', i.id::text, v_uid, jsonb_build_object('role', i.role));
    return jsonb_build_object('ok', false, 'reason', 'wrong_account', 'message', 'This invitation was sent to a different e-mail address. Sign in with the invited address.');
  end if;
  if v_confirmed is null then
    return jsonb_build_object('ok', false, 'reason', 'unconfirmed', 'message', 'Confirm your e-mail address first.');
  end if;
  if exists (select 1 from public.profiles where id = v_uid and account_status <> 'active') then
    return jsonb_build_object('ok', false, 'reason', 'suspended', 'message', 'This account is suspended. Contact MCSLI.');
  end if;
  select role into v_prev from public.profiles where id = v_uid;
  if v_prev = 'SUPER_ADMIN' or (v_prev = 'ADMIN' and i.role in ('TRAINER', 'REGISTRAR')) then
    return jsonb_build_object('ok', false, 'reason', 'higher_role', 'message', 'Your account already has a higher role.');
  end if;
  update public.staff_invitations set status = 'accepted', accepted_by = v_uid, accepted_at = now() where id = i.id;
  update public.profiles set role = i.role, full_name = coalesce(nullif(trim(full_name), ''), i.full_name) where id = v_uid;
  perform public.fn_audit('staff_invitation.accepted', 'staff_invitation', i.id::text, v_uid, jsonb_build_object('role', i.role, 'invited_by', i.invited_by));
  perform public.fn_audit(
    case i.role when 'ADMIN' then 'staff.admin_created' when 'REGISTRAR' then 'staff.registrar_created' else 'staff.trainer_created' end,
    'profile', v_uid::text, v_uid,
    jsonb_build_object('from', v_prev, 'to', i.role, 'invitation_id', i.id, 'invited_by', i.invited_by));
  return jsonb_build_object('ok', true, 'role', i.role);
end $$;

-- ---------------------------------------------------------------------------
-- 4. Role assignment: ADMIN may grant REGISTRAR; only SUPER_ADMIN grants ADMIN.
-- ---------------------------------------------------------------------------
create or replace function public.tg_protect_profile() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_actor public.user_role := public.current_user_role();
  v_invited boolean := false;
begin
  if auth.uid() is null then
    return new;
  end if;
  if new.id is distinct from old.id then
    raise exception 'not authorised' using errcode = '42501';
  end if;
  if new.role is distinct from old.role then
    select exists (
      select 1 from public.staff_invitations si
      where si.accepted_by = new.id and si.accepted_by = auth.uid() and si.status = 'accepted'
        and si.role = new.role and si.accepted_at = now()
    ) into v_invited;
    if v_invited then
      null;
    else
      if v_actor is null or not public.is_admin() then
        raise exception 'not authorised to change role' using errcode = '42501';
      end if;
      if v_actor = 'SUPER_ADMIN' then
        null;
      elsif v_actor = 'ADMIN' and new.role in ('STUDENT', 'TRAINER', 'REGISTRAR') and old.role in ('STUDENT', 'TRAINER', 'REGISTRAR') then
        null;
      else
        raise exception 'not authorised to change role' using errcode = '42501';
      end if;
      perform public.fn_audit('profile.role_changed', 'profile', new.id::text, new.id, jsonb_build_object('from', old.role, 'to', new.role));
    end if;
  end if;
  if new.account_status is distinct from old.account_status then
    if not public.is_admin() or (old.role in ('ADMIN', 'SUPER_ADMIN') and not public.is_super_admin()) then
      raise exception 'not authorised to change account status' using errcode = '42501';
    end if;
  end if;
  if new.email is distinct from old.email and not public.is_admin() then
    new.email := old.email;
  end if;
  if new.nationality is distinct from old.nationality and not public.is_admin()
     and exists (select 1 from public.enrollments where user_id = old.id) then
    raise exception 'nationality cannot be changed after enrollment; contact support' using errcode = '42501';
  end if;
  if new.nationality is distinct from old.nationality then
    perform public.fn_audit('profile.nationality_changed', 'profile', new.id::text, new.id, jsonb_build_object('from', old.nationality, 'to', new.nationality));
  end if;
  return new;
end $$;

create or replace function public.admin_set_user_role(p_user_id uuid, p_role public.user_role)
returns void language plpgsql security definer set search_path = public as $$
declare v_actor public.user_role := public.current_user_role();
begin
  if not public.is_admin() then raise exception 'not authorised' using errcode = '42501'; end if;
  if v_actor = 'ADMIN' and p_role in ('ADMIN', 'SUPER_ADMIN') then raise exception 'only a super admin can grant admin roles' using errcode = '42501'; end if;
  if v_actor = 'ADMIN' and exists (select 1 from public.profiles where id = p_user_id and role in ('ADMIN', 'SUPER_ADMIN')) then
    raise exception 'only a super admin can change an admin' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() then raise exception 'you cannot change your own role' using errcode = '42501'; end if;
  if p_role <> 'SUPER_ADMIN' and exists (select 1 from public.profiles where id = p_user_id and role = 'SUPER_ADMIN')
     and (select count(*) from public.profiles where role = 'SUPER_ADMIN' and account_status = 'active') <= 1 then
    raise exception 'the last super admin cannot be demoted' using errcode = '42501';
  end if;
  update public.profiles set role = p_role where id = p_user_id;
end $$;

create or replace function public.admin_set_account_status(p_user_id uuid, p_status public.account_status, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_role public.user_role;
begin
  if not public.is_admin() then raise exception 'not authorised' using errcode = '42501'; end if;
  if p_user_id = auth.uid() then raise exception 'you cannot suspend yourself' using errcode = '42501'; end if;
  select role into v_role from public.profiles where id = p_user_id;
  if v_role is null then raise exception 'account not found' using errcode = 'P0002'; end if;
  if not public.is_super_admin() and v_role in ('ADMIN', 'SUPER_ADMIN') then
    raise exception 'only a super admin can suspend an admin' using errcode = '42501';
  end if;
  update public.profiles set account_status = p_status where id = p_user_id;
  perform public.fn_audit(
    case when v_role in ('TRAINER', 'REGISTRAR', 'ADMIN', 'SUPER_ADMIN') then (case when p_status = 'suspended' then 'staff.suspended' else 'staff.reactivated' end) else 'profile.status_changed' end,
    'profile', p_user_id::text, p_user_id, jsonb_build_object('status', p_status, 'role', v_role, 'reason', p_reason));
end $$;

-- ---------------------------------------------------------------------------
-- 5. Payments, applications, dashboard, enrollment reads
-- ---------------------------------------------------------------------------
create or replace function public.review_payment(p_payment_id uuid, p_decision public.payment_status, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare p record; e record; v_access jsonb; v_receipt text;
begin
  if not public.is_admissions_staff() then raise exception 'not authorised' using errcode = '42501'; end if;
  if p_decision not in ('confirmed', 'rejected', 'under_review') then raise exception 'invalid decision' using errcode = '22023'; end if;
  select * into p from public.payments where id = p_payment_id for update;
  if p.id is null then raise exception 'payment not found' using errcode = 'P0002'; end if;
  if p.status = 'confirmed' and p_decision <> 'confirmed' then
    raise exception 'confirmed payments cannot be changed; record an adjustment instead' using errcode = 'P0001';
  end if;
  v_receipt := case when p_decision = 'confirmed' then coalesce(p.receipt_number, public.fn_generate_receipt_number()) else p.receipt_number end;
  update public.payments set status = p_decision, reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note, receipt_number = v_receipt where id = p.id;
  perform public.fn_audit('payment.' || p_decision::text, 'payment', p.id::text, p.user_id, jsonb_build_object('amount', p.amount, 'note', p_note));

  if p_decision = 'confirmed' then
    perform public.fn_notify(p.user_id, 'payment_confirmed', 'Payment confirmed',
      format('Your %s payment of %s %s has been confirmed. Receipt %s.', p.purpose, p.currency, to_char(p.amount, 'FM999,999,999'), v_receipt), '/app/payments');
    select * into e from public.enrollments where id = p.enrollment_id for update;
    if e.status = 'pending_payment' then
      v_access := public.fn_month_access(e.id, 1);
      if not exists (
        select 1 from jsonb_array_elements(v_access->'reasons') r
        where r->>'code' in ('registration_fee_unconfirmed', 'tuition_unconfirmed', 'installment_unconfirmed')
      ) then
        update public.enrollments set status = 'active', activated_at = now() where id = e.id;
        perform public.fn_notify(e.user_id, 'month_unlocked', 'Month 1 is now open', 'Your enrollment is active. Start learning from your dashboard.', '/app');
        perform public.fn_audit('enrollment.activated', 'enrollment', e.id::text, e.user_id);
      end if;
    else
      perform public.fn_notify_if_month_unlocked(e.id);
    end if;
  elsif p_decision = 'rejected' then
    perform public.fn_notify(p.user_id, 'payment_rejected', 'Payment could not be confirmed',
      coalesce(p_note, 'Please check the reference and amount, then submit again.'), '/app/payments');
  end if;
end $$;

create or replace function public.admin_record_confirmed_payment(
  p_enrollment_id uuid,
  p_purpose public.payment_purpose,
  p_installment_number int,
  p_method_id uuid,
  p_amount numeric,
  p_reference text,
  p_note text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  e record;
  pm record;
  v_id uuid;
  v_receipt text;
  v_access jsonb;
  v_payer text;
begin
  if not public.is_admissions_staff() then
    raise exception 'not authorised' using errcode = '42501';
  end if;
  select * into e from public.enrollments where id = p_enrollment_id for update;
  if e.id is null then raise exception 'enrollment not found' using errcode = 'P0002'; end if;
  if e.status in ('withdrawn', 'suspended') then
    raise exception 'enrollment is not open for payments' using errcode = 'P0001';
  end if;
  select * into pm from public.payment_methods where id = p_method_id;
  if pm.id is null then raise exception 'payment method not found' using errcode = 'P0002'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000000 then
    raise exception 'invalid amount' using errcode = '22023';
  end if;
  if p_reference is null or length(trim(p_reference)) < 3 or length(p_reference) > 100 then
    raise exception 'invalid reference' using errcode = '22023';
  end if;
  if p_purpose = 'tuition' and e.plan_type = 'installments'
     and (p_installment_number is null or p_installment_number < 1 or p_installment_number > jsonb_array_length(e.installments)) then
    raise exception 'installment number required' using errcode = '22023';
  end if;

  select coalesce(nullif(trim(full_name), ''), 'Student') into v_payer from public.profiles where id = e.user_id;
  v_receipt := public.fn_generate_receipt_number();

  insert into public.payments (
    enrollment_id, user_id, purpose, installment_number, method_id, method_type,
    amount, currency, payer_name, reference, paid_at, status,
    reviewed_by, reviewed_at, review_note, receipt_number
  ) values (
    e.id, e.user_id, p_purpose,
    case when p_purpose = 'tuition' then coalesce(p_installment_number, 1) end,
    pm.id, pm.method_type, p_amount, e.currency, v_payer, trim(p_reference), current_date, 'confirmed',
    auth.uid(), now(), nullif(trim(coalesce(p_note, '')), ''), v_receipt
  ) returning id into v_id;

  perform public.fn_audit(
    'payment.admin_recorded', 'payment', v_id::text, e.user_id,
    jsonb_build_object('amount', p_amount, 'purpose', p_purpose, 'note', p_note, 'reference', trim(p_reference))
  );
  perform public.fn_notify(
    e.user_id, 'payment_confirmed', 'Payment confirmed',
    format('Your %s payment of %s %s has been confirmed. Receipt %s.', p_purpose, e.currency, to_char(p_amount, 'FM999,999,999'), v_receipt),
    '/app/payments'
  );

  if e.status = 'pending_payment' then
    v_access := public.fn_month_access(e.id, 1);
    if not exists (
      select 1 from jsonb_array_elements(v_access->'reasons') r
      where r->>'code' in ('registration_fee_unconfirmed', 'tuition_unconfirmed', 'installment_unconfirmed')
    ) then
      update public.enrollments set status = 'active', activated_at = now() where id = e.id;
      perform public.fn_notify(e.user_id, 'month_unlocked', 'Month 1 is now open', 'Your enrollment is active. Start learning from your dashboard.', '/app');
      perform public.fn_audit('enrollment.activated', 'enrollment', e.id::text, e.user_id);
    end if;
  else
    perform public.fn_notify_if_month_unlocked(e.id);
  end if;

  return v_id;
end $$;

create or replace function public.review_cohort_application(p_application_id uuid, p_decision text, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare a public.cohort_applications; c public.cohorts; v_to text; v_action text;
begin
  if not public.is_admissions_staff() then raise exception 'not authorised' using errcode = '42501'; end if;
  select * into a from public.cohort_applications where id = p_application_id for update;
  if a.id is null then raise exception 'not found' using errcode = 'P0002'; end if;
  select * into c from public.cohorts where id = a.cohort_id;
  v_to := case p_decision when 'review' then 'under_review' when 'accept' then 'accepted' when 'waitlist' then 'waitlisted'
                          when 'reject' then 'rejected' when 'reopen' then 'submitted' when 'withdraw' then 'withdrawn' else null end;
  if v_to is null then raise exception 'unknown decision' using errcode = '22023'; end if;
  if a.status = 'withdrawn' and p_decision <> 'reopen' then raise exception 'This application was withdrawn.' using errcode = 'P0001'; end if;
  if a.enrollment_id is not null and p_decision in ('reject', 'waitlist', 'withdraw') then raise exception 'This applicant is already enrolled; change the enrollment instead.' using errcode = 'P0001'; end if;
  if v_to = a.status then return jsonb_build_object('id', a.id, 'status', a.status); end if;
  update public.cohort_applications set status = v_to, reviewed_by = auth.uid(), reviewed_at = now() where id = a.id;
  insert into public.cohort_application_events (application_id, from_status, to_status, actor_id, note) values (a.id, a.status, v_to, auth.uid(), left(p_note, 500));
  v_action := 'cohort_application.' || v_to;
  perform public.fn_audit(v_action, 'cohort_application', a.id::text, a.user_id, jsonb_build_object('cohort_id', a.cohort_id, 'reference', a.reference, 'from', a.status, 'to', v_to));
  if v_to = 'accepted' then
    perform private.queue_email_to(a.email, a.user_id, 'cohort_application_accepted', format('You are accepted – MCSLI %s (%s)', c.name, a.reference),
      jsonb_build_object('reference', a.reference, 'cohort_name', c.name, 'full_name', a.full_name, 'cohort_slug', c.slug, 'note', left(p_note, 500)), 'cohort_application', a.id::text);
  elsif v_to = 'waitlisted' then
    perform private.queue_email_to(a.email, a.user_id, 'cohort_application_waitlisted', format('Waiting list – MCSLI %s (%s)', c.name, a.reference),
      jsonb_build_object('reference', a.reference, 'cohort_name', c.name, 'full_name', a.full_name, 'note', left(p_note, 500)), 'cohort_application', a.id::text);
  elsif v_to = 'rejected' then
    perform private.queue_email_to(a.email, a.user_id, 'cohort_application_rejected', format('Your MCSLI %s application (%s)', c.name, a.reference),
      jsonb_build_object('reference', a.reference, 'cohort_name', c.name, 'full_name', a.full_name, 'note', left(p_note, 500)), 'cohort_application', a.id::text);
  end if;
  return jsonb_build_object('id', a.id, 'status', v_to);
end $$;

create or replace function public.set_cohort_application_notes(p_application_id uuid, p_notes text) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.is_admissions_staff() then raise exception 'not authorised' using errcode = '42501'; end if;
  update public.cohort_applications set internal_notes = left(p_notes, 4000) where id = p_application_id;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
end $$;

create or replace function public.assign_application_enrollment(p_application_id uuid, p_enrollment_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare a public.cohort_applications; e public.enrollments; c public.cohorts;
begin
  if not public.is_admissions_staff() then raise exception 'not authorised' using errcode = '42501'; end if;
  select * into a from public.cohort_applications where id = p_application_id for update;
  if a.id is null then raise exception 'not found' using errcode = 'P0002'; end if;
  if a.status <> 'accepted' then raise exception 'Accept the application first.' using errcode = 'P0001'; end if;
  select * into e from public.enrollments where id = p_enrollment_id;
  if e.id is null then raise exception 'enrollment not found' using errcode = 'P0002'; end if;
  select * into c from public.cohorts where id = a.cohort_id;
  if e.course_id <> c.course_id then raise exception 'The enrollment is for a different course than this cohort.' using errcode = 'P0001'; end if;
  if a.user_id is null then
    if not exists (select 1 from public.profiles p where p.id = e.user_id and lower(p.email) = lower(a.email)) then
      raise exception 'The enrollment belongs to a different e-mail address than the application.' using errcode = 'P0001';
    end if;
    update public.cohort_applications set user_id = e.user_id where id = a.id;
  elsif a.user_id <> e.user_id then
    raise exception 'The enrollment belongs to a different person.' using errcode = 'P0001';
  end if;
  update public.enrollments set cohort_id = c.id, delivery_mode = coalesce(delivery_mode, a.delivery_mode) where id = e.id;
  update public.cohort_applications set enrollment_id = e.id where id = a.id;
  perform public.fn_audit('cohort_application.enrolled', 'cohort_application', a.id::text, e.user_id, jsonb_build_object('cohort_id', c.id, 'enrollment_id', e.id, 'reference', a.reference, 'by_staff', true));
  perform public.fn_queue_email(e.user_id, 'cohort_enrollment_ready', format('Your MCSLI %s enrollment is ready', c.name),
    jsonb_build_object('reference', a.reference, 'cohort_name', c.name, 'full_name', a.full_name), 'cohort_application', a.id::text);
  return jsonb_build_object('application_id', a.id, 'enrollment_id', e.id, 'cohort_id', c.id);
end $$;

create or replace function public.staff_cohort_stats(p_cohort_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_staff() or public.is_registrar()) then raise exception 'not authorised' using errcode = '42501'; end if;
  return (select jsonb_build_object(
    'applications', count(*), 'submitted', count(*) filter (where status = 'submitted'), 'under_review', count(*) filter (where status = 'under_review'),
    'accepted', count(*) filter (where status = 'accepted'), 'waitlisted', count(*) filter (where status = 'waitlisted'), 'rejected', count(*) filter (where status = 'rejected'),
    'withdrawn', count(*) filter (where status = 'withdrawn'), 'enrolled', count(*) filter (where enrollment_id is not null),
    'imported', count(*) filter (where source = 'google_forms_import'), 'email_unverified', count(*) filter (where email_verified_at is null and status <> 'withdrawn'),
    'online', count(*) filter (where delivery_mode = 'online' and status in ('accepted', 'submitted', 'under_review')),
    'physical', count(*) filter (where delivery_mode = 'physical' and status in ('accepted', 'submitted', 'under_review')),
    'hybrid', count(*) filter (where delivery_mode = 'hybrid' and status in ('accepted', 'submitted', 'under_review')))
    from public.cohort_applications where cohort_id = p_cohort_id)
  || (select jsonb_build_object(
    'enrollments', count(*), 'payment_pending', count(*) filter (where status = 'pending_payment'), 'active_students', count(*) filter (where status = 'active'),
    'completed_students', count(*) filter (where status = 'completed'),
    'payment_confirmed', count(*) filter (where status in ('active', 'completed')),
    'enrolled_online', count(*) filter (where delivery_mode = 'online'), 'enrolled_physical', count(*) filter (where delivery_mode = 'physical'), 'enrolled_hybrid', count(*) filter (where delivery_mode = 'hybrid'))
    from public.enrollments where cohort_id = p_cohort_id);
end $$;

create or replace function public.admin_dashboard_stats()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admissions_staff() then raise exception 'not authorised' using errcode = '42501'; end if;
  return jsonb_build_object(
    'total_students', (select count(*) from public.profiles where role = 'STUDENT'),
    'active_students', (select count(distinct user_id) from public.enrollments where status = 'active'),
    'pending_identity', (select count(*) from public.identity_verifications where status = 'pending'),
    'pending_payments', (select count(*) from public.payments where status in ('pending', 'under_review')),
    'upcoming_assessments', (select count(*) from public.assessments where status = 'scheduled' and (scheduled_at is null or scheduled_at >= now())),
    'assessments_awaiting_results', (select count(*) from public.assessments where status = 'scheduled'),
    'students_blocked_by_payment', (
      select count(*) from public.enrollments e where e.status in ('active', 'pending_payment') and exists (
        select 1 from jsonb_array_elements(public.fn_month_access(e.id, greatest(1, coalesce((select max(m.month_number) + 1 from public.assessment_attempts aa join public.course_months m on m.id = aa.month_id where aa.enrollment_id = e.id and aa.result = 'pass'), 1)))->'reasons') r
        where r->>'code' in ('registration_fee_unconfirmed', 'tuition_unconfirmed', 'installment_unconfirmed'))),
    'students_blocked_by_assessment', (
      select count(*) from public.enrollments e where e.status = 'active' and exists (
        select 1 from public.assessment_attempts aa where aa.enrollment_id = e.id and aa.result = 'not_passed'
          and aa.attempt_number = (select max(attempt_number) from public.assessment_attempts where enrollment_id = e.id and month_id = aa.month_id))),
    'certificates_issued', (select count(*) from public.certificates where status = 'issued'),
    'open_tickets', (select count(*) from public.support_tickets where status <> 'resolved'),
    'open_reports', (select count(*) from public.discussion_reports where status = 'open'),
    'new_messages', (select count(*) from public.contact_messages where status = 'new')
  );
end $$;

create or replace function public.get_my_course_map(p_enrollment_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare e record; v_out jsonb;
begin
  select * into e from public.enrollments where id = p_enrollment_id;
  if e.id is null or (e.user_id <> auth.uid() and not public.can_view_enrollment(p_enrollment_id)) then
    raise exception 'not authorised' using errcode = '42501';
  end if;
  select jsonb_agg(jsonb_build_object(
      'id', m.id, 'month_number', m.month_number, 'title', m.title, 'description', m.description,
      'requires_assessment', m.requires_assessment,
      'access', public.fn_month_access(e.id, m.month_number),
      'lessons_total', (select count(*) from public.lessons l join public.modules mo on mo.id = l.module_id where mo.month_id = m.id and l.is_published),
      'lessons_completed', (select count(*) from public.lesson_progress lp join public.lessons l on l.id = lp.lesson_id join public.modules mo on mo.id = l.module_id where mo.month_id = m.id and lp.enrollment_id = e.id and lp.completed_at is not null),
      'quizzes_total', (select count(*) from public.quizzes q where q.month_id = m.id and q.is_published),
      'quizzes_passed', (select count(distinct qa.quiz_id) from public.quiz_attempts qa join public.quizzes q on q.id = qa.quiz_id where q.month_id = m.id and qa.enrollment_id = e.id and qa.passed),
      'assessment_result', (select aa.result from public.assessment_attempts aa where aa.enrollment_id = e.id and aa.month_id = m.id order by aa.attempt_number desc limit 1),
      'assessment_attempts', (select count(*) from public.assessment_attempts aa where aa.enrollment_id = e.id and aa.month_id = m.id)
    ) order by m.month_number)
  into v_out
  from public.course_months m where m.course_id = e.course_id and m.is_published;
  return coalesce(v_out, '[]'::jsonb);
end $$;

create or replace function public.get_certificate_eligibility(p_enrollment_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.owns_enrollment(p_enrollment_id) or public.can_view_enrollment(p_enrollment_id)) then
    raise exception 'not authorised' using errcode = '42501';
  end if;
  return public.fn_certificate_eligibility(p_enrollment_id);
end $$;

-- Keep grants for replaced functions (whitelist model).
do $$
declare f text;
begin
  foreach f in array array[
    'public.create_staff_invitation(text, text, public.user_role, int)',
    'public.cancel_staff_invitation(uuid)',
    'public.list_staff_invitations()',
    'public.accept_staff_invitation(text)',
    'public.admin_set_user_role(uuid, public.user_role)',
    'public.admin_set_account_status(uuid, public.account_status, text)',
    'public.review_payment(uuid, public.payment_status, text)',
    'public.admin_record_confirmed_payment(uuid, public.payment_purpose, int, uuid, numeric, text, text)',
    'public.review_cohort_application(uuid, text, text)',
    'public.set_cohort_application_notes(uuid, text)',
    'public.assign_application_enrollment(uuid, uuid)',
    'public.staff_cohort_stats(uuid)',
    'public.admin_dashboard_stats()',
    'public.get_my_course_map(uuid)',
    'public.get_certificate_eligibility(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

comment on function public.is_registrar() is
  'True when the caller is an active REGISTRAR and staff MFA is satisfied when required.';
comment on function public.is_admissions_staff() is
  'True for ADMIN, SUPER_ADMIN or REGISTRAR. Used for admissions and payment review.';
