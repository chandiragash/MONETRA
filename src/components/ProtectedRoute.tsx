import { useEffect, useState, type ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { supabase } from '../services/supabase';
import { isInitialPreloaderVisible } from '../utils/preloader';

interface ProtectedRouteProps {
    children: ReactNode;
}

export default function ProtectedRoute({ children }: ProtectedRouteProps) {
    const [checking, setChecking] = useState(true);
    const [authenticated, setAuthenticated] = useState(false);

    useEffect(() => {
        let active = true;

        const verifySession = async () => {
            const { data, error } = await supabase.auth.getSession();
            if (!active) return;

            setAuthenticated(!error && !!data.session);
            setChecking(false);
        };

        const {
            data: { subscription },
        } = supabase.auth.onAuthStateChange((_event, session) => {
            if (!active) return;
            setAuthenticated(!!session);
            setChecking(false);
        });

        verifySession();

        return () => {
            active = false;
            subscription.unsubscribe();
        };
    }, []);

    if (checking) {
        if (isInitialPreloaderVisible()) {
            return <div style={{ minHeight: '100vh', background: '#080D1B' }} />;
        }
        return (
            <div
                style={{
                    minHeight: '100vh',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: '#F4F7FB',
                    color: '#101827',
                    fontFamily: 'Inter, system-ui, sans-serif',
                    fontSize: '14px',
                    fontWeight: 600,
                }}
            >
                Loading MONETRA...
            </div>
        );
    }

    if (!authenticated) {
        return <Navigate to="/login" replace />;
    }

    return <>{children}</>;
}
