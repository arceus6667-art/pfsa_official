import type { SupabaseClient } from "@supabase/supabase-js";

export async function verifiedOAuthUser(auth: SupabaseClient["auth"]) {
  // Supabase owns URL detection and the single-use PKCE exchange. Never exchange the captured code a second time.
  const initialized = await auth.initialize();
  if (initialized.error) throw initialized.error;
  const session = await auth.getSession();
  if (session.error) throw session.error;
  if (!session.data.session)
    throw Error(
      "No sign-in session was established. Return to sign in and try again in the same browser.",
    );
  const verified = await auth.getUser();
  if (verified.error) throw verified.error;
  if (!verified.data.user)
    throw Error(
      "Your sign-in session could not be verified. Return to sign in and try again.",
    );
  return verified.data.user;
}
