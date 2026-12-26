-- MCSLI Learning Platform – 20261226153000: paid course access
--
-- Access rule (reuses enrollments + payments; no parallel ledger):
--   A student may read lesson content, videos, practice, quizzes and exams only when
--   fn_month_access() allows that month. That requires:
--     1. enrollment.status in ('active', 'completed')
--     2. confirmed registration fee covering enrollments.registration_fee
--     3. confirmed tuition covering every installment whose due_before_month <= N
--        – full plan: full tuition before month 1
--        – installments: installment 1 before month 1; later installments before the
--          month configured on the enrollment snapshot
--     4. the academic gate (previous month assessment), unless an admin override exists
--   Admin month overrides never waive payment. A certificate still requires the
--   registration fee and the full tuition to be confirmed.
--
--   Enrollment stays pending_payment until review_payment() (or the admin recorder
--   below) confirms enough money for Month 1, then status becomes active.
--
-- This migration closes two gaps:
--   • Final exams with month_id IS NULL were readable by any enrolled student,
--     including those still awaiting payment.
--   • Admins could confirm a student-submitted payment, but could not record a
--     confirmed payment for cash, bank, or a scholarship when the student had
--     not submitted one. admin_record_confirmed_payment() writes a confirmed
--     payments row (audited) and activates the enrollment with the same Month 1
--     rule as review_payment().

-- Paid = enrollment is active or completed. pending_payment / suspended / withdrawn are not.
create or replace function public.fn_student_has_paid_course_access(p_course_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.enrollments
    where course_id = p_course_id
      and user_id = auth.uid()
      and status in ('active', 'completed')
  );
$$;

comment on function public.fn_student_has_paid_course_access(uuid) is
  'True when the current student has an active or completed enrollment in the course. Activation happens only after Month 1 payment is confirmed.';

-- Final exams (month_id is null) now require paid/active enrollment, not merely enrollment.
drop policy if exists exams_select_student on public.exams;
create policy exams_select_student on public.exams for select
  using (
    status <> 'draft'
    and public.fn_student_has_paid_course_access(course_id)
    and (month_id is null or public.fn_student_can_access_month(month_id))
  );

-- Admin records a payment that is already confirmed (cash, in-person, scholarship).
-- Reuses the payments table and the same activation rule as review_payment().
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
  if not public.is_admin() then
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

comment on function public.admin_record_confirmed_payment(uuid, public.payment_purpose, int, uuid, numeric, text, text) is
  'Admin-only: record a confirmed payment (including scholarships) and activate the enrollment when Month 1 is financially open.';

revoke all on function public.fn_student_has_paid_course_access(uuid) from public, anon;
grant execute on function public.fn_student_has_paid_course_access(uuid) to authenticated, service_role;

revoke all on function public.admin_record_confirmed_payment(uuid, public.payment_purpose, int, uuid, numeric, text, text) from public, anon;
grant execute on function public.admin_record_confirmed_payment(uuid, public.payment_purpose, int, uuid, numeric, text, text) to authenticated, service_role;
