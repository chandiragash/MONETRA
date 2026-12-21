-- MONETRA Spendly ScanPay: Receipt Scan Metadata & History (Non-Financial Audit Table)
-- Note: Financial totals and balances remain exclusively in public.transactions and public.accounts.
-- Storage bucket 'spendly-receipts' and owner-only storage policies were created in 20261130_create_spendly_tables.sql.

create table if not exists public.receipt_scans (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    expense_id uuid references public.transactions(id) on delete set null,
    receipt_path text,
    file_name text not null,
    file_size bigint not null check (file_size > 0),
    mime_type text not null,
    scan_status text not null check (
        scan_status in ('uploading', 'processing', 'extracted', 'saved', 'failed')
    ),
    ocr_provider text,
    merchant_name text,
    extracted_amount numeric(12, 2),
    receipt_date date,
    receipt_number text,
    subtotal numeric(12, 2),
    tax_amount numeric(12, 2),
    suggested_category text,
    payment_method_hint text,
    items_json jsonb not null default '[]'::jsonb,
    confidence_json jsonb not null default '{}'::jsonb,
    error_message text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists receipt_scans_user_created_idx
    on public.receipt_scans (user_id, created_at desc);

create index if not exists receipt_scans_user_status_idx
    on public.receipt_scans (user_id, scan_status);

create index if not exists receipt_scans_expense_idx
    on public.receipt_scans (expense_id)
    where expense_id is not null;

alter table public.receipt_scans enable row level security;
grant select, insert, update, delete on table public.receipt_scans to authenticated;

drop policy if exists "Users can view their own receipt scans" on public.receipt_scans;
create policy "Users can view their own receipt scans"
    on public.receipt_scans for select to authenticated
    using (auth.uid() = user_id);

drop policy if exists "Users can insert their own receipt scans" on public.receipt_scans;
create policy "Users can insert their own receipt scans"
    on public.receipt_scans for insert to authenticated
    with check (auth.uid() = user_id);

drop policy if exists "Users can update their own receipt scans" on public.receipt_scans;
create policy "Users can update their own receipt scans"
    on public.receipt_scans for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own receipt scans" on public.receipt_scans;
create policy "Users can delete their own receipt scans"
    on public.receipt_scans for delete to authenticated
    using (auth.uid() = user_id);
