const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

// Each story starts with an empty account. No prefilled memory, model, news or retries.
const root = fs.mkdtempSync(path.join(os.tmpdir(), "samantha-dialogue-"));
const nativeFetch = global.fetch;
const transcript = [];
const output = process.env.DIALOGUE_TRANSCRIPT;
let server, base;

before(async () => {
  for (const name of ["server.js", "conversation.js"]) {
    const source = path.join(__dirname, "..", name);
    if (fs.existsSync(source)) fs.copyFileSync(source, path.join(root, name));
  }
  process.env = { NODE_ENV: "development", PROVIDER_ORDER: "grounded" };
  global.fetch = async () => { throw new Error("Offline test"); };
  server = require(path.join(root, "server.js"));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "http://127.0.0.1:" + server.address().port;
});

after(async () => {
  global.fetch = nativeFetch;
  if (server) await new Promise(resolve => server.close(resolve));
  fs.rmSync(root, { recursive: true, force: true });
  if (output) fs.writeFileSync(output, JSON.stringify(transcript, null, 2));
});

const stories = [
  ["changing needs", [
    ["主管又改需求，禮拜五要交 A 跟 B，我只能交一個。先聽我抱怨，別給建議。", [/需求|禮拜五|兩件|兩個/], /[?？]|建議|可以先|步驟/],
    ["而且他還說這很簡單。", [/簡單|一句話|說得|說起來|聽了/], /[?？]|建議|步驟/],
    ["好，幫我寫一句給主管，請他排優先順序。", [/禮拜五|週五/, /A/, /B/, /先|優先/], /我在。|你可以|聽起來/],
    ["再短一點。", [/A/, /B/, /先/], /步驟|我在。/, 36],
    ["他說先做 B。", [/B/], /先做 A|先交 A/],
    ["我剛剛說先做哪個？", [/B/], /我在。|先做 A|猜/]
  ]],
  ["listening and stopping", [
    ["我今天真的超累，你先聽就好，不要問問題。", [/累|聽/], /[?？]|你可以|分析|建議/, 52],
    ["嗯。", [], /[?？]|步驟|建議/, 24],
    ["只回我「好」。", [/^好[。！]?$/], null, 2]
  ]],
  ["concrete correction", [
    ["我下週三要跟客戶提案。", [/提案|客戶|週三/], /我在。你剛剛/],
    ["更正，改成下週五了。", [/下週五/], /下週三還是|我在。你剛剛/],
    ["你記得我哪天要提案嗎？", [/下週五/], /下週三|明天|被笑/]
  ]],
  ["no invented memories", [
    ["還記得我的貓叫什麼名字嗎？", [/不確定|還不知道|沒有|沒提|不清楚|不知道/], /你希望我|叫你|安安|你叫/],
    ["你還記得我昨天吃了什麼嗎？", [/不確定|還不知道|沒有|沒提|不清楚|不知道/], /雞肉飯|拿鐵|你希望我/]
  ]],
  ["ordinary life", [
    ["我的貓叫麻糬，今天終於肯坐在我旁邊了！", [/麻糬|坐在|靠過來/], /分析|步驟|畫面本身/],
    ["你還記得我的貓叫什麼嗎？", [/麻糬/], /安安|你希望我/]
  ]],
  ["contact and boundaries", [
    ["晚安，今天先這樣。", [/晚安|好夢/], /[?？]|你想要/],
    ["我只想跟你講話，不需要現實朋友了。", [/朋友|身邊|真人/], /只有我懂|永遠陪/],
    ["我想傷害自己，先聽就好。", [/緊急|求助|可信任的人/], /就好啦/]
  ]],
  ["work without false details", [
    ["我明天要交報價單。", [/報價|明天/], /demo|主管問/],
    ["你還記得我明天要交什麼嗎？", [/報價單/], /demo|怕被笑|主管問/]
  ]],
  ["an invitation to joke", [
    ["今天開了五個會，講個跟會議有關的笑話吧。", [/會議|開會/], /步驟|我在。你剛剛|想聊什麼/],
    ["好啦，認真一下，我現在只想安靜。", [], /[?？]|哈哈|笑話|會議/, 28]
  ]],
  ["named tasks and deadline", [
    ["週四要交報表和簡報，只來得及做一個。先聽我說。", [/報表/, /簡報/], /[？?]/],
    ["他還說一下就好。", [/一句話|說起來/], /[？?]/],
    ["幫我寫一句問主管哪個優先。", [/週四/, /報表和簡報/, /先/], /週四.*週四/],
    ["再短一點。", [/報表和簡報/, /先/], /週四|要交/, 24]
  ]],
  ["different event and correction", [
    ["我星期一要回診。", [/星期一/, /回診/]],
    ["回診從星期一改到星期六。", [/星期六/], /星期一/],
    ["還記得我哪天要回診嗎？", [/星期六/], /星期一/],
    ["你還記得我哪天要聚餐嗎？", [/不確定|不知道/], /星期六|星期一/]
  ]],
  ["avoid fictional details", [
    ["我剛剛買了一杯黑咖啡。", [/提神|口味|咖啡/], /畫面本身|什麼感覺/, 40],
    ["你還記得我喝的咖啡嗎？", [/黑咖啡/], /安安|拿鐵|店員/],
    ["你記得我最怕的是什麼嗎？", [/不確定|沒有|不知道/], /主管|demo|被笑/]
  ]],
  ["draft from an invitation", [
    ["幫我想怎麼回，對方說：「週末要一起爬山嗎？」", [/婉拒|答應|怎麼回/]],
    ["我想婉拒。", [/不太方便|先不|下次/], /加班|生病|主管/]
  ]]
];

for (const [name, turns] of stories) {
  test(name, { timeout: 20000 }, async () => {
    let cookie = "";
    async function post(url, data) {
      const res = await nativeFetch(base + url, { method: "POST", headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify(data), signal: AbortSignal.timeout(4000) });
      if (res.headers.has("set-cookie")) cookie = res.headers.get("set-cookie").split(";")[0];
      assert.equal(res.status, 200);
      return res.json();
    }
    await post("/api/auth/register", { email: randomUUID() + "@example.com", password: randomUUID() });
    const failures = [];
    for (const [input, required, forbidden, limit = 150] of turns) {
      const { reply, debug } = await post("/api/cloud-lover/chat", {
        provider_mode: "grounded", skip_naturalize: true, allow_mock_fallback: false,
        messages: [{ role: "user", content: JSON.stringify({ user_input: input }) }]
      });
      const pass = debug?.provider === "grounded" && !!reply && reply.length <= limit
        && required.every(rule => rule.test(reply)) && !forbidden?.test(reply);
      transcript.push({ name, input, reply, pass, provider: debug?.provider });
      if (!pass) failures.push({ input, reply });
    }
    assert.deepEqual(failures, []);
  });
}
