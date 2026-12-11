-- =============================================================================
-- A new account's language is the one the person signed up in (Niki, 2026-12-11).
--
-- handle_new_user() stored language 'en' for everybody. Pushes are written in that
-- language, so somebody who signed up in Bulgarian got them in English until they
-- used the language switch.
--
-- Email sign-up: our page sends its language as user metadata (`locale`, see
-- src/lib/auth/emailLocale.ts), and it is stored here.
-- Google: the account is made before our app sees the person. Nothing is known, so
-- NOTHING IS STORED: an absent language means "not known", never "English". The
-- sign-in callback then stores the app's language, only while none is stored. The
-- provider check matters: a provider's metadata can carry a `locale` of its own,
-- which is the language of that account, not of our app.
--
-- EXISTING ACCOUNTS ARE NOT TOUCHED. Production, read-only, 2026-12-11: 3 accounts;
-- the 2 with 'en' have no recorded sign-up language, so the data cannot tell
-- whether it was ever right.
--
-- APPLY-FIRST: the deployed app reads an absent language as English, which is what
-- it got until now. CREATE OR REPLACE keeps the trigger and the grants from 038.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.user_profiles (id, preferences)
  VALUES (
    NEW.id,
    jsonb_build_object(
      'currency_format', 'EUR',
      'date_format', 'MM/DD/YYYY',
      'onboarding_completed', false
    )
    -- The app's languages: src/i18n/config.ts. The metadata comes from the browser,
    -- so anything else is ignored. A new language is added in both places
    -- (signup-language.rls.test.ts signs up in each one).
    || CASE
         WHEN NEW.raw_app_meta_data->>'provider' = 'email'
          AND NEW.raw_user_meta_data->>'locale' IN ('en', 'bg')
         THEN jsonb_build_object('language', NEW.raw_user_meta_data->>'locale')
         ELSE '{}'::jsonb
       END
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$function$;
