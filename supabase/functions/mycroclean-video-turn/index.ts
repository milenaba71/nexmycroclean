// Issue short-lived Cloudflare TURN credentials only to a participant in a live NEX call.
const site = "https://gestionale.mycroclean.com";
const headers = {
  "Access-Control-Allow-Origin": site,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Vary": "Origin"
};
const reply = (status, data) => new Response(JSON.stringify(data), {status, headers});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const guestProof = /^[0-9a-f]{32}$/;
const ttl = 14400;
const cache = new Map();
const inflight = new Map();

async function postJson(url, authorization, body, apikey) {
  const requestHeaders = {"Content-Type":"application/json","Authorization":authorization};
  if (apikey) requestHeaders.apikey = apikey;
  const res = await fetch(url, {method:"POST", headers:requestHeaders, body:JSON.stringify(body), signal:AbortSignal.timeout(8000)});
  if (!res.ok) return null;
  return await res.json();
}

async function generate(key, secret) {
  const result = await postJson(
    "https://rtc.live.cloudflare.com/v1/turn/keys/" + encodeURIComponent(key) + "/credentials/generate-ice-servers",
    "Bearer " + secret, {ttl}, null
  );
  if (!Array.isArray(result?.iceServers)) return null;
  const servers = [];
  for (const server of result.iceServers) {
    const urls = (Array.isArray(server.urls) ? server.urls : [server.urls]).filter(url =>
      typeof url === "string" && /^(stun:stun|turns?:turn)\.cloudflare\.com:\d+(\?transport=(udp|tcp))?$/.test(url)
    );
    if (!urls.length) continue;
    if (urls.some(url => /^turns?:/.test(url))) {
      if (typeof server.username !== "string" || !server.username || typeof server.credential !== "string" || !server.credential) continue;
      servers.push({urls, username:server.username, credential:server.credential});
    } else servers.push({urls});
  }
  return servers.some(server => server.username && server.credential) ? {iceServers:servers} : null;
}

Deno.serve(async req => {
  const origin = req.headers.get("origin");
  if (origin && origin !== site) return reply(403, {error:"ORIGIN_FORBIDDEN"});
  if (req.method === "OPTIONS") return new Response(null, {status:204, headers});
  if (req.method !== "POST") return reply(405, {error:"METHOD_NOT_ALLOWED"});
  try {
    const raw = await req.text();
    if (raw.length > 1024) return reply(400, {error:"INVALID_REQUEST"});
    let body;
    try { body = JSON.parse(raw); } catch { return reply(400, {error:"INVALID_REQUEST"}); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return reply(400, {error:"INVALID_REQUEST"});
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    if (!url || !anon) return reply(503, {error:"TURN_UNAVAILABLE"});
    const rpc = (name, args, bearer) => postJson(url + "/rest/v1/rpc/" + name, bearer, args, anon);
    let joined;
    if (body.guest === true) {
      // The one-use invitation is exchanged for a random session proof by the existing guest join RPC.
      // An invitation token alone, a guessed room ID or a logged-out user cannot obtain credentials.
      if (typeof body.session !== "string" || !guestProof.test(body.session)) return reply(403, {error:"VIDEO_FORBIDDEN"});
      joined = await rpc("laundry_video_guest", {p_action:"poll", p:{session:body.session}}, "Bearer " + anon);
    } else {
      const bearer = req.headers.get("authorization") || "";
      if (!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(bearer) || typeof body.id !== "string" || !uuid.test(body.id))
        return reply(403, {error:"VIDEO_FORBIDDEN"});
      // PostgREST verifies the user JWT. The existing app RPC also checks the active member and session.
      const member = await rpc("laundry_app", {p_action:"version", p_payload:{}}, bearer);
      if (!member?.user) return reply(403, {error:"VIDEO_FORBIDDEN"});
      joined = await rpc("laundry_video_call", {p_action:"poll", p:{id:body.id}}, bearer);
    }
    if (!joined || joined.ended || typeof joined.self !== "string" || !uuid.test(joined.self))
      return reply(403, {error:"VIDEO_FORBIDDEN"});
    const key = Deno.env.get("TURN_KEY_ID");
    const secret = Deno.env.get("TURN_KEY_API_TOKEN");
    if (!key || !/^[0-9a-f]{32}$/i.test(key) || !secret) return reply(503, {error:"TURN_UNAVAILABLE"});
    // Reuse a credential for the same live peer within a warm isolate; never share across peers.
    // Cloudflare's own API limits still apply across isolates.
    const now = Date.now(), peer = joined.self;
    for (const [id, entry] of cache) if (entry.until <= now) cache.delete(id);
    const previous = cache.get(peer);
    if (previous) return reply(200, previous.value);
    let request = inflight.get(peer);
    if (!request) {
      request = generate(key, secret);
      inflight.set(peer, request);
    }
    try {
      const value = await request;
      if (!value) return reply(502, {error:"TURN_UNAVAILABLE"});
      if (cache.size >= 256) cache.delete(cache.keys().next().value);
      cache.set(peer, {value, until:Date.now()+300000});
      return reply(200, value);
    } finally { if (inflight.get(peer) === request) inflight.delete(peer); }
  } catch {
    // Do not log request headers, guest session proofs, Cloudflare credentials or SDP.
    return reply(503, {error:"TURN_UNAVAILABLE"});
  }
});
