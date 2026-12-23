const { createClient } = require('@supabase/supabase-js');

let cachedClient = null;
let cachedConfigKey = '';

function isSupabaseConfigured() {
  const url = (process.env.SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return Boolean(url && serviceKey && !url.includes('your_supabase'));
}

function getSupabaseAdmin() {
  if (!isSupabaseConfigured()) {
    return null;
  }

  const url = process.env.SUPABASE_URL.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY.trim();
  const configKey = `${url}::${serviceKey.slice(0, 12)}`;

  if (!cachedClient || cachedConfigKey !== configKey) {
    cachedClient = createClient(url, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false
      }
    });
    cachedConfigKey = configKey;
  }

  return cachedClient;
}

async function verifyAccessToken(accessToken) {
  if (!accessToken || typeof accessToken !== 'string') {
    return { user: null, error: 'Missing access token' };
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return { user: null, error: 'Supabase is not configured on the backend' };
  }

  const { data, error } = await supabase.auth.getUser(accessToken.trim());
  if (error || !data?.user) {
    return { user: null, error: error?.message || 'Invalid or expired session token' };
  }

  return { user: data.user, error: null };
}

module.exports = {
  isSupabaseConfigured,
  getSupabaseAdmin,
  verifyAccessToken
};
