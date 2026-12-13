-- sync_next_lamport checks the account maximum for every row in a batch,
-- including session writes. Let Postgres read the last index entry directly.
create index if not exists sync_log_user_lamport_idx on public.sync_log (user_id, lamport);
