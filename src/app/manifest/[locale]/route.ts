/** /manifest/en and /manifest/bg, built once. Why one per language: src/lib/pwa/manifest.ts. */
import { SUPPORTED_LOCALES, type SupportedLocale } from '@/i18n/config';
import { buildManifest } from '@/lib/pwa/manifest';

export const dynamic = 'force-static';
export const dynamicParams = false;
export const generateStaticParams = () => SUPPORTED_LOCALES.map((locale) => ({ locale }));

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ locale: string }> }
): Promise<Response> {
  const { locale } = await params;
  return Response.json(buildManifest(locale as SupportedLocale), {
    headers: { 'Content-Type': 'application/manifest+json' },
  });
}
