import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    AlertCircle,
    ArrowDownLeft,
    BellRing,
    Bookmark,
    CalendarCheck,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Circle,
    CreditCard,
    HandCoins,
    Pencil,
    PiggyBank,
    Plus,
    Receipt,
    RefreshCw,
    Search,
    Trash2,
    X,
} from 'lucide-react';
import DashboardHeader from '../components/DashboardHeader';
import Sidebar from '../components/Sidebar';
import {
    buildUnifiedCalendarEvents,
    createCalendarEvent,
    deleteCalendarEvent,
    fetchCalendarEvents,
    toggleCalendarEventCompleted,
    updateCalendarEvent,
    type CalendarEventRow,
    type CalendarEventType,
    type UnifiedCalendarEvent,
} from '../services/calendarService';
import { fetchDashboardDataset } from '../services/dashboardService';
import { supabase } from '../services/supabase';
import {
    computeFinancialSummary,
    formatCurrency,
    formatShortDate,
    type DashboardDataset,
} from '../utils/financialCalculations';
import type { NavSection } from '../utils/navigation';
import '../styles/dashboard.css';
import '../styles/calendar.css';

type CalendarView = 'month' | 'week' | 'day';

interface EventTypeMeta {
    id: CalendarEventType;
    label: string;
    color: string;
    bg: string;
}

const EVENT_TYPE_META: Record<CalendarEventType, EventTypeMeta> = {
    income: { id: 'income', label: 'Income', color: '#059669', bg: '#ECFDF5' },
    expense: { id: 'expense', label: 'Expense', color: '#DC5252', bg: '#FEF2F2' },
    lending: { id: 'lending', label: 'Lending', color: '#176F88', bg: '#E6F7FA' },
    expected_lending_return: {
        id: 'expected_lending_return',
        label: 'Expected Return',
        color: '#0D9488',
        bg: '#CCFBF1',
    },
    borrowing_repayment: {
        id: 'borrowing_repayment',
        label: 'Borrowing Repayment',
        color: '#D97706',
        bg: '#FFFBEB',
    },
    savings_contribution: {
        id: 'savings_contribution',
        label: 'Savings Contribution',
        color: '#2563EB',
        bg: '#EFF6FF',
    },
    custody_return: {
        id: 'custody_return',
        label: 'Custody Return Due',
        color: '#0F766E',
        bg: '#CCFBF1',
    },
    custody_loan_repayment: {
        id: 'custody_loan_repayment',
        label: 'Custody Loan Repayment',
        color: '#B45309',
        bg: '#FEF3C7',
    },
    bill_reminder: {
        id: 'bill_reminder',
        label: 'Bill Reminder',
        color: '#7C3AED',
        bg: '#F5F3FF',
    },
    custom_reminder: {
        id: 'custom_reminder',
        label: 'Custom Reminder',
        color: '#475569',
        bg: '#F1F5F9',
    },
};

function renderEventIcon(type: CalendarEventType, size = 14) {
    const props = { size, strokeWidth: 2, 'aria-hidden': true as const };
    switch (type) {
        case 'income':
            return <ArrowDownLeft {...props} />;
        case 'expense':
            return <Receipt {...props} />;
        case 'lending':
            return <HandCoins {...props} />;
        case 'expected_lending_return':
            return <CalendarCheck {...props} />;
        case 'borrowing_repayment':
            return <CreditCard {...props} />;
        case 'savings_contribution':
            return <PiggyBank {...props} />;
        case 'custody_return':
            return <HandCoins {...props} />;
        case 'custody_loan_repayment':
            return <CreditCard {...props} />;
        case 'bill_reminder':
            return <BellRing {...props} />;
        case 'custom_reminder':
            return <Bookmark {...props} />;
    }
}

