import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL ?? "";
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY ?? "";

export const configured = Boolean(url && anon);

const emptyStorage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};

function makeClient(persist: boolean): SupabaseClient {
  return createClient(url || "http://127.0.0.1:54321", anon || "missing-key", {
    auth: persist
      ? {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
          storageKey: "absc370-instructor",
        }
      : {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storage: emptyStorage,
        },
  });
}

/** Instructor pages. Session stays on this browser. */
export const instructorClient = makeClient(true);

/**
 * Scoring calls. This client never sends an instructor session, so a class
 * code cannot inherit instructor powers from a signed-in browser.
 */
export const scorerClient = makeClient(false);
