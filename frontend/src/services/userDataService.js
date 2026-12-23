import { supabase, isSupabaseConfigured } from './supabaseClient';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function mapContactRowToClient(row) {
  return {
    id: row.id,
    clientKey: row.client_key || row.id,
    name: row.name,
    relationship: row.relationship || '',
    phone: row.phone || '',
    email: row.email || '',
    priority: row.priority || 'Primary',
    status: row.status || 'Active'
  };
}

function mapPhraseRowToClient(row) {
  return {
    id: row.id,
    clientKey: row.client_key || row.id,
    phrase: row.phrase,
    condition: row.condition,
    action: row.action,
    enabled: Boolean(row.enabled)
  };
}

/**
 * Safely loads user data from Supabase and performs an idempotent one-time
 * migration of existing localStorage contacts, phrases, and sensitivity.
 * Existing localStorage data is preserved until migration is confirmed.
 */
export async function loadAndMigrateUserData(userId, { localContacts, localPhrases, localSensitivity }) {
  if (!supabase || !isSupabaseConfigured || !userId) {
    return null;
  }

  const migrationKey = `raksha_supabase_migrated_${userId}`;
  const alreadyMigrated = localStorage.getItem(migrationKey) === 'true';

  const [contactsRes, phrasesRes, prefsRes] = await Promise.all([
    supabase.from('trusted_contacts').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
    supabase.from('secret_phrases').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
    supabase.from('user_preferences').select('*').eq('user_id', userId).maybeSingle()
  ]);

  if (contactsRes.error || phrasesRes.error || prefsRes.error) {
    const errMsg = contactsRes.error?.message || phrasesRes.error?.message || prefsRes.error?.message;
    throw new Error(errMsg || 'Failed to load user data from Supabase');
  }

  let contacts = contactsRes.data || [];
  let phrases = phrasesRes.data || [];
  let prefs = prefsRes.data || null;
  let migrated = false;

  if (!alreadyMigrated) {
    let migrationOk = true;

    if (contacts.length === 0 && Array.isArray(localContacts) && localContacts.length > 0) {
      const payload = localContacts.map((c, idx) => ({
        user_id: userId,
        client_key: String(c.clientKey || c.id || `contact-${idx}`),
        name: String(c.name || 'Trusted Contact').slice(0, 120),
        relationship: c.relationship || '',
        phone: c.phone || '',
        email: c.email ? c.email.trim().replace(/\.com\.com$/i, '.com') : '',
        priority: c.priority || 'Primary',
        status: c.status === 'Disabled' ? 'Disabled' : 'Active'
      }));

      const { data: insertedContacts, error } = await supabase
        .from('trusted_contacts')
        .upsert(payload, { onConflict: 'user_id,client_key' })
        .select('*');

      if (error) {
        migrationOk = false;
      } else if (insertedContacts) {
        contacts = insertedContacts;
        migrated = true;
      }
    }

    if (phrases.length === 0 && Array.isArray(localPhrases) && localPhrases.length > 0) {
      const payload = localPhrases.map((p, idx) => ({
        user_id: userId,
        client_key: String(p.clientKey || p.id || `phrase-${idx}`),
        phrase: String(p.phrase || '').trim(),
        condition: String(p.condition || 'Phrase detected once'),
        action: String(p.action || 'Activate Silent Alert & Notify Trusted Contacts'),
        enabled: p.enabled !== false
      })).filter((p) => p.phrase);

      if (payload.length > 0) {
        const { data: insertedPhrases, error } = await supabase
          .from('secret_phrases')
          .upsert(payload, { onConflict: 'user_id,client_key' })
          .select('*');

        if (error) {
          migrationOk = false;
        } else if (insertedPhrases) {
          phrases = insertedPhrases;
          migrated = true;
        }
      }
    }

    if (!prefs && Number.isFinite(localSensitivity)) {
      const bounded = Math.min(90, Math.max(15, Math.round(localSensitivity)));
      const { data: insertedPref, error } = await supabase
        .from('user_preferences')
        .upsert({ user_id: userId, threshold_sensitivity: bounded }, { onConflict: 'user_id' })
        .select('*')
        .single();

      if (error) {
        migrationOk = false;
      } else if (insertedPref) {
        prefs = insertedPref;
        migrated = true;
      }
    }

    if (migrationOk) {
      localStorage.setItem(migrationKey, 'true');
    }
  }

  return {
    contacts: contacts.length > 0 ? contacts.map(mapContactRowToClient) : null,
    phrases: phrases.length > 0 ? phrases.map(mapPhraseRowToClient) : null,
    sensitivity: prefs?.threshold_sensitivity ?? null,
    migrated
  };
}

