import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
    ArrowDownLeft,
    ArrowLeftRight,
    BarChart3,
    BrainCircuit,
    CalendarDays,
    ChevronUp,
    ChevronsLeft,
    ChevronsRight,
    HandCoins,
    LayoutDashboard,
    LogOut,
    PiggyBank,
    Receipt,
    Settings,
    UserCheck,
    X,
} from 'lucide-react';
import { supabase } from '../services/supabase';
import { NAV_ITEMS, type NavGroup, type NavSection } from '../utils/navigation';

interface SidebarProps {
    activeNav: NavSection;
    collapsed: boolean;
    mobileOpen: boolean;
    userName: string;
    userEmail: string;
    onSelectNav: (nav: NavSection) => void;
    onCloseMobile: () => void;
    onLogout: () => void;
    onToggleCollapse?: () => void;
}

const SIDEBAR_COLLAPSE_KEY = 'monetra_sidebar_collapsed';
const NAV_GROUPS: NavGroup[] = ['WORKSPACE', 'FINANCIAL MANAGEMENT', 'PREFERENCES'];

function renderNavIcon(id: NavSection) {
    const iconProps = { size: 18, strokeWidth: 1.9, 'aria-hidden': true as const };
    switch (id) {
        case 'dashboard':
            return <LayoutDashboard {...iconProps} />;
        case 'spendly':
            return <Receipt {...iconProps} />;
        case 'lendly':
            return <HandCoins {...iconProps} />;
        case 'inflow':
            return <ArrowDownLeft {...iconProps} />;
        case 'saveora':
            return <PiggyBank {...iconProps} />;
        case 'custody':
            return <HandCoins {...iconProps} />;
        case 'convert':
            return <ArrowLeftRight {...iconProps} />;
        case 'finsight':
            return <BrainCircuit {...iconProps} />;
        case 'calendar':
            return <CalendarDays {...iconProps} />;
        case 'reports':
            return <BarChart3 {...iconProps} />;
        case 'settings':
            return <Settings {...iconProps} />;
    }
}

