// Ask AI: checks the caller is a signed-in Mira user, then asks Claude.
// The Claude API key lives only here, in the ANTHROPIC_API_KEY environment variable.
import Anthropic from '@anthropic-ai/sdk';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const client = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null;

// Small per-instance limit so one account can't run up the bill during a demo.
const recent = new Map();
function tooMany(uid) {
  const now = Date.now();
  const list = (recent.get(uid) || []).filter(t => now - t < 60_000);
  list.push(now);
  recent.set(uid, list);
  return list.length > 8;
}

async function signedInUser(req) {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ') || !SUPABASE_URL) return null;
  const r = await fetch(SUPABASE_URL + '/auth/v1/user', {
    headers: { authorization: auth, apikey: SUPABASE_ANON_KEY }
  });
  if (!r.ok) return null;
  const u = await r.json();
  return u?.id || null;
}

export default async function handler(req, res) {
  // Open /api/ask in a browser to see what is set up (no secrets are shown).
  if (req.method === 'GET') {
    return res.status(200).json({
      claude_key_set: !!process.env.ANTHROPIC_API_KEY,
      supabase_url_set: !!SUPABASE_URL,
      supabase_anon_key_set: !!SUPABASE_ANON_KEY,
      auth_mode: process.env.AUTH_MODE || 'demo',
      note: 'If a value is false, add it in Vercel > Settings > Environment Variables, then Redeploy.'
    });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!client) return res.status(503).json({ error: 'AI is not set up', code: 'sampling_disabled' });

  const uid = await signedInUser(req);
  if (!uid) return res.status(401).json({ error: 'Sign in first', code: 'not_granted' });
  if (tooMany(uid)) return res.status(429).json({ error: 'Too many questions, wait a minute', code: 'rate_limited' });

  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.slice(0, 60000) : '';
  if (!prompt.trim()) return res.status(400).json({ error: 'Empty question' });

  try {
    const response = await client.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 2000,
      output_config: { effort: 'low' },
      messages: [{ role: 'user', content: prompt }]
    });
    if (response.stop_reason === 'refusal') return res.status(200).json({ refused: true, text: '' });
    const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('').trim();
    return res.status(200).json({ text });
  } catch (err) {
    console.error('Ask AI failed:', err?.status, err?.message);
    if (err instanceof Anthropic.RateLimitError) return res.status(429).json({ error: 'AI is busy', code: 'rate_limited' });
    if (err instanceof Anthropic.AuthenticationError) return res.status(503).json({ error: 'AI key is wrong', code: 'sampling_disabled' });
    if (err instanceof Anthropic.APIError) return res.status(502).json({ error: 'AI error: ' + (err.status || '') + ' ' + String(err.message || '').slice(0, 160), code: 'error' });
    return res.status(500).json({ error: 'Server error', code: 'error' });
  }
}
