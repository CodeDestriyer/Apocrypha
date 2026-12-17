// Server secrets: a Vercel env var wins; otherwise the value comes from
// public.app_secrets (RLS on, no policies — service role only). Lets a secret
// be set from SQL without a Vercel redeploy. See CLAUDE.md › Secrets.
import { admin } from './supabase.js';

const cache = new Map();

export async function secret(name) {
  if (process.env[name]) return process.env[name];
  if (cache.has(name)) return cache.get(name);
  const { data, error } = await admin().from('app_secrets').select('value').eq('name', name).maybeSingle();
  if (error) throw error;
  const value = data?.value || null;
  if (value) cache.set(name, value);
  return value;
}
