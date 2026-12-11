/**
 * GET /api/health/backend - which backend THIS BUILD talks to.
 *
 * NEXT_PUBLIC_* values are written into the code when the app is built, so the
 * environment of a running server does not tell. On 2026-12-11 a build wired to
 * production was started with a local environment, and a test script signed in on
 * production. Scripts that are meant to be local ask here first (scripts/local-only/
 * guard.mjs). It answers from memory: no call to Supabase or Redis.
 *
 * Nothing here is secret: the address is in every page the app serves.
 */
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json({
    supabase: process.env.NEXT_PUBLIC_SUPABASE_URL ?? null,
    redis: Boolean(process.env.UPSTASH_REDIS_REST_URL),
  });
}
