// Serves the public settings the page needs, read from Vercel environment variables.
// Only public values go here: the Supabase anon key is designed to be shown to browsers.
export default function handler(req, res) {
  const cfg = {
    supabaseUrl: process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '',
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
    authMode: process.env.AUTH_MODE === 'phone' ? 'phone' : 'demo',
    ai: !!process.env.ANTHROPIC_API_KEY
  };
  res.setHeader('content-type', 'application/javascript; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.status(200).send('window.MIRA_CONFIG=' + JSON.stringify(cfg) + ';');
}
