import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    AlertCircle,
    BrainCircuit,
    RefreshCw,
} from 'lucide-react';
import DashboardHeader from '../components/DashboardHeader';
import Sidebar from '../components/Sidebar';
import FinSightAssistant from '../components/finsight/FinSightAssistant';
import FinSightComparisonTab from '../components/finsight/FinSightComparisonTab';
import {
    FinSightHealthTab,
    FinSightInsightsTab,
} from '../components/finsight/FinSightHealthAndInsights';
import {
    FinSightOverviewTab,
    FinSightSpendingTab,
} from '../components/finsight/FinSightOverviewAndSpending';
import { fetchFinSightDataset, type FinSightRawDataset } from '../services/finsightService';
import { loadCachedPreferences } from '../services/settingsService';
import { supabase } from '../services/supabase';
import {
    computeFinancialSummary,
    type DashboardDataset,
} from '../utils/financialCalculations';
import {
    buildAiFinancialContext,
    computeFinancialHealthScore,
    computeFinancialPredictions,
    computeFinSightOverview,
    computePeriodComparison,
    computeSmartInsights,
    computeSpendingAnalysis,
    getAllAvailableMonths,
    getPresetDateRange,
    toLocalIsoDate,
    type FinSightComparisonMode,
    type FinSightDatePreset,
} from '../utils/finsightAnalytics';
import type { NavSection } from '../utils/navigation';
import '../styles/dashboard.css';
import '../styles/spendly.css';
import '../styles/finsight.css';

type FinSightTab =
    | 'overview'
    | 'spending'
    | 'comparison'
    | 'insights'
    | 'health'
    | 'assistant';

const FINSIGHT_TABS: { id: FinSightTab; label: string }[] = [
    { id: 'overview', label: 'Financial Overview' },
    { id: 'spending', label: 'Spending Analysis' },
    { id: 'comparison', label: 'Monthly Comparison' },
    { id: 'insights', label: 'Smart Insights' },
    { id: 'health', label: 'Financial Health' },
    { id: 'assistant', label: 'AI Financial Assistant' },
];

const DATE_PRESETS: { id: FinSightDatePreset; label: string }[] = [
    { id: 'this_week', label: 'This Week' },
    { id: 'this_month', label: 'This Month' },
    { id: 'last_month', label: 'Last Month' },
    { id: 'last_3_months', label: 'Last 3 Months' },
    { id: 'last_6_months', label: 'Last 6 Months' },
    { id: 'this_year', label: 'This Year' },
    { id: 'custom', label: 'Custom Date Range' },
];

const EMPTY_DASH: DashboardDataset = {
    accounts: [],
    transactions: [],
    lendings: [],
    savingsGoals: [],
};

const EMPTY_RAW: FinSightRawDataset = {
    dashboard: EMPTY_DASH,
    lendingRecords: [],
    lendingRepayments: [],
    savingsGoals: [],
    savingsTransactions: [],
    custodyPeople: [],
    custodyLoans: [],
    custodyRepayments: [],
    custodyTransactions: [],
    expenseCategories: [],
    calendarEvents: [],
    monthlyBudgetLimit: 0,
};

