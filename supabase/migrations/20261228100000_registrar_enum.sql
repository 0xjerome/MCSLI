-- MCSLI Learning Platform – 20261228100000: add the REGISTRAR staff role
--
-- PostgreSQL cannot use a newly added enum value in the same transaction that
-- created it. This file only adds the value. Privileges, invitations and RLS
-- live in 20261228100100_registrar_role.sql, which must run after this commit.
--
-- Safe to re-run: ADD VALUE IF NOT EXISTS is a no-op when the label is already present.

alter type public.user_role add value if not exists 'REGISTRAR';
