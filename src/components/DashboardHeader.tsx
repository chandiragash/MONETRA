import { useState } from 'react';
import { Bell, LogOut, Menu } from 'lucide-react';
import { formatCurrency, type UpcomingPaymentItem } from '../utils/financialCalculations';

interface DashboardHeaderProps {
    userName: string;
    userEmail: string;
    collapsed: boolean;
    pendingLending: number;
    upcomingPayments: UpcomingPaymentItem[];
    onToggleSidebar: () => void;
    onLogout: () => void;
    onOpenSettings: () => void;
}

export default function DashboardHeader({
    userName,
    userEmail,
    pendingLending,
    upcomingPayments,
    onToggleSidebar,
    onLogout,
    onOpenSettings,
}: DashboardHeaderProps) {
    const [showNotifications, setShowNotifications] = useState(false);
    const [showProfileMenu, setShowProfileMenu] = useState(false);

    const formattedDate = new Date().toLocaleDateString('en-IN', {
        weekday: 'long',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
    });

    const hasAlerts = pendingLending > 0 || upcomingPayments.length > 0;

    return (
        <header className="dash-topbar">
            <div className="dash-topbar-left">
                <button
                    type="button"
                    className="dash-menu-btn dash-mobile-toggle"
                    onClick={onToggleSidebar}
                    aria-label="Open navigation menu"
                >
                    <Menu size={18} />
                </button>

                <div className="dash-greeting">
                    <h1>Welcome back, {userName}</h1>
                    <p>{formattedDate}</p>
                </div>
            </div>

            <div className="dash-topbar-right">
                <div className="dash-icon-wrap">
                    <button
                        type="button"
                        className="dash-icon-btn"
                        onClick={() => {
                            setShowNotifications((prev) => !prev);
                            setShowProfileMenu(false);
                        }}
                        aria-label="Notifications"
                        aria-expanded={showNotifications}
                    >
                        <Bell size={18} strokeWidth={1.9} />
                        {hasAlerts && <span className="dash-dot" />}
                    </button>

                    {showNotifications && (
                        <div className="dash-dropdown" role="menu">
                            <strong>Notifications</strong>
                            {hasAlerts ? (
                                <div className="dash-notif-list">
                                    {pendingLending > 0 && (
                                        <p>
                                            Pending lending recovery:{' '}
                                            <b>{formatCurrency(pendingLending)}</b>
                                        </p>
                                    )}
                                    {upcomingPayments.slice(0, 3).map((item) => (
                                        <p key={item.id}>
                                            {item.title} — {formatCurrency(item.amount)}
                                        </p>
                                    ))}
                                </div>
                            ) : (
                                <p>No upcoming alerts or pending reminders.</p>
                            )}
                        </div>
                    )}
                </div>

                <div className="dash-icon-wrap">
                    <button
                        type="button"
                        className="dash-avatar"
                        onClick={() => {
                            setShowProfileMenu((prev) => !prev);
                            setShowNotifications(false);
                        }}
                        aria-label="Profile menu"
                        aria-expanded={showProfileMenu}
                    >
                        {userName.charAt(0).toUpperCase()}
                    </button>

                    {showProfileMenu && (
                        <div className="dash-dropdown" role="menu">
                            <strong>{userName}</strong>
                            <p>{userEmail || 'Authenticated User'}</p>
                            <div className="dash-dropdown-actions">
                                <button
                                    type="button"
                                    className="dash-dropdown-secondary"
                                    onClick={() => {
                                        setShowProfileMenu(false);
                                        onOpenSettings();
                                    }}
                                >
                                    Settings
                                </button>
                                <button
                                    type="button"
                                    className="dash-dropdown-primary"
                                    onClick={onLogout}
                                >
                                    <LogOut size={14} />
                                    <span>Sign Out</span>
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </header>
    );
}