export default function FinSight() {
    const navigate = useNavigate();

    const [userId, setUserId] = useState('');
    const [userEmail, setUserEmail] = useState('');
    const [userName, setUserName] = useState('User');
    const [sidebarCollapsed, setSidebarCollapsed] = useState(
        () => loadCachedPreferences().sidebar_collapsed_default
    );
    const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

    const [activeTab, setActiveTab] = useState<FinSightTab>('overview');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [rawData, setRawData] = useState<FinSightRawDataset>(EMPTY_RAW);

    // Date range state (used cleanly in Overview & Spending Analysis)
    const today = useMemo(() => new Date(), []);
    const [datePreset, setDatePreset] = useState<FinSightDatePreset>('this_month');
    const [customStart, setCustomStart] = useState(() => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
    });
    const [customEnd, setCustomEnd] = useState(() => toLocalIsoDate(new Date()));

    // Comparison controls
    const [comparisonMode, setComparisonMode] =
        useState<FinSightComparisonMode>('current_vs_prev_month');
    const [compMonthA, setCompMonthA] = useState(() => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    });
    const [compMonthB, setCompMonthB] = useState(() => {
        const d = new Date();
        const prev = new Date(d.getFullYear(), d.getMonth() - 1, 1);
        return `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
    });

    const loadAll = useCallback(async (uid: string) => {
        setLoading(true);
        setError(null);
        const { dataset, error: fetchErr } = await fetchFinSightDataset(uid);
        if (fetchErr) setError(fetchErr);
        setRawData(dataset);
        setLoading(false);
    }, []);

    useEffect(() => {
        let active = true;
        supabase.auth.getUser().then(({ data }) => {
            if (!active) return;
            const u = data.user;
            if (!u) {
                navigate('/login', { replace: true });
                return;
            }
            const metaName =
                (u.user_metadata?.full_name as string | undefined) ||
                u.email?.split('@')[0] ||
                'User';
            setUserId(u.id);
            setUserEmail(u.email ?? '');
            setUserName(metaName);
            void loadAll(u.id);
        });
        return () => {
            active = false;
        };
    }, [navigate, loadAll]);

    const handleLogout = async () => {
        await supabase.auth.signOut();
        navigate('/login', { replace: true });
    };

    const handleToggleSidebar = () => {
        if (typeof window !== 'undefined' && window.innerWidth <= 900) {
            setMobileDrawerOpen((prev) => !prev);
        } else {
            setSidebarCollapsed((prev) => !prev);
        }
    };

    const handleSelectNav = (nav: NavSection) => {
        setMobileDrawerOpen(false);
        if (nav === 'finsight') return;
        if (nav === 'calendar') navigate('/calendar');
        else if (nav === 'spendly') navigate('/spendly');
        else if (nav === 'lendly') navigate('/lendly');
        else if (nav === 'inflow') navigate('/inflow');
        else if (nav === 'saveora') navigate('/saveora');
        else if (nav === 'custody') navigate('/custody');
        else if (nav === 'convert') navigate('/convert');
        else if (nav === 'reports') navigate('/reports');
        else if (nav === 'settings') navigate('/settings');
        else navigate('/dashboard', { state: { section: nav } });
    };

    const dashSummary = useMemo(
        () => computeFinancialSummary(rawData.dashboard),
        [rawData.dashboard]
    );

    const activeRange = useMemo(
        () => getPresetDateRange(datePreset, customStart, customEnd, today),
        [datePreset, customStart, customEnd, today]
    );

    const availableMonths = useMemo(() => getAllAvailableMonths(rawData), [rawData]);

    const overview = useMemo(
        () => computeFinSightOverview(rawData, activeRange, today),
        [rawData, activeRange, today]
    );

    const spendingAnalysis = useMemo(
        () => computeSpendingAnalysis(rawData, activeRange, today),
        [rawData, activeRange, today]
    );

    const comparison = useMemo(
        () =>
            computePeriodComparison(
                rawData,
                comparisonMode,
                compMonthA,
                compMonthB,
                today
            ),
        [rawData, comparisonMode, compMonthA, compMonthB, today]
    );

    const insights = useMemo(
        () => computeSmartInsights(rawData, today),
        [rawData, today]
    );

    const healthScore = useMemo(
        () => computeFinancialHealthScore(rawData, today),
        [rawData, today]
    );

    const predictions = useMemo(
        () => computeFinancialPredictions(rawData, today),
        [rawData, today]
    );

    const aiContext = useMemo(
        () => buildAiFinancialContext(rawData, today),
        [rawData, today]
    );

    const showDateFilterBar = activeTab === 'overview' || activeTab === 'spending';

    return (
        <div
            className={`dash-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}
        >
            <Sidebar
                activeNav="finsight"
                collapsed={sidebarCollapsed}
                mobileOpen={mobileDrawerOpen}
                userName={userName}
                userEmail={userEmail}
                onSelectNav={handleSelectNav}
                onCloseMobile={() => setMobileDrawerOpen(false)}
                onLogout={handleLogout}
                onToggleCollapse={handleToggleSidebar}
            />

            <div className="dash-main">
                <DashboardHeader
                    userName={userName}
                    userEmail={userEmail}
                    collapsed={sidebarCollapsed}
                    pendingLending={dashSummary.totalPendingLending}
                    upcomingPayments={dashSummary.upcomingPayments}
                    onToggleSidebar={handleToggleSidebar}
                    onLogout={handleLogout}
                    onOpenSettings={() => navigate('/settings')}
                />

                <main className="dash-content fs-content">
                    <div className="sp-header-row">
                        <div>
                            <h1 className="sp-page-title fs-title-with-icon">
                                <BrainCircuit size={21} /> FinSight — Smart Financial Insights
                            </h1>
                            <p className="sp-page-sub">
                                UNDERSTAND YOUR MONEY. MAKE SMARTER DECISIONS. • Read-only live
                                analytics across your MONETRA accounts
                            </p>
                        </div>

                        <div className="sp-header-actions">
                            <button
                                type="button"
                                className="dash-btn-outline"
                                onClick={() => userId && void loadAll(userId)}
                                disabled={loading}
                            >
                                <RefreshCw size={15} className={loading ? 'sp-spin' : ''} />{' '}
                                Refresh Data
                            </button>
                        </div>
                    </div>

                    {error && (
                        <div className="dash-banner error">
                            <AlertCircle size={17} />
                            <span>{error}</span>
                        </div>
                    )}

                    {/* Module Navigation Tabs */}
                    <div className="sp-tabs" role="tablist" aria-label="FinSight Sections">
                        {FINSIGHT_TABS.map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                role="tab"
                                aria-selected={activeTab === tab.id}
                                className={`sp-tab ${activeTab === tab.id ? 'active' : ''}`}
                                onClick={() => setActiveTab(tab.id)}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>

                    {/* Date Filter Bar for Overview & Spending Analysis */}
                    {showDateFilterBar && (
                        <div className="dash-card fs-filter-bar">
                            <div className="fs-mode-pills">
                                {DATE_PRESETS.map((p) => (
                                    <button
                                        key={p.id}
                                        type="button"
                                        className={`sp-pill ${datePreset === p.id ? 'active' : ''}`}
                                        onClick={() => setDatePreset(p.id)}
                                    >
                                        {p.label}
                                    </button>
                                ))}
                            </div>

                            {datePreset === 'custom' && (
                                <div className="fs-custom-date-row">
                                    <label>
                                        <span>FROM</span>
                                        <input
                                            type="date"
                                            value={customStart}
                                            onChange={(e) => setCustomStart(e.target.value)}
                                        />
                                    </label>
                                    <label>
                                        <span>TO</span>
                                        <input
                                            type="date"
                                            value={customEnd}
                                            onChange={(e) => setCustomEnd(e.target.value)}
                                        />
                                    </label>
                                </div>
                            )}

                            {!activeRange.isValid && activeRange.error && (
                                <div className="fs-range-error">{activeRange.error}</div>
                            )}
                        </div>
                    )}

                    {loading ? (
                        <div className="dash-loading">
                            <div className="dash-spinner" />
                            <span>Analyzing your MONETRA financial records…</span>
                        </div>
                    ) : (
                        <>
                            {activeTab === 'overview' && (
                                <FinSightOverviewTab
                                    overview={overview}
                                    rangeLabel={activeRange.label}
                                    onNavigate={(route) => navigate(route)}
                                />
                            )}

                            {activeTab === 'spending' && (
                                <FinSightSpendingTab
                                    analysis={spendingAnalysis}
                                    rangeLabel={activeRange.label}
                                />
                            )}

                            {activeTab === 'comparison' && (
                                <FinSightComparisonTab
                                    mode={comparisonMode}
                                    onChangeMode={setComparisonMode}
                                    monthA={compMonthA}
                                    monthB={compMonthB}
                                    onChangeMonthA={setCompMonthA}
                                    onChangeMonthB={setCompMonthB}
                                    availableMonths={availableMonths}
                                    comparison={comparison}
                                />
                            )}

                            {activeTab === 'insights' && (
                                <FinSightInsightsTab
                                    insights={insights}
                                    onNavigate={(route) => navigate(route)}
                                />
                            )}

                            {activeTab === 'health' && (
                                <FinSightHealthTab
                                    health={healthScore}
                                    predictions={predictions}
                                    onNavigate={(route) => navigate(route)}
                                />
                            )}

                            {activeTab === 'assistant' && (
                                <FinSightAssistant context={aiContext} userName={userName} />
                            )}
                        </>
                    )}
                </main>
            </div>
        </div>
    );
}
