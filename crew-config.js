// The crew connection (Supabase project "Fitness Tracker"). Only crews use it; everything else stays on the phone.
// The publishable (anon) key is safe here: it can only call the crew functions in supabase/crew.sql,
// and each crew can only be reached with its code. NEVER put the service key in this file.
// While the key is empty, the Crew tab says "not connected yet" and the rest of the app works as before.
export const CREW_SERVER = {
  url: "https://dkccnqzrheiwdsgnyywo.supabase.co",
  publishableKey: "sb_publishable_8BBr-TlZoepI18f5q7TGYw_ooVudW-k",
};