export default function Sidebar({
    activeNav,
    collapsed,
    mobileOpen,
    userName,
    userEmail,
    onSelectNav,
    onCloseMobile,
    onLogout,
    onToggleCollapse,
}: SidebarProps) {
    const location = useLocation();
    const profileRef = useRef<HTMLDivElement>(null);

    const [prevPropCollapsed, setPrevPropCollapsed] = useState(collapsed);
    const [localCollapsed, setLocalCollapsed] = useState<boolean>(() => {
        try {
            const saved = localStorage.getItem(SIDEBAR_COLLAPSE_KEY);
            return saved !== null ? saved === 'true' : collapsed;
        } catch {
            return collapsed;
        }
    });
    const [profileMenuOpen, setProfileMenuOpen] = useState(false);
    const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

    // Sync if parent DashboardHeader toggles the collapsed prop
    if (collapsed !== prevPropCollapsed) {
        setPrevPropCollapsed(collapsed);
        setLocalCollapsed(collapsed);
        try {
            localStorage.setItem(SIDEBAR_COLLAPSE_KEY, String(collapsed));
        } catch {
            // Ignore storage errors
        }
    }

    const effectiveCollapsed = mobileOpen ? false : localCollapsed;

    // Load authenticated user's avatar URL if present in metadata
    useEffect(() => {
        let active = true;
        supabase.auth.getUser().then(({ data }) => {
            if (!active || !data.user) return;
            const meta = data.user.user_metadata as Record<string, unknown> | undefined;
            const url = typeof meta?.avatar_url === 'string' ? meta.avatar_url : null;
            if (url) setAvatarUrl(url);
        });
        return () => {
            active = false;
        };
    }, []);

    // Lock background body scroll while mobile drawer is open
    useEffect(() => {
        if (!mobileOpen) return;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = previousOverflow;
        };
    }, [mobileOpen]);

    // Close profile menu on outside click or Escape key
    useEffect(() => {
        if (!profileMenuOpen) return;

        const handlePointerDown = (event: MouseEvent) => {
            if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
                setProfileMenuOpen(false);
            }
        };

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setProfileMenuOpen(false);
            }
        };

        document.addEventListener('mousedown', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [profileMenuOpen]);

    const handleToggleCollapse = () => {
        const next = !localCollapsed;
        setLocalCollapsed(next);
        setProfileMenuOpen(false);
        try {
            localStorage.setItem(SIDEBAR_COLLAPSE_KEY, String(next));
        } catch {
            // Ignore storage errors
        }
        onToggleCollapse?.();
    };

    const handleNavClick = (id: NavSection) => {
        setProfileMenuOpen(false);
        onSelectNav(id);
        if (mobileOpen) {
            onCloseMobile();
        }
    };

    const routeMatchedItem = NAV_ITEMS.find((item) =>
        location.pathname === item.route || location.pathname.startsWith(`${item.route}/`)
    );
    const resolvedActiveNav = routeMatchedItem ? routeMatchedItem.id : activeNav;

    const displayName = userName?.trim() || 'MONETRA User';
    const displayInitial = displayName.charAt(0).toUpperCase();

    return (
        <>
            {mobileOpen && (
                <div
                    className="dash-backdrop"
                    onClick={onCloseMobile}
                    aria-hidden="true"
                />
            )}

            <aside
                className={`dash-sidebar ${effectiveCollapsed ? 'collapsed' : ''} ${
                    mobileOpen ? 'mobile-open' : ''
                }`}
                aria-label="Sidebar Navigation"
            >
                <div className="dash-sidebar-glow" aria-hidden="true" />

                <button
                    type="button"
                    className="dash-sidebar-collapse-btn"
                    onClick={handleToggleCollapse}
                    aria-label={effectiveCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                    title={effectiveCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                >
                    {effectiveCollapsed ? (
                        <ChevronsRight size={14} strokeWidth={2.3} />
                    ) : (
                        <ChevronsLeft size={14} strokeWidth={2.3} />
                    )}
                </button>

                <div className="dash-sidebar-top">
                    <div className="dash-brand">
                        <div className="dash-brand-logo-wrap">
                            <img src="/assets/monetra-logo.png" alt="MONETRA Logo" />
                        </div>
                        {!effectiveCollapsed && (
                            <div className="dash-brand-text">
                                <strong>MONETRA</strong>
                                <span>TRACK • PLAN • GROW</span>
                            </div>
                        )}
                    </div>

                    <button
                        type="button"
                        className="dash-mobile-close"
                        onClick={onCloseMobile}
                        aria-label="Close sidebar"
                    >
                        <X size={18} />
                    </button>
                </div>

                <nav className="dash-nav" aria-label="Primary Navigation">
                    {NAV_GROUPS.map((group) => {
                        const groupItems = NAV_ITEMS.filter((item) => item.group === group);
                        return (
                            <div key={group} className="dash-nav-group">
                                {!effectiveCollapsed ? (
                                    <div className="dash-nav-section-title">{group}</div>
                                ) : (
                                    <div className="dash-nav-section-divider" aria-hidden="true" />
                                )}

                                <div className="dash-nav-group-items">
                                    {groupItems.map((item) => {
                                        const isActive = resolvedActiveNav === item.id;
                                        return (
                                            <button
                                                key={item.id}
                                                type="button"
                                                className={`dash-nav-item ${isActive ? 'active' : ''}`}
                                                onClick={() => handleNavClick(item.id)}
                                                title={
                                                    item.id === 'custody'
                                                        ? 'Custody – Money Held for Others'
                                                        : effectiveCollapsed
                                                          ? item.label
                                                          : undefined
                                                }
                                                data-tooltip={effectiveCollapsed ? item.label : undefined}
                                                aria-label={
                                                    item.id === 'custody'
                                                        ? 'Custody – Money Held for Others'
                                                        : undefined
                                                }
                                                aria-current={isActive ? 'page' : undefined}
                                            >
                                                <span className="dash-nav-icon">
                                                    {renderNavIcon(item.id)}
                                                </span>
                                                {!effectiveCollapsed && (
                                                    <span className="dash-nav-text">{item.label}</span>
                                                )}
                                                {isActive && (
                                                    <span className="dash-nav-active-dot" aria-hidden="true" />
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })}
                </nav>

                <div className="dash-sidebar-footer" ref={profileRef}>
                    {profileMenuOpen && (
                        <div
                            className={`dash-profile-menu ${
                                effectiveCollapsed ? 'collapsed-menu' : ''
                            }`}
                            role="menu"
                            aria-label="Account menu"
                        >
                            <div className="dash-profile-menu-head">
                                <strong>{displayName}</strong>
                                <small>{userEmail || 'Authenticated Account'}</small>
                            </div>
                            <button
                                type="button"
                                className="dash-profile-menu-item"
                                role="menuitem"
                                onClick={() => handleNavClick('settings')}
                            >
                                <UserCheck size={15} strokeWidth={1.9} />
                                <span>Profile &amp; Settings</span>
                            </button>
                            <button
                                type="button"
                                className="dash-profile-menu-item danger"
                                role="menuitem"
                                onClick={() => {
                                    setProfileMenuOpen(false);
                                    onLogout();
                                }}
                            >
                                <LogOut size={15} strokeWidth={1.9} />
                                <span>Logout</span>
                            </button>
                        </div>
                    )}

                    <button
                        type="button"
                        className={`dash-sidebar-user-btn ${profileMenuOpen ? 'open' : ''}`}
                        onClick={() => setProfileMenuOpen((prev) => !prev)}
                        aria-expanded={profileMenuOpen}
                        aria-haspopup="menu"
                        title={effectiveCollapsed ? `${displayName} — Account menu` : undefined}
                        data-tooltip={effectiveCollapsed ? displayName : undefined}
                    >
                        <div className="dash-sidebar-avatar">
                            {avatarUrl ? (
                                <img src={avatarUrl} alt={displayName} />
                            ) : (
                                displayInitial
                            )}
                            <span className="dash-avatar-status" aria-hidden="true" />
                        </div>

                        {!effectiveCollapsed && (
                            <>
                                <div className="dash-sidebar-user-meta">
                                    <strong>{displayName}</strong>
                                    <small>{userEmail || 'Personal Account'}</small>
                                </div>
                                <ChevronUp
                                    size={15}
                                    className={`dash-profile-chevron ${
                                        profileMenuOpen ? 'rotated' : ''
                                    }`}
                                    aria-hidden="true"
                                />
                            </>
                        )}
                    </button>
                </div>
            </aside>
        </>
    );
}
