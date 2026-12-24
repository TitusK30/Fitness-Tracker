// Sends the notifications that are due (supabase/push.sql decides which ones), or one test to one phone.
// "Verify JWT" is off on purpose: it checks its own callers. The schedule has a password, a phone has its id and secret.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const database = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const APP_URL = "https://titusk30.github.io/Fitness-Tracker/"; // push services want a contact for the sender
const SECONDS_TO_KEEP_TRYING = 2 * 60 * 60;                    // a phone that is off gets it if it is back within 2 hours

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type, apikey, authorization",
  "access-control-allow-methods": "POST, OPTIONS",
};
const answer = (content: unknown, status = 200) =>
  new Response(JSON.stringify(content), { status, headers: { ...CORS_HEADERS, "content-type": "application/json" } });

async function callDatabase(functionName: string, functionArguments = {}) {
  const { data, error } = await database.rpc(functionName, functionArguments);
  if (error) throw new Error(`${functionName}: ${error.message}`);
  return data;
}

// The key pair is made here the first time and kept in Supabase Vault, so nobody ever has to see it.
async function readKeys() {
  const keys = await callDatabase("push_read_keys");
  if (keys.push_private_key) return keys;
  const newPair = webpush.generateVAPIDKeys();
  await callDatabase("push_store_key_pair", { p_public: newPair.publicKey, p_private: newPair.privateKey });
  return callDatabase("push_read_keys");
}

type Phone = { endpoint: string; p256dh: string; auth: string };

// Returns { isSent } or { isSent: false, status, message }.
async function send(phone: Phone, message: { title: string; body: string; tag: string }) {
  try {
    await webpush.sendNotification({ endpoint: phone.endpoint, keys: { p256dh: phone.p256dh, auth: phone.auth } }, JSON.stringify(message), { TTL: SECONDS_TO_KEEP_TRYING, urgency: "high", timeout: 10000 });
    return { isSent: true };
  } catch (error) {
    const { statusCode, body, message: reason } = error as { statusCode?: number; body?: string; message?: string };
    return { isSent: false, status: statusCode ?? 0, message: String(body || reason).slice(0, 200) };
  }
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const keys = await readKeys();
    webpush.setVapidDetails(APP_URL, keys.push_public_key, keys.push_private_key);

    const { test } = await request.json().catch(() => ({}));
    if (test) {
      const [phone] = await callDatabase("push_find_phone", { p_id: String(test.id), p_secret: String(test.secret) });
      if (!phone) return answer({ isSent: false, message: "The server does not know this phone yet. Turn notifications off and on." });
      return answer(await send(phone, { title: "It works 💪", body: "Notifications are on for this phone.", tag: "test" }));
    }

    if (!keys.push_cron_password || request.headers.get("x-cron-password") !== keys.push_cron_password) return answer({ message: "no" }, 401);
    const dueMessages = await callDatabase("push_due");
    const results = await Promise.all(dueMessages.map(async (due: Phone & { phone_id: string; keys: string[]; title: string; body: string; tag: string }) => {
      const result = await send(due, { title: due.title, body: due.body, tag: due.tag });
      const isGone = result.status === 404 || result.status === 410;
      const shouldTryAgain = !result.isSent && (result.status === 0 || result.status === 429 || result.status! >= 500);
      if (!result.isSent) console.error("not sent", due.tag, result.status, result.message);
      if (!shouldTryAgain) await callDatabase("push_finish", { p_id: due.phone_id, p_keys: due.keys, p_is_gone: isGone });
      return result.isSent;
    }));
    return answer({ due: results.length, sent: results.filter(Boolean).length });
  } catch (error) {
    console.error(error);
    return answer({ isSent: false, message: "The server had a problem. Try again in a minute." }, 500);
  }
});
