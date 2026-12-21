export type NavSection =
    | 'dashboard'
    | 'spendly'
    | 'lendly'
    | 'inflow'
    | 'saveora'
    | 'custody'
    | 'convert'
    | 'finsight'
    | 'calendar'
    | 'reports'
    | 'settings';

export type NavGroup = 'WORKSPACE' | 'FINANCIAL MANAGEMENT' | 'PREFERENCES';

export interface NavItemConfig {
    id: NavSection;
    label: string;
    description: string;
    group: NavGroup;
    route: string;
}

export const NAV_ITEMS: NavItemConfig[] = [
    {
        id: 'dashboard',
        label: 'Dashboard',
        description: 'Complete financial overview',
        group: 'WORKSPACE',
        route: '/dashboard',
    },
    {
        id: 'calendar',
        label: 'Calendar',
        description: 'View financial transactions, repayments, and custom reminders by date.',
        group: 'WORKSPACE',
        route: '/calendar',
    },
    {
        id: 'spendly',
        label: 'Spendly',
        description: 'Manage daily expenses, categories, and cash or bank deductions.',
        group: 'FINANCIAL MANAGEMENT',
        route: '/spendly',
    },
    {
        id: 'lendly',
        label: 'Lendly',
        description: 'Track money lent to others, pending amounts, and return dates.',
        group: 'FINANCIAL MANAGEMENT',
        route: '/lendly',
    },
    {
        id: 'inflow',
        label: 'Inflow',
        description: 'Record general received money and loan repayments.',
        group: 'FINANCIAL MANAGEMENT',
        route: '/inflow',
    },
    {
        id: 'saveora',
        label: 'Saveora',
        description: 'Manage reserved savings and track your savings goals.',
        group: 'FINANCIAL MANAGEMENT',
        route: '/saveora',
    },
    {
        id: 'custody',
        label: 'Custody',
        description: 'Custody – Money Held for Others: keep entrusted funds separate from personal income, savings, and spendable money.',
        group: 'FINANCIAL MANAGEMENT',
        route: '/custody',
    },
    {
        id: 'convert',
        label: 'Account ↔ Cash',
        description: 'Convert balances between Account (Bank) and Cash Wallet with audit history.',
        group: 'FINANCIAL MANAGEMENT',
        route: '/convert',
    },
    {
        id: 'finsight',
        label: 'FinSight',
        description: 'Understand your money with spending analysis, financial health score, and AI insights.',
        group: 'FINANCIAL MANAGEMENT',
        route: '/finsight',
    },
    {
        id: 'reports',
        label: 'History & Reports',
        description: 'Search transactions, filter dates, and export financial reports.',
        group: 'FINANCIAL MANAGEMENT',
        route: '/reports',
    },
    {
        id: 'settings',
        label: 'Settings',
        description: 'Manage profile, currency, security, and preferences.',
        group: 'PREFERENCES',
        route: '/settings',
    },
];