function toIsoDate(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function parseIsoDate(iso: string): Date {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
}

const EMPTY_DATASET: DashboardDataset = {
    accounts: [],
    transactions: [],
    lendings: [],
    savingsGoals: [],
    custodyHoldings: [],
    custodyLoans: [],
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function FinancialCalendar() {
    const navigate = useNavigate();

    const [userId, setUserId] = useState<string>('');
    const [userEmail, setUserEmail] = useState('');
    const [userName, setUserName] = useState('User');
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

    const [dataset, setDataset] = useState<DashboardDataset>(EMPTY_DATASET);
    const [manualEvents, setManualEvents] = useState<CalendarEventRow[]>([]);
    const [tableMissing, setTableMissing] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const todayIso = toIsoDate(new Date());
    const [viewMode, setViewMode] = useState<CalendarView>('month');
    const [cursorDate, setCursorDate] = useState<Date>(() => new Date());
    const [selectedDate, setSelectedDate] = useState<string>(todayIso);

    const [searchQuery, setSearchQuery] = useState('');
    const [typeFilter, setTypeFilter] = useState<CalendarEventType | 'all'>('all');

    // Add / Edit Modal state
    const [modalOpen, setModalOpen] = useState(false);
    const [editingEvent, setEditingEvent] = useState<UnifiedCalendarEvent | null>(null);
    const [detailEvent, setDetailEvent] = useState<UnifiedCalendarEvent | null>(null);

    const [formTitle, setFormTitle] = useState('');
    const [formType, setFormType] = useState<CalendarEventType>('bill_reminder');
    const [formDate, setFormDate] = useState(todayIso);
    const [formAmount, setFormAmount] = useState('');
    const [formDescription, setFormDescription] = useState('');
    const [formError, setFormError] = useState('');
    const [saving, setSaving] = useState(false);

    const fetchAndApply = useCallback(async (isActive: () => boolean) => {
        try {
            const { data: userData, error: userError } = await supabase.auth.getUser();
            if (!isActive()) return;

            if (userError || !userData.user) {
                setError('Unable to verify your session. Please sign in again.');
                setLoading(false);
                return;
            }

            const user = userData.user;
            const email = user.email ?? '';
            const metaName =
                (user.user_metadata?.full_name as string | undefined) ||
                (user.user_metadata?.name as string | undefined);

            setUserId(user.id);
            setUserEmail(email);
            setUserName(metaName?.trim() || (email ? email.split('@')[0] : 'User'));

            const [dashRes, calRes] = await Promise.all([
                fetchDashboardDataset(user.id),
                fetchCalendarEvents(user.id),
            ]);

            if (!isActive()) return;

            if (dashRes.error || calRes.error) {
                setError(dashRes.error || calRes.error);
            } else {
                setDataset(dashRes.dataset);
                setManualEvents(calRes.events);
                setTableMissing(calRes.tableMissing);
            }
        } catch {
            if (isActive()) {
                setError('Failed to load calendar data. Please try again.');
            }
        } finally {
            if (isActive()) {
                setLoading(false);
            }
        }
    }, []);

    useEffect(() => {
        let active = true;
        async function loadInitial() {
            await fetchAndApply(() => active);
        }
        void loadInitial();
        return () => {
            active = false;
        };
    }, [fetchAndApply]);

    const handleRetry = () => {
        setLoading(true);
        setError(null);
        void fetchAndApply(() => true);
    };

    const handleLogout = async () => {
        await supabase.auth.signOut();
        navigate('/login', { replace: true });
    };

    const handleToggleSidebar = () => {
        if (window.innerWidth <= 960) {
            setMobileDrawerOpen((prev) => !prev);
        } else {
            setSidebarCollapsed((prev) => !prev);
        }
    };

    const handleSelectNav = (nav: NavSection) => {
        setMobileDrawerOpen(false);
        if (nav === 'calendar') return;
        if (nav === 'spendly') {
            navigate('/spendly');
            return;
        }
        if (nav === 'lendly') {
            navigate('/lendly');
            return;
        }
        if (nav === 'inflow') {
            navigate('/inflow');
            return;
        }
        if (nav === 'saveora') {
            navigate('/saveora');
            return;
        }
        if (nav === 'custody') {
            navigate('/custody');
            return;
        }
        if (nav === 'convert') {
            navigate('/convert');
            return;
        }
        if (nav === 'finsight') {
            navigate('/finsight');
            return;
        }
        if (nav === 'reports') {
            navigate('/reports');
            return;
        }
        if (nav === 'settings') {
            navigate('/settings');
            return;
        }
        navigate('/dashboard', { state: { section: nav } });
    };

    const summary = useMemo(() => computeFinancialSummary(dataset), [dataset]);

    const allEvents = useMemo(
        () => buildUnifiedCalendarEvents(manualEvents, dataset),
        [manualEvents, dataset]
    );

    const filteredEvents = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return allEvents.filter((ev) => {
            if (typeFilter !== 'all' && ev.eventType !== typeFilter) return false;
            if (
                q &&
                !ev.title.toLowerCase().includes(q) &&
                !(ev.description || '').toLowerCase().includes(q)
            ) {
                return false;
            }
            return true;
        });
    }, [allEvents, searchQuery, typeFilter]);

    const eventsByDate = useMemo(() => {
        const map = new Map<string, UnifiedCalendarEvent[]>();
        for (const ev of filteredEvents) {
            const list = map.get(ev.eventDate) ?? [];
            list.push(ev);
            map.set(ev.eventDate, list);
        }
        return map;
    }, [filteredEvents]);

    // Monthly Summary (for cursorDate's month)
    const activeMonthPrefix = `${cursorDate.getFullYear()}-${String(
        cursorDate.getMonth() + 1
    ).padStart(2, '0')}`;

    const monthlySummary = useMemo(() => {
        let income = 0;
        let expenses = 0;
        let lending = 0;
        let repayments = 0;
        let savings = 0;

        for (const ev of allEvents) {
            if (!ev.eventDate.startsWith(activeMonthPrefix)) continue;
            const amt = Number(ev.amount || 0);
            if (ev.eventType === 'income') income += amt;
            else if (ev.eventType === 'expense') expenses += amt;
            else if (ev.eventType === 'lending') lending += amt;
            else if (
                ev.eventType === 'expected_lending_return' ||
                ev.eventType === 'borrowing_repayment' ||
                ev.eventType === 'custody_return' ||
                ev.eventType === 'custody_loan_repayment'
            ) {
                repayments += amt;
            } else if (ev.eventType === 'savings_contribution') {
                savings += amt;
            }
        }

        return { income, expenses, lending, repayments, savings };
    }, [allEvents, activeMonthPrefix]);

    // Selected Day Details
    const selectedDayEvents = useMemo(
        () => eventsByDate.get(selectedDate) ?? [],
        [eventsByDate, selectedDate]
    );

    const selectedDayTotals = useMemo(() => {
        let income = 0;
        let expenses = 0;
        let lending = 0;
        let repayments = 0;
        let savings = 0;
        let reminders = 0;

        for (const ev of selectedDayEvents) {
            const amt = Number(ev.amount || 0);
            if (ev.eventType === 'income') income += amt;
            else if (ev.eventType === 'expense') expenses += amt;
            else if (ev.eventType === 'lending') lending += amt;
            else if (
                ev.eventType === 'expected_lending_return' ||
                ev.eventType === 'borrowing_repayment' ||
                ev.eventType === 'custody_return' ||
                ev.eventType === 'custody_loan_repayment'
            ) {
                repayments += amt;
            } else if (ev.eventType === 'savings_contribution') {
                savings += amt;
            } else if (
                ev.eventType === 'bill_reminder' ||
                ev.eventType === 'custom_reminder'
            ) {
                reminders += 1;
            }
        }

        return { income, expenses, lending, repayments, savings, reminders };
    }, [selectedDayEvents]);

    // Calendar grid days
    const monthGridDays = useMemo(() => {
        const year = cursorDate.getFullYear();
        const month = cursorDate.getMonth();
        const firstDay = new Date(year, month, 1);
        const startOffset = firstDay.getDay();
        const startDate = new Date(year, month, 1 - startOffset);

        const cells: { iso: string; day: number; inMonth: boolean }[] = [];
        for (let i = 0; i < 42; i++) {
            const d = new Date(
                startDate.getFullYear(),
                startDate.getMonth(),
                startDate.getDate() + i
            );
            cells.push({
                iso: toIsoDate(d),
                day: d.getDate(),
                inMonth: d.getMonth() === month,
            });
        }
        return cells;
    }, [cursorDate]);

    const weekGridDays = useMemo(() => {
        const base = parseIsoDate(selectedDate);
        const start = new Date(
            base.getFullYear(),
            base.getMonth(),
            base.getDate() - base.getDay()
        );
        return Array.from({ length: 7 }).map((_, i) => {
            const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
            return {
                iso: toIsoDate(d),
                dayName: WEEKDAYS[d.getDay()],
                dayNum: d.getDate(),
                monthShort: d.toLocaleDateString('en-IN', { month: 'short' }),
            };
        });
    }, [selectedDate]);

    const handlePrev = () => {
        if (viewMode === 'month') {
            setCursorDate(new Date(cursorDate.getFullYear(), cursorDate.getMonth() - 1, 1));
        } else if (viewMode === 'week') {
            const d = parseIsoDate(selectedDate);
            const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 7);
            setSelectedDate(toIsoDate(next));
            setCursorDate(next);
        } else {
            const d = parseIsoDate(selectedDate);
            const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
            setSelectedDate(toIsoDate(next));
            setCursorDate(next);
        }
    };

    const handleNext = () => {
        if (viewMode === 'month') {
            setCursorDate(new Date(cursorDate.getFullYear(), cursorDate.getMonth() + 1, 1));
        } else if (viewMode === 'week') {
            const d = parseIsoDate(selectedDate);
            const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7);
            setSelectedDate(toIsoDate(next));
            setCursorDate(next);
        } else {
            const d = parseIsoDate(selectedDate);
            const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
            setSelectedDate(toIsoDate(next));
            setCursorDate(next);
        }
    };

    const handleToday = () => {
        const now = new Date();
        setCursorDate(now);
        setSelectedDate(toIsoDate(now));
    };

    const openAddModal = (dateIso = selectedDate) => {
        setEditingEvent(null);
        setFormTitle('');
        setFormType('bill_reminder');
        setFormDate(dateIso);
        setFormAmount('');
        setFormDescription('');
        setFormError('');
        setModalOpen(true);
    };

    const openEditModal = (ev: UnifiedCalendarEvent) => {
        if (!ev.editable) return;
        setEditingEvent(ev);
        setFormTitle(ev.title);
        setFormType(ev.eventType);
        setFormDate(ev.eventDate);
        setFormAmount(ev.amount !== null ? String(ev.amount) : '');
        setFormDescription(ev.description || '');
        setFormError('');
        setDetailEvent(null);
        setModalOpen(true);
    };

    const handleSaveEvent = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        setFormError('');

        if (!formTitle.trim()) {
            setFormError('Please enter an event title.');
            return;
        }
        if (!formDate) {
            setFormError('Please select an event date.');
            return;
        }

        const parsedAmount = formAmount.trim() ? Number(formAmount) : null;
        if (parsedAmount !== null && (!Number.isFinite(parsedAmount) || parsedAmount < 0)) {
            setFormError('Please enter a valid non-negative amount.');
            return;
        }

        setSaving(true);
        if (editingEvent) {
            const { event, error: updateErr } = await updateCalendarEvent(
                userId,
                editingEvent.sourceId,
                {
                    title: formTitle,
                    description: formDescription,
                    event_type: formType,
                    event_date: formDate,
                    amount: parsedAmount,
                }
            );
            setSaving(false);
            if (updateErr || !event) {
                setFormError(updateErr || 'Unable to update event.');
                return;
            }
            setManualEvents((prev) =>
                prev.map((item) => (item.id === event.id ? event : item))
            );
        } else {
            const { event, error: createErr } = await createCalendarEvent(userId, {
                title: formTitle,
                description: formDescription,
                event_type: formType,
                event_date: formDate,
                amount: parsedAmount,
            });
            setSaving(false);
            if (createErr || !event) {
                setFormError(createErr || 'Unable to save event.');
                return;
            }
            setManualEvents((prev) => [...prev, event]);
        }

        setSelectedDate(formDate);
        setModalOpen(false);
    };

    const handleDeleteEvent = async (ev: UnifiedCalendarEvent) => {
        if (!ev.editable) return;
        const { error: delErr } = await deleteCalendarEvent(userId, ev.sourceId);
        if (delErr) {
            setError(delErr);
            return;
        }
        setManualEvents((prev) => prev.filter((item) => item.id !== ev.sourceId));
        if (detailEvent?.id === ev.id) setDetailEvent(null);
    };

    const handleToggleCompleted = async (ev: UnifiedCalendarEvent) => {
        if (!ev.editable) return;
        const nextVal = !ev.isCompleted;
        const { error: toggleErr } = await toggleCalendarEventCompleted(
            userId,
            ev.sourceId,
            nextVal
        );
        if (toggleErr) {
            setError(toggleErr);
            return;
        }
        setManualEvents((prev) =>
            prev.map((item) =>
                item.id === ev.sourceId ? { ...item, is_completed: nextVal } : item
            )
        );
        if (detailEvent?.id === ev.id) {
            setDetailEvent({ ...detailEvent, isCompleted: nextVal });
        }
    };

    const periodTitle = useMemo(() => {
        if (viewMode === 'month') {
            return cursorDate.toLocaleDateString('en-IN', {
                month: 'long',
                year: 'numeric',
            });
        }
        if (viewMode === 'week') {
            const first = weekGridDays[0];
            const last = weekGridDays[6];
            return `${first.dayNum} ${first.monthShort} – ${last.dayNum} ${last.monthShort}`;
        }
        return formatShortDate(selectedDate);
    }, [viewMode, cursorDate, weekGridDays, selectedDate]);

    return (
        <div className={`dash-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
            <Sidebar
                activeNav="calendar"
                collapsed={sidebarCollapsed}
                mobileOpen={mobileDrawerOpen}
                userName={userName}
                userEmail={userEmail}
                onSelectNav={handleSelectNav}
                onCloseMobile={() => setMobileDrawerOpen(false)}
                onLogout={handleLogout}
            />

            <div className="dash-main">
                <DashboardHeader
                    userName={userName}
                    userEmail={userEmail}
                    collapsed={sidebarCollapsed}
                    pendingLending={summary.totalPendingLending}
                    upcomingPayments={summary.upcomingPayments}
                    onToggleSidebar={handleToggleSidebar}
                    onLogout={handleLogout}
                    onOpenSettings={() => handleSelectNav('settings')}
                />

                <main className="dash-content">
                    {error && (
                        <div className="dash-error-banner" role="alert">
                            <div className="dash-error-text">
                                <AlertCircle size={18} />
                                <span>{error}</span>
                            </div>
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={handleRetry}
                            >
                                <RefreshCw size={14} />
                                <span>Retry</span>
                            </button>
                        </div>
                    )}

                    {tableMissing && (
                        <div className="cal-setup-banner">
                            <AlertCircle size={16} />
                            <span>
                                The <code>calendar_events</code> table is not yet created in
                                Supabase. Run the migration{' '}
                                <code>supabase/migrations/20261130_create_calendar_events.sql</code>{' '}
                                to save custom reminders. Synced financial records are shown
                                automatically.
                            </span>
                        </div>
                    )}

                    {/* HEADER CONTROLS */}
                    <section className="cal-toolbar">
                        <div className="cal-toolbar-left">
                            <h2 className="dash-section-title">Financial Calendar</h2>
                            <div className="cal-nav-group">
                                <button
                                    type="button"
                                    className="cal-icon-nav"
                                    onClick={handlePrev}
                                    aria-label="Previous period"
                                >
                                    <ChevronLeft size={16} />
                                </button>
                                <span className="cal-period-label">{periodTitle}</span>
                                <button
                                    type="button"
                                    className="cal-icon-nav"
                                    onClick={handleNext}
                                    aria-label="Next period"
                                >
                                    <ChevronRight size={16} />
                                </button>
                                <button
                                    type="button"
                                    className="dash-btn-outline cal-today-btn"
                                    onClick={handleToday}
                                >
                                    Today
                                </button>
                            </div>
                        </div>

                        <div className="cal-toolbar-right">
                            <div className="cal-view-tabs" role="tablist">
                                {(['month', 'week', 'day'] as CalendarView[]).map((mode) => (
                                    <button
                                        key={mode}
                                        type="button"
                                        role="tab"
                                        aria-selected={viewMode === mode}
                                        className={`cal-view-tab ${
                                            viewMode === mode ? 'active' : ''
                                        }`}
                                        onClick={() => setViewMode(mode)}
                                    >
                                        {mode.charAt(0).toUpperCase() + mode.slice(1)}
                                    </button>
                                ))}
                            </div>

                            <button
                                type="button"
                                className="dash-btn-primary"
                                onClick={() => openAddModal(selectedDate)}
                                disabled={tableMissing}
                            >
                                <Plus size={15} />
                                <span>Add Event</span>
                            </button>
                        </div>
                    </section>

                    {/* CALENDAR SUMMARY (5 METRICS) */}
                    <section className="cal-summary-grid" aria-label="Monthly Calendar Summary">
                        <article className="cal-summary-card">
                            <span>Monthly Income</span>
                            <strong className="income">
                                {formatCurrency(monthlySummary.income)}
                            </strong>
                        </article>
                        <article className="cal-summary-card">
                            <span>Monthly Expenses</span>
                            <strong className="expense">
                                {formatCurrency(monthlySummary.expenses)}
                            </strong>
                        </article>
                        <article className="cal-summary-card">
                            <span>Lending Activity</span>
                            <strong className="teal">
                                {formatCurrency(monthlySummary.lending)}
                            </strong>
                        </article>
                        <article className="cal-summary-card">
                            <span>Upcoming Repayments</span>
                            <strong className="warn">
                                {formatCurrency(monthlySummary.repayments)}
                            </strong>
                        </article>
                        <article className="cal-summary-card">
                            <span>Savings Contributions</span>
                            <strong className="teal">
                                {formatCurrency(monthlySummary.savings)}
                            </strong>
                        </article>
                    </section>

                    {/* SEARCH & FILTER BAR */}
                    <section className="cal-filter-bar">
                        <div className="cal-search-box">
                            <Search size={15} />
                            <input
                                type="text"
                                placeholder="Search events or reminders..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                aria-label="Search calendar events"
                            />
                        </div>

                        <select
                            className="cal-filter-select"
                            value={typeFilter}
                            onChange={(e) =>
                                setTypeFilter(e.target.value as CalendarEventType | 'all')
                            }
                            aria-label="Filter by event type"
                        >
                            <option value="all">All Event Types</option>
                            {Object.values(EVENT_TYPE_META).map((meta) => (
                                <option key={meta.id} value={meta.id}>
                                    {meta.label}
                                </option>
                            ))}
                        </select>
                    </section>

                    {/* MAIN CALENDAR + SELECTED DAY DETAILS */}
                    <section className="cal-workspace">
                        <div className="dash-card cal-board-card">
                            {loading ? (
                                <div className="dash-skel" style={{ height: '380px' }} />
                            ) : viewMode === 'month' ? (
                                <>
                                    <div className="cal-weekdays">
                                        {WEEKDAYS.map((wd) => (
                                            <div key={wd} className="cal-weekday">
                                                {wd}
                                            </div>
                                        ))}
                                    </div>
                                    <div className="cal-month-grid">
                                        {monthGridDays.map((cell) => {
                                            const dayEvents = eventsByDate.get(cell.iso) ?? [];
                                            const isSelected = cell.iso === selectedDate;
                                            const isToday = cell.iso === todayIso;

                                            return (
                                                <button
                                                    key={cell.iso}
                                                    type="button"
                                                    className={`cal-day-cell ${
                                                        cell.inMonth ? '' : 'outside'
                                                    } ${isSelected ? 'selected' : ''} ${
                                                        isToday ? 'today' : ''
                                                    }`}
                                                    onClick={() => setSelectedDate(cell.iso)}
                                                >
                                                    <span className="cal-day-num">{cell.day}</span>
                                                    <div className="cal-cell-events">
                                                        {dayEvents.slice(0, 2).map((ev) => {
                                                            const meta =
                                                                EVENT_TYPE_META[ev.eventType];
                                                            return (
                                                                <span
                                                                    key={ev.id}
                                                                    className={`cal-pill ${
                                                                        ev.isCompleted
                                                                            ? 'done'
                                                                            : ''
                                                                    }`}
                                                                    style={{
                                                                        background: meta.bg,
                                                                        color: meta.color,
                                                                    }}
                                                                >
                                                                    {ev.title}
                                                                </span>
                                                            );
                                                        })}
                                                        {dayEvents.length > 2 && (
                                                            <small className="cal-more">
                                                                +{dayEvents.length - 2} more
                                                            </small>
                                                        )}
                                                    </div>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </>
                            ) : viewMode === 'week' ? (
                                <div className="cal-week-grid">
                                    {weekGridDays.map((wd) => {
                                        const dayEvents = eventsByDate.get(wd.iso) ?? [];
                                        const isSelected = wd.iso === selectedDate;
                                        return (
                                            <div
                                                key={wd.iso}
                                                className={`cal-week-col ${
                                                    isSelected ? 'selected' : ''
                                                }`}
                                                onClick={() => setSelectedDate(wd.iso)}
                                            >
                                                <div className="cal-week-head">
                                                    <span>{wd.dayName}</span>
                                                    <strong>
                                                        {wd.dayNum} {wd.monthShort}
                                                    </strong>
                                                </div>
                                                <div className="cal-week-events">
                                                    {dayEvents.length === 0 ? (
                                                        <small className="cal-week-empty">
                                                            No events
                                                        </small>
                                                    ) : (
                                                        dayEvents.map((ev) => {
                                                            const meta =
                                                                EVENT_TYPE_META[ev.eventType];
                                                            return (
                                                                <button
                                                                    key={ev.id}
                                                                    type="button"
                                                                    className="cal-pill-block"
                                                                    style={{
                                                                        background: meta.bg,
                                                                        color: meta.color,
                                                                    }}
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        setDetailEvent(ev);
                                                                    }}
                                                                >
                                                                    <span>{ev.title}</span>
                                                                    {ev.amount !== null && (
                                                                        <strong>
                                                                            {formatCurrency(
                                                                                ev.amount
                                                                            )}
                                                                        </strong>
                                                                    )}
                                                                </button>
                                                            );
                                                        })
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : (
                                <div className="cal-day-view">
                                    <div className="cal-day-view-head">
                                        <h3>{formatShortDate(selectedDate)}</h3>
                                        <button
                                            type="button"
                                            className="dash-btn-outline"
                                            onClick={() => openAddModal(selectedDate)}
                                            disabled={tableMissing}
                                        >
                                            <Plus size={14} />
                                            <span>Add for This Day</span>
                                        </button>
                                    </div>
                                    {selectedDayEvents.length === 0 ? (
                                        <div className="dash-empty-box">
                                            No financial events or reminders on{' '}
                                            {formatShortDate(selectedDate)}.
                                        </div>
                                    ) : (
                                        <ul className="cal-event-list">
                                            {selectedDayEvents.map((ev) => {
                                                const meta = EVENT_TYPE_META[ev.eventType];
                                                return (
                                                    <li key={ev.id} className="cal-event-row">
                                                        <div
                                                            className="cal-event-icon"
                                                            style={{
                                                                background: meta.bg,
                                                                color: meta.color,
                                                            }}
                                                        >
                                                            {renderEventIcon(ev.eventType, 16)}
                                                        </div>
                                                        <div
                                                            className="cal-event-info"
                                                            onClick={() => setDetailEvent(ev)}
                                                        >
                                                            <strong
                                                                className={
                                                                    ev.isCompleted ? 'done' : ''
                                                                }
                                                            >
                                                                {ev.title}
                                                            </strong>
                                                            <small>
                                                                {meta.label}
                                                                {ev.description
                                                                    ? ` • ${ev.description}`
                                                                    : ''}
                                                            </small>
                                                        </div>
                                                        {ev.amount !== null && (
                                                            <strong className="cal-event-amt">
                                                                {formatCurrency(ev.amount)}
                                                            </strong>
                                                        )}
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    )}
                                </div>
                            )}
                        </div>

                        {/* SELECTED DAY DETAILS PANEL */}
                        <aside className="dash-card cal-day-panel">
                            <div className="dash-card-head">
                                <div>
                                    <h3>Selected Day</h3>
                                    <small>{formatShortDate(selectedDate)}</small>
                                </div>
                                <button
                                    type="button"
                                    className="dash-link-btn"
                                    onClick={() => openAddModal(selectedDate)}
                                    disabled={tableMissing}
                                >
                                    <Plus size={13} />
                                    <span>Add</span>
                                </button>
                            </div>

                            <div className="dash-stat-list cal-day-totals">
                                <div>
                                    <span>Income</span>
                                    <strong className="income">
                                        {formatCurrency(selectedDayTotals.income)}
                                    </strong>
                                </div>
                                <div>
                                    <span>Expenses</span>
                                    <strong className="expense">
                                        {formatCurrency(selectedDayTotals.expenses)}
                                    </strong>
                                </div>
                                <div>
                                    <span>Lending</span>
                                    <strong>{formatCurrency(selectedDayTotals.lending)}</strong>
                                </div>
                                <div>
                                    <span>Repayments</span>
                                    <strong className="warn">
                                        {formatCurrency(selectedDayTotals.repayments)}
                                    </strong>
                                </div>
                                <div>
                                    <span>Savings</span>
                                    <strong className="teal">
                                        {formatCurrency(selectedDayTotals.savings)}
                                    </strong>
                                </div>
                                <div>
                                    <span>Reminders</span>
                                    <strong>{selectedDayTotals.reminders}</strong>
                                </div>
                            </div>

                            <div className="cal-panel-divider" />

                            <h4 className="cal-panel-subhead">
                                Events ({selectedDayEvents.length})
                            </h4>

                            {selectedDayEvents.length === 0 ? (
                                <div className="dash-empty-box compact">
                                    No events scheduled for this date.
                                </div>
                            ) : (
                                <ul className="cal-event-list">
                                    {selectedDayEvents.map((ev) => {
                                        const meta = EVENT_TYPE_META[ev.eventType];
                                        return (
                                            <li key={ev.id} className="cal-event-row">
                                                {ev.editable && (
                                                    <button
                                                        type="button"
                                                        className="cal-check-btn"
                                                        onClick={() => handleToggleCompleted(ev)}
                                                        aria-label={
                                                            ev.isCompleted
                                                                ? 'Mark incomplete'
                                                                : 'Mark completed'
                                                        }
                                                    >
                                                        {ev.isCompleted ? (
                                                            <CheckCircle2
                                                                size={16}
                                                                color="#059669"
                                                            />
                                                        ) : (
                                                            <Circle size={16} color="#94A3B8" />
                                                        )}
                                                    </button>
                                                )}

                                                <div
                                                    className="cal-event-info"
                                                    onClick={() => setDetailEvent(ev)}
                                                >
                                                    <strong
                                                        className={ev.isCompleted ? 'done' : ''}
                                                    >
                                                        {ev.title}
                                                    </strong>
                                                    <small style={{ color: meta.color }}>
                                                        {meta.label}
                                                        {ev.source !== 'manual'
                                                            ? ` • ${ev.source}`
                                                            : ''}
                                                    </small>
                                                </div>

                                                {ev.amount !== null && (
                                                    <strong className="cal-event-amt">
                                                        {formatCurrency(ev.amount)}
                                                    </strong>
                                                )}

                                                {ev.editable && (
                                                    <div className="cal-row-actions">
                                                        <button
                                                            type="button"
                                                            onClick={() => openEditModal(ev)}
                                                            aria-label="Edit event"
                                                        >
                                                            <Pencil size={13} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDeleteEvent(ev)}
                                                            aria-label="Delete event"
                                                        >
                                                            <Trash2 size={13} />
                                                        </button>
                                                    </div>
                                                )}
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                        </aside>
                    </section>
                </main>
            </div>

            {/* ADD / EDIT EVENT MODAL */}
            {modalOpen && (
                <div className="cal-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="cal-modal">
                        <div className="dash-card-head">
                            <h3>{editingEvent ? 'Edit Calendar Event' : 'Add Calendar Event'}</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setModalOpen(false)}
                                aria-label="Close modal"
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <form onSubmit={handleSaveEvent} className="cal-form">
                            <label>
                                Title
                                <input
                                    type="text"
                                    placeholder="e.g., Electricity Bill, Rent Reminder"
                                    value={formTitle}
                                    onChange={(e) => setFormTitle(e.target.value)}
                                    required
                                />
                            </label>

                            <label>
                                Event Type
                                <select
                                    value={formType}
                                    onChange={(e) =>
                                        setFormType(e.target.value as CalendarEventType)
                                    }
                                >
                                    {Object.values(EVENT_TYPE_META).map((meta) => (
                                        <option key={meta.id} value={meta.id}>
                                            {meta.label}
                                        </option>
                                    ))}
                                </select>
                            </label>

                            <div className="cal-form-row">
                                <label>
                                    Date
                                    <input
                                        type="date"
                                        value={formDate}
                                        onChange={(e) => setFormDate(e.target.value)}
                                        required
                                    />
                                </label>

                                <label>
                                    Amount (Optional)
                                    <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        placeholder="₹0"
                                        value={formAmount}
                                        onChange={(e) => setFormAmount(e.target.value)}
                                    />
                                </label>
                            </div>

                            <label>
                                Description (Optional)
                                <textarea
                                    rows={3}
                                    placeholder="Add notes or details..."
                                    value={formDescription}
                                    onChange={(e) => setFormDescription(e.target.value)}
                                />
                            </label>

                            {formError && <div className="cal-form-error">{formError}</div>}

                            <div className="cal-modal-actions">
                                <button
                                    type="button"
                                    className="dash-btn-outline"
                                    onClick={() => setModalOpen(false)}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="dash-btn-primary"
                                    disabled={saving}
                                >
                                    {saving
                                        ? 'Saving...'
                                        : editingEvent
                                          ? 'Update Event'
                                          : 'Save Event'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* EVENT DETAILS MODAL */}
            {detailEvent && (
                <div className="cal-modal-backdrop" role="dialog" aria-modal="true">
                    <div className="cal-modal">
                        <div className="dash-card-head">
                            <h3>Event Details</h3>
                            <button
                                type="button"
                                className="cal-close-btn"
                                onClick={() => setDetailEvent(null)}
                                aria-label="Close details"
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <div className="cal-detail-body">
                            <span
                                className="cal-detail-badge"
                                style={{
                                    background: EVENT_TYPE_META[detailEvent.eventType].bg,
                                    color: EVENT_TYPE_META[detailEvent.eventType].color,
                                }}
                            >
                                {renderEventIcon(detailEvent.eventType, 14)}
                                <span>{EVENT_TYPE_META[detailEvent.eventType].label}</span>
                            </span>

                            <h4>{detailEvent.title}</h4>
                            <p className="cal-detail-date">
                                Date: <b>{formatShortDate(detailEvent.eventDate)}</b>
                            </p>
                            {detailEvent.amount !== null && (
                                <p className="cal-detail-amount">
                                    Amount: <b>{formatCurrency(detailEvent.amount)}</b>
                                </p>
                            )}
                            {detailEvent.description && (
                                <p className="cal-detail-desc">{detailEvent.description}</p>
                            )}
                            <small className="cal-detail-source">
                                Source:{' '}
                                {detailEvent.source === 'manual'
                                    ? 'Manual Calendar Event'
                                    : `Synced from ${detailEvent.source.toUpperCase()}`}
                            </small>

                            {detailEvent.editable && (
                                <div className="cal-modal-actions">
                                    <button
                                        type="button"
                                        className="dash-btn-outline"
                                        onClick={() => handleToggleCompleted(detailEvent)}
                                    >
                                        {detailEvent.isCompleted
                                            ? 'Mark Incomplete'
                                            : 'Mark Completed'}
                                    </button>
                                    <button
                                        type="button"
                                        className="dash-btn-outline"
                                        onClick={() => openEditModal(detailEvent)}
                                    >
                                        Edit
                                    </button>
                                    <button
                                        type="button"
                                        className="dash-btn-primary"
                                        onClick={() => handleDeleteEvent(detailEvent)}
                                    >
                                        Delete
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
