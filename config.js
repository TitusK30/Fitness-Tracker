// Supabase connection settings.
// Find both values in Supabase: Project Settings > API.
// The anon (public) key is safe in the browser because row-level security guards every table.
// NEVER put the service_role key here.
export const SUPABASE_PROJECT_URL = "https://YOUR-PROJECT-ID.supabase.co";
export const SUPABASE_ANON_PUBLIC_KEY = "YOUR-ANON-PUBLIC-KEY";

// Supabase password sign-in needs an email-shaped login, so a username becomes
// "username@<this domain>". Nothing is ever sent to it. Change it only if Supabase rejects it.
export const USERNAME_LOGIN_DOMAIN = "example.com";
