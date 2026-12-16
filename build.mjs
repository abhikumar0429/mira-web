// Builds the Vercel copy of Mira from the main app (source.html, a copy of the claude.ai version).
// Run: node build.mjs   -> writes index.html and supabase/seed.sql
import { readFileSync, writeFileSync } from 'node:fs';

let s = readFileSync(new URL('./source.html', import.meta.url), 'utf8');

function rep(a, b) {
  const n = s.split(a).length - 1;
  if (n !== 1) throw new Error(`expected 1 match, found ${n}: ${a.slice(0, 80)}`);
  s = s.replace(a, () => b);
}

// 1. Load Supabase, the settings and the adapter before the app script.
const firstScript = s.indexOf('<script>');
if (firstScript < 0) throw new Error('no <script>');
s = s.slice(0, firstScript) +
  '<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.min.js"></script>\n' +
  '<script src="/api/config"></script>\n<script src="/shim.js"></script>\n' + s.slice(firstScript);

// 2. Login: real phone OTP when AUTH_MODE=phone, otherwise the demo code plus an anonymous Supabase session.
rep(`function sendOtp(){const ph=S.login.phone.replace(/\\D/g,'');if(!/^[6-9]\\d{9}$/.test(ph)){S.login.err=t('bad_phone');render();$('ph')?.focus();return}`,
  `function sendOtp(){const ph=S.login.phone.replace(/\\D/g,'');if(!/^[6-9]\\d{9}$/.test(ph)){S.login.err=t('bad_phone');render();$('ph')?.focus();return}
 if(window.MIRA?.phoneAuth){if(S.login.busy)return;S.login.busy=true;S.login.err='';MIRA.send(ph).then(()=>{Object.assign(S.login,{phone:ph,sent:true,code:'',otp:'',err:'',busy:false,until:Date.now()+30000});render();$('otp')?.focus();tick()}).catch(e=>{S.login.busy=false;S.login.err=e?.message||t('t_err');render()});return}`);

rep(`function verify(){if(S.login.otp!==S.login.code){S.login.err=t('bad_otp');render();$('otp')?.select();return}`,
  `function verify(){if(window.MIRA){if(S.login.busy)return;
  const ok=()=>{S.login.busy=false;S.authed=true;S.login={phone:'',sent:false,code:'',otp:'',until:0,err:''};try{localStorage.setItem('saathi.auth','1')}catch(e){}render();window.scrollTo(0,0);bootDb()};
  const bad=e=>{S.login.busy=false;S.login.err=e?.message&&MIRA.phoneAuth?t('bad_otp'):t('t_err');render();$('otp')?.select()};
  if(MIRA.phoneAuth){S.login.busy=true;MIRA.verify(S.login.phone,S.login.otp).then(ok,bad);return}
  if(S.login.otp!==S.login.code){S.login.err=t('bad_otp');render();$('otp')?.select();return}
  S.login.busy=true;MIRA.anon().then(ok,bad);return}
 if(S.login.otp!==S.login.code){S.login.err=t('bad_otp');render();$('otp')?.select();return}`);

// Hide the on-screen demo code when real OTP is on.
rep(`:\`<div class="alert warn">\${t('demo_code',`, `:\`\${L.code?\`<div class="alert warn">\${t('demo_code',`);
rep(`<b style="letter-spacing:2px">\${esc(L.code)}</b>\`)}</div>`, `<b style="letter-spacing:2px">\${esc(L.code)}</b>\`)}</div>\`:''}`);

// 3. Sign out of Supabase too.
rep(`if(b.id==='logout'){S.authed=false;`, `if(b.id==='logout'){S.authed=false;window.MIRA?.signOut().catch(()=>{});`);

// 4. Only count as signed in when a Supabase session exists.
rep(`S.authed=localStorage.getItem('saathi.auth')==='1'}catch(e){}`,
  `S.authed=localStorage.getItem('saathi.auth')==='1';if(window.MIRA&&!MIRA.hasSession())S.authed=false}catch(e){}`);

// 5. This copy has no web search, so don't promise web sources.
rep(`It searches your circle and your past questions first, then trusted web sources.`, `It searches your circle and your past questions first.`);
rep(`पहले आपका सर्कल और आपके पुराने सवाल खोजता है, फिर भरोसेमंद वेब स्रोत।`, `पहले आपका सर्कल और आपके पुराने सवाल खोजता है।`);

writeFileSync(new URL('./index.html', import.meta.url), s);

// Seed posts: the same sample conversations the demo shows, so the circle isn't empty.
function arr(name) {
  const m = s.match(new RegExp('const ' + name + '=(\\[[\\s\\S]*?\\]);'));
  if (!m) throw new Error('no ' + name);
  return Function('return ' + m[1])();
}
const posts = arr('SAMPLE'), replies = arr('SAMPLE_R');
const q = v => "'" + String(v).replace(/'/g, "''") + "'";
const now = '(extract(epoch from now()) * 1000)::bigint';
const rows = [];
for (const p of posts) {
  const { ago, ...d } = p;
  rows.push(`('posts', ${q(p.id)}, jsonb_set(${q(JSON.stringify(d))}::jsonb, '{ts}', to_jsonb(${now} - ${ago * 3600000})), ${now} - ${ago * 3600000})`);
}
replies.forEach((r, i) => {
  const { ago, ...d } = r; const id = 'sr' + i;
  rows.push(`('replies', ${q(id)}, jsonb_set(${q(JSON.stringify({ ...d, id }))}::jsonb, '{ts}', to_jsonb(${now} - ${ago * 3600000})), ${now} - ${ago * 3600000})`);
});
writeFileSync(new URL('./supabase/seed.sql', import.meta.url),
  '-- Optional: sample posts and replies so the circle is not empty. Run after schema.sql.\n' +
  '-- Safe to run twice: existing rows are left alone.\n' +
  'insert into public.docs (coll, id, data, ts) values\n' + rows.join(',\n') + '\non conflict (coll, id) do nothing;\n');

console.log('built index.html and supabase/seed.sql');