export async function syncContactsToSupabase(userId, updatedContacts) {
  if (!supabase || !isSupabaseConfigured || !userId) return updatedContacts;

  const { data: existingRows } = await supabase
    .from('trusted_contacts')
    .select('id')
    .eq('user_id', userId);

  const keepIds = new Set(updatedContacts.filter((c) => UUID_REGEX.test(String(c.id))).map((c) => c.id));
  const idsToDelete = (existingRows || []).map((r) => r.id).filter((id) => !keepIds.has(id));

  if (idsToDelete.length > 0) {
    await supabase.from('trusted_contacts').delete().eq('user_id', userId).in('id', idsToDelete);
  }

  const upsertRows = updatedContacts.map((c, idx) => ({
    ...(UUID_REGEX.test(String(c.id)) ? { id: c.id } : {}),
    user_id: userId,
    client_key: String(c.clientKey || c.id || `contact-${idx}`),
    name: String(c.name || 'Trusted Contact').slice(0, 120),
    relationship: c.relationship || '',
    phone: c.phone || '',
    email: c.email ? c.email.trim().replace(/\.com\.com$/i, '.com') : '',
    priority: c.priority || 'Primary',
    status: c.status === 'Disabled' ? 'Disabled' : 'Active',
    updated_at: new Date().toISOString()
  }));

  const { data, error } = await supabase
    .from('trusted_contacts')
    .upsert(upsertRows, { onConflict: 'user_id,client_key' })
    .select('*')
    .order('created_at', { ascending: true });

  if (error) {
    console.warn('Supabase contacts sync warning:', error.message);
    return updatedContacts;
  }

  return (data || []).map(mapContactRowToClient);
}

export async function syncPhrasesToSupabase(userId, updatedPhrases) {
  if (!supabase || !isSupabaseConfigured || !userId) return updatedPhrases;

  const { data: existingRows } = await supabase
    .from('secret_phrases')
    .select('id')
    .eq('user_id', userId);

  const keepIds = new Set(updatedPhrases.filter((p) => UUID_REGEX.test(String(p.id))).map((p) => p.id));
  const idsToDelete = (existingRows || []).map((r) => r.id).filter((id) => !keepIds.has(id));

  if (idsToDelete.length > 0) {
    await supabase.from('secret_phrases').delete().eq('user_id', userId).in('id', idsToDelete);
  }

  const upsertRows = updatedPhrases.map((p, idx) => ({
    ...(UUID_REGEX.test(String(p.id)) ? { id: p.id } : {}),
    user_id: userId,
    client_key: String(p.clientKey || p.id || `phrase-${idx}`),
    phrase: String(p.phrase || '').trim(),
    condition: String(p.condition || 'Phrase detected once'),
    action: String(p.action || 'Activate Silent Alert & Notify Trusted Contacts'),
    enabled: p.enabled !== false,
    updated_at: new Date().toISOString()
  }));

  const { data, error } = await supabase
    .from('secret_phrases')
    .upsert(upsertRows, { onConflict: 'user_id,client_key' })
    .select('*')
    .order('created_at', { ascending: true });

  if (error) {
    console.warn('Supabase phrases sync warning:', error.message);
    return updatedPhrases;
  }

  return (data || []).map(mapPhraseRowToClient);
}

export async function syncSensitivityToSupabase(userId, value) {
  if (!supabase || !isSupabaseConfigured || !userId) return;
  const bounded = Math.min(90, Math.max(15, Math.round(Number(value) || 60)));
  const { error } = await supabase
    .from('user_preferences')
    .upsert(
      { user_id: userId, threshold_sensitivity: bounded, updated_at: new Date().toISOString() },
      { onConflict: 'user_id' }
    );
  if (error) {
    console.warn('Supabase sensitivity sync warning:', error.message);
  }
}
