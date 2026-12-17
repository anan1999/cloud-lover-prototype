const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// Run a private copy, with no project .env, production database or external calls.
const root = fs.mkdtempSync(path.join(os.tmpdir(), "samantha-memory-"));
const nativeFetch = global.fetch;
let server, origin;
before(async () => {
  for (const file of ["server.js", "index.html", "memories.html", "voice-utils.js"]) {
    fs.copyFileSync(path.join(__dirname, "..", file), path.join(root, file));
  }
  process.env = { NODE_ENV: "development", PROVIDER_ORDER: "grounded" };
  global.fetch = async () => { throw new Error("Offline memory test"); };
  server = require(path.join(root, "server.js"));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = "http://127.0.0.1:" + server.address().port;
});

after(async () => {
  global.fetch = nativeFetch;
  if (server) await new Promise(resolve => server.close(resolve));
  fs.rmSync(root, { recursive: true, force: true });
});

const endpoint = "/api/user/memories";
const old = "使用者偏好：我喜歡用紫色風車當例子。";
const replacement = "使用者偏好：我喜歡用藍色小船當例子。";
const question = "你還記得我比較喜歡哪種回答方式嗎？";

async function account() {
  let cookie = "";
  const credentials = { email: randomUUID() + "@example.com", password: randomUUID() };
  async function api(url, body, status = 200) {
    const res = await nativeFetch(origin + url, {
      method: body ? "POST" : "GET", headers: { cookie, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(5000)
    });
    if (res.headers.has("set-cookie")) cookie = res.headers.get("set-cookie").split(";")[0];
    const data = await res.json();
    assert.equal(res.status, status, url + " " + (data.error || ""));
    return data;
  }
  const chat = (user_input, stale = {}) => api("/api/cloud-lover/chat", {
    provider_mode: "grounded", skip_naturalize: true, allow_mock_fallback: false,
    messages: [{ role: "user", content: JSON.stringify({ user_input, ...stale }) }]
  });
  await api("/api/auth/register", credentials);
  return { api, chat, async login() {
    await api("/api/auth/logout", {});
    return api("/api/auth/login", credentials);
  } };
}

for (const action of ["update", "do_not_mention", "incorrect", "delete", "clear"]) {
  test(action + " survives login, stale chat context and stale profile sync", async () => {
    const { api, chat, login } = await account();
    const { memories: [entry] } = await api(endpoint, { action: "create", content: old });
    assert.match((await chat(question)).reply, /紫色風車/);
    await api(endpoint, { action, id: entry.id, content: replacement });
    const active = action === "update" ? [replacement] : [];
    const session = await login();
    assert.deepEqual(session.memories, active);
    assert.ok(session.messages.length >= 2, "history should stay readable");
    assert.deepEqual((await api("/api/user/profile", { memories: [old] })).memories, active);
    const result = await chat(question, {
      long_term_memory: [old], recent_conversation: [{ role: "user", content: old }],
      conversation_summary: old, samantha_brain: { summary: old }, memory_context: { preferences: [old] }
    });
    assert.equal(result.debug.provider, "grounded");
    assert.doesNotMatch(JSON.stringify(result), /紫色風車/);
    assert.match(result.reply, action === "update" ? /藍色小船/ : /沒有足夠|不確定/);
    assert.deepEqual(result.active_memories, active);
    const list = (await api(endpoint)).memories;
    if (action === "delete" || action === "clear") {
      assert.deepEqual(list, []);
      await api(endpoint, { action: "update", id: entry.id, content: old }, 400);
      await api(endpoint, { action: "restore", id: entry.id }, 400);
    } else {
      assert.equal(list.length, 1);
      if (action !== "update") {
        await api(endpoint, { action: "update", id: entry.id, content: replacement });
        assert.deepEqual((await api(endpoint + "?active=1")).memories, []);
        await api(endpoint, { action: "restore", id: entry.id });
        assert.match((await chat(question)).reply, /藍色小船/);
      }
      assert.equal(list[0].status, { update: "active", do_not_mention: "muted", incorrect: "incorrect" }[action]);
    }
  });
}

test("expired items stay out of chat while other active memories survive", async () => {
  const { api, chat } = await account();
  await api(endpoint, { content: old, expires_at: "2020-01-01T00:00:00Z" });
  await api(endpoint, { content: replacement });
  assert.deepEqual((await api(endpoint + "?active=1")).memories.map(item => item.content), [replacement]);
  const result = await chat(question);
  assert.match(result.reply, /藍色小船/);
  assert.doesNotMatch(JSON.stringify(result), /紫色風車/);
});

test("changes are account scoped and unrelated memories remain usable", async () => {
  const a = await account(), b = await account();
  const { memories: [entry] } = await a.api(endpoint, { content: old });
  await a.api(endpoint, { content: replacement });
  await b.api(endpoint, { action: "delete", id: entry.id }, 400);
  assert.equal((await a.api(endpoint)).memories.length, 2);
  await a.api(endpoint, { action: "do_not_mention", id: entry.id });
  assert.match((await a.chat(question)).reply, /藍色小船/);
  assert.doesNotMatch(JSON.stringify(await b.chat(question)), /紫色風車|藍色小船/);
});

test("clearing resets inferred preferences even without a saved row", async () => {
  const { api, chat } = await account();
  await chat("我不喜歡紫色風車，今天有點煩。");
  assert.match(JSON.stringify((await api("/api/auth/me")).samantha_brain), /紫色風車/);
  await api(endpoint, { action: "clear" });
  assert.doesNotMatch(JSON.stringify((await api("/api/auth/me")).samantha_brain), /紫色風車/);
  assert.doesNotMatch(JSON.stringify(await chat(question)), /紫色風車/);
});

test("public pages load while internal files stay private", async () => {
  for (const [url, expected] of [["/", 200], ["/memories.html", 200], ["/voice-utils.js", 200],
    ["/server.js", 404], ["/.local-db.json", 404]]) {
    const response = await nativeFetch(origin + url, { signal: AbortSignal.timeout(5000) });
    await response.body.cancel();
    assert.equal(response.status, expected, url);
  }
});
