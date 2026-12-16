/**
 * Supabase Server Client
 * Story 1.2: Supabase Project Setup and Database Schema
 *
 * This client is used for server-side operations (Server Components, API routes).
 * It handles cookies properly for Next.js server environments.
 */

import { createServerClient } from '@supabase/ssr';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import type { Database } from '@/types/database.types';

/**
 * Creates a Supabase client for use in server components and API routes
 *
 * This client properly handles cookies in Next.js 15+ server environment,
 * ensuring authentication state is maintained across requests.
 *
 * @returns Promise resolving to Supabase client instance with type-safe database schema
 *
 * @example
 * ```typescript
 * // In a server component
 * import { createClient } from '@/lib/supabase/server';
 *
 * export default async function Page() {
 *   const supabase = await createClient();
 *   const { data } = await supabase.from('transactions').select('*');
 *   return <div>{JSON.stringify(data)}</div>;
 * }
 * ```
 *
 * @example
 * ```typescript
 * // In an API route
 * import { createClient } from '@/lib/supabase/server';
 *
 * export async function GET(request: Request) {
 *   const supabase = await createClient();
 *   const { data, error } = await supabase.from('categories').select('*');
 *   return Response.json({ data });
 * }
 * ```
 */
export const createClient = async () => {
  const cookieStore = await cookies();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // The publishable key (sb_publishable_...), and nothing else: the legacy anon
  // key is disabled for this project, and a fallback to it once let a missing
  // key ship a site that could not sign in. next.config.ts refuses to build
  // without it.
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      'Missing Supabase credentials. Ensure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are set.'
    );
  }

  return createServerClient<Database>(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // swallow-ok: Next.js throws when a Server Component sets a cookie during
          // render. That is Supabase's documented SSR case: src/middleware.ts refreshes
          // the session cookies on every page request, so nothing is lost here.
        }
      },
    },
  });
};

/**
 * Creates a Supabase admin client with service role privileges
 *
 * This client bypasses Row Level Security (RLS) policies and should ONLY be used
 * for server-side operations that require elevated permissions, such as:
 * - Generating AI insights for users
 * - Administrative operations
 * - Batch processing
 *
 * ⚠️ WARNING: Never expose this client to the browser or use it for user-facing operations
 *
 * @returns Supabase admin client instance with service role privileges
 *
 * @example
 * ```typescript
 * // In insight generation service
 * import { createServiceRoleClient } from '@/lib/supabase/server';
 *
 * export async function generateInsights(userId: string) {
 *   const supabase = createServiceRoleClient();
 *   // This bypasses RLS and can insert insights for any user
 *   await supabase.from('insights').insert({ user_id: userId, ... });
 * }
 * ```
 */
export const createServiceRoleClient = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // Modern secret key (sb_secret_...) preferred: independently rotatable and
  // rejected with 401 if ever used from a browser. Legacy service_role JWT
  // stays as the fallback until the migration completes (legacy keys work
  // until end of 2026). `||` not `??`: empty string must fall through.
  const supabaseServiceRoleKey =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseServiceRoleKey) {
    throw new Error(
      'Missing Supabase service credentials. Ensure NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY (or legacy SUPABASE_SERVICE_ROLE_KEY) are set in environment variables.'
    );
  }

  return createSupabaseClient<Database>(supabaseUrl, supabaseServiceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
};
