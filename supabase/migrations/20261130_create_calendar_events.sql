-- MONETRA Financial Calendar: calendar_events table & RLS policies
create table if not exists public.calendar_events (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    title text not null,
    description text,
    event_type text not null check (
        event_type in (
            'income',
            'expense',
            'lending',
            'expected_lending_return',
            'borrowing_repayment',
            'savings_contribution',
            'bill_reminder',
            'custom_reminder'
        )
    ),
    event_date date not null,
    amount numeric(12, 2),
    is_completed boolean not null default false,
    created_at timestamptz not null default now()
);

create index if not exists calendar_events_user_date_idx
    on public.calendar_events (user_id, event_date);

alter table public.calendar_events enable row level security;

grant select, insert, update, delete on table public.calendar_events to authenticated;

create policy "Users can view their own calendar events"
    on public.calendar_events
    for select
    to authenticated
    using (auth.uid() = user_id);

create policy "Users can insert their own calendar events"
    on public.calendar_events
    for insert
    to authenticated
    with check (auth.uid() = user_id);

create policy "Users can update their own calendar events"
    on public.calendar_events
    for update
    to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

create policy "Users can delete their own calendar events"
    on public.calendar_events
    for delete
    to authenticated
    using (auth.uid() = user_id);
