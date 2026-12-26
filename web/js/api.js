// greatride – חיבור ל-Supabase (התחברות, רכיבות, מסלולים וספירות)
let sb = null;

export function init(cfg) {
  const ok = cfg && cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY &&
    !/YOUR-/.test(cfg.SUPABASE_URL + cfg.SUPABASE_ANON_KEY) && window.supabase;
  if (ok) sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  return !!sb;
}
export const enabled = () => !!sb;

function check({ data, error }) { if (error) throw error; return data; }

export async function getSession() {
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session;
}
export function onAuth(cb) { if (sb) sb.auth.onAuthStateChange((_e, s) => cb(s)); }
export async function signIn(email) {
  check(await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } }));
}
export async function signOut() { if (sb) await sb.auth.signOut(); }

export async function edgeCounts() {
  if (!sb) return new Map();
  const obj = check(await sb.rpc('edge_counts_12m')) || {};
  return new Map(Object.entries(obj));
}

export async function submitRide(r) {
  return check(await sb.rpc('submit_ride', {
    p_name: r.name, p_ridden_at: r.ridden_at, p_length: r.length, p_climb: r.climb,
    p_duration: r.duration, p_shared: r.shared, p_source: r.source, p_edges: r.edges
  }));
}
export async function myRides() {
  return check(await sb.from('rides').select('id,name,ridden_at,length_m,shared,source')
    .order('ridden_at', { ascending: false }).limit(50));
}
export async function setRideShared(id, shared) { check(await sb.from('rides').update({ shared }).eq('id', id)); }
export async function deleteRide(id) { check(await sb.from('rides').delete().eq('id', id)); }

export async function savePlan(p) {
  return check(await sb.from('plans').insert({ name: p.name, data: p.data, length_m: p.length_m }).select('id').single());
}
export async function myPlans(uid) {
  return check(await sb.from('plans').select('id,name,data,length_m,is_public,created_at')
    .eq('user_id', uid).order('created_at', { ascending: false }).limit(100));
}
export async function publicPlans() {
  return check(await sb.from('plans').select('id,name,data,length_m').eq('is_public', true).limit(300));
}
export async function setPlanPublic(id, v) { check(await sb.from('plans').update({ is_public: v }).eq('id', id)); }
export async function deletePlan(id) { check(await sb.from('plans').delete().eq('id', id)); }

export async function isAdmin(uid) {
  const { data } = await sb.from('admins').select('user_id').eq('user_id', uid).maybeSingle();
  return !!data;
}
export async function getLevel(uid) {
  const { data } = await sb.from('profiles').select('level').eq('id', uid).maybeSingle();
  return data ? data.level : null;
}
export async function setLevel(uid, level) {
  check(await sb.from('profiles').upsert({ id: uid, level }));
}
