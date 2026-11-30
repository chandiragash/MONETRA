-- MONETRA History & Reports: Performance indexes on existing module tables
-- Reuses existing tables without creating duplicate transaction tables.

create index if not exists transactions_user_type_date_idx
    on public.transactions (user_id, type, transaction_date desc);

create index if not exists transactions_user_category_idx
    on public.transactions (user_id, category);

create index if not exists lending_records_user_status_idx
    on public.lending_records (user_id, status, lending_date desc);

create index if not exists savings_transactions_user_type_date_idx
    on public.savings_transactions (user_id, transaction_type, transaction_date desc);
