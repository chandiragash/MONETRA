
import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (!supabaseUrl || !supabasePublishableKey) {
    throw new Error('Supabase environment variables are missing. Check your .env files.')
}

// Log which Supabase instance we're connecting to (dev debugging)
if (import.meta.env.DEV) {
    console.log('Supabase URL:', supabaseUrl)
}

export const supabase = createClient(
    supabaseUrl,
    supabasePublishableKey,
    {
        auth: {
            // Automatically detect and exchange tokens from the URL hash
            // fragment (e.g. #access_token=...&type=recovery). This is
            // critical for the password reset flow to work.
            detectSessionInUrl: true,
            // Persist the session in localStorage so the token survives
            // page refreshes during the reset flow.
            persistSession: true,
            // Use implicit flow — the recovery link will contain the token
            // directly in the URL hash fragment, which the Supabase client
            // detects automatically.
            flowType: 'implicit',
        },
    }
)
