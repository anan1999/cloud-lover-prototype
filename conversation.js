"use strict";

// A short-lived plan for the current turn. Use only user statements from the
// supplied, privacy-filtered history as evidence. Never learn from a question.
const dateWord = /(?:上上|下下|上|下|這|本)?(?:週|周|星期|禮拜)[一二三四五六日天]|大後天|後天|明天|今天|昨天|(?:\d{1,2}月)?\d{1,2}日/;
const eventWord = /面試|提案|簡報|開會|會議|聚餐|報告|考試|發表會|演講|回診|旅行|出差|試講|搬家|比賽|驗收|展示|約會|答辯|見客戶/;
const listenOnly = /先聽|聽我說|聽我講|聽就好|只想.{0,5}(?:抱怨|碎念|說說|吐槽|發牢騷|安靜|講講)|(?:先別|不要|別|不用|不想聽).{0,5}(?:分析|建議|解法|解決|追問|問問題|講道理|列步驟)/;
const asksForHelp = /幫我|怎麼辦|該怎麼|怎麼回|想聽.{0,3}建議|可以給我|來想辦法|幫忙|請寫/;
const correction = /更正|改成|改到|延到|延後到|提前到|改口|說錯|改為/;
const question = /[?？]|記得|哪天|哪個|什麼|叫什麼|幾號|嗎[。！]?$/;
const pet = /(貓咪|貓|狗狗|小狗|狗|兔子|鸚鵡|倉鼠|柴犬|毛孩)/;
const clean = s => String(s || "").trim().replace(/^使用者(?:剛剛提到|提到|說)[：:]?/, "");
const match = (text, pattern) => text.match(pattern)?.[0] || "";
const latest = (list, pattern) => list.find(text => pattern.test(text)) || "";

function scheduleDate(text) {
  const revised = text.split(correction).at(-1);
  return match(revised, dateWord) || match(text, dateWord);
}

function extractSchedule(lines, subject) {
  let pending = "";
  for (const line of lines) {
    const when = scheduleDate(line);
    const what = match(line, eventWord);
    if (what && subject && what !== subject) {
      pending = "";
      continue;
    }
    if (/取消|不去了|不辦了/.test(line)) return null;
    if (!what && when && correction.test(line) && !pending) pending = when;
    if (what && (pending || when)) return { what, when: pending || when };
  }
  return null;
}

function deliverables(lines) {
  for (const line of lines) {
    if (!/做|交|完成|處理|趕|需求|項目|優先/.test(line)) continue;
    const pair = line.match(/(?:交付|處理|完成|要交|要做|做完|交|做|兩項是|需求是)\s*([A-Za-z0-9一-龥_-]{1,16}?)\s*(?:跟|和|與|、|以及|或)\s*([A-Za-z0-9一-龥_-]{1,16}?)(?=[，。！、,\s]|兩|都|只能|$)/);
    if (pair && pair[1] !== pair[2]) return { a: pair[1], b: pair[2], due: match(line, dateWord),
      limited: /只能|只夠|只來得及|來不及|趕不完|做不完|沒辦法|不可能|最多/.test(line) };
  }
  return null;
}

function planTurn(conversation) {
  const input = clean(conversation.user_input);
  const history = (conversation.recent_conversation || []).filter(m => m.role === "user")
    .map(m => clean(m.content || m.text)).filter(Boolean).reverse();
  const facts = [...history, ...(conversation.long_term_memory || []).map(clean)]
    .filter(text => text && !question.test(text));
  const previous = history[0] || "";
  const plan = (action, text, instruction, strict = false) => ({ action, text, instruction, strict });
  const quiet = text => plan("listen", text, "短短回應具體處境，不追問、不分析、不建議。", true);
  const recall = text => plan("recall", text, "只用已確認的資料回答，未提及就說不知道。", true);
  const exact = input.match(/只(?:要)?回(?:覆)?我?[「『" ]*(好|嗯|我聽到了|聽到了|我在|收到|晚安|好喔)[」』"。！! ]*$/);
  if (exact) return quiet(exact[1] + "。");
  if (/^(?:好啦|好|嗯|那)?[，, ]*(?:晚安|先睡了|我要睡了|先這樣|先不聊了)(?:[，,。！!～~ ].*)?$/.test(input) && !asksForHelp.test(input)) {
    return quiet(/睡|晚安/.test(input) ? "晚安，祝你睡個好覺。" : "好，先聊到這裡。");
  }
  if (/只想安靜|安靜一下|讓我靜一靜|先不用說話/.test(input)) return quiet("好，我先安靜。");
  if (/^(嗯+|唉+|喔+|好|是啊|真的|對啊|對)[。！!～~ ]*$/.test(input) && history.slice(0, 3).some(t => listenOnly.test(t))) {
    return quiet("嗯，我在聽。");
  }
  const continuing = /^(而且|然後|更扯|還有|結果|他還|她還|最煩)/.test(input) && history.slice(0, 3).some(t => listenOnly.test(t));
  if ((listenOnly.test(input) || continuing) && !/只問我一個|先回答|幫我(?:寫|回|改|整理)|只回我你聽到了/.test(input)) {
    if (/改.{0,4}(?:需求|規格)|又.{0,4}加.{0,4}(?:需求|工作)/.test(input)) {
      const day = match(input, dateWord);
      return quiet(day ? "都要趕" + day + "了，需求還在改。光是想到又要重弄就很煩。" : "需求又變了，前面花的時間好像都不算數。難怪會煩。");
    }
    const tasks = deliverables([input]);
    if (tasks?.limited) return quiet(tasks.a + "跟" + tasks.b + "都要交，時間卻只夠做一件。光是卡在中間就夠累了。");
    if (/很簡單|一下就好|很快吧|很容易/.test(input)) return quiet("說起來只要一句話，真的要動手做的人卻是你。");
    if (/累|沒電|好疲/.test(input)) return quiet("累成這樣，還要把事情講清楚也很費力。慢慢說，我在聽。");
    if (/煩|氣|委屈|不爽/.test(input)) return quiet("這口氣真的很難吞。你說，我聽。");
    return quiet(continuing ? "嗯，你繼續說。" : "好，我聽。想從哪裡講都行。");
  }
  if (/再來一個|再說一個|再講一個/.test(input) && /笑話|逗我笑/.test(previous)) {
    return plan("humor", "我跟鬧鐘說，明天讓我自然醒。它說，沒問題，我會自然地響。", "接續上一則，換個不同的短笑話。");
  }
  if (/(?:講|說|來|給).{0,10}(?:笑話|冷笑話)|逗我笑/.test(input) && !/不要|別|難過|喪禮|過世/.test(input)) {
    const joke = /會議|開會/.test(input)
      ? "會議最後，大家終於有了共識。「這件事，我們下次開會再決定。」"
      : /工程師|程式/.test(input) ? "工程師說他只要五分鐘就能修好。五分鐘後，他修正了預估時間。"
      : "為什麼電梯很會安慰人？因為它知道大家都有上上下下的時候。";
    return plan("humor", joke, "使用者想聽一個短笑話，拿情境開玩笑，不取笑本人。");
  }
  const animal = match(input, pet);
  const species = name => name.replace("貓咪", "貓").replace(/小狗|狗狗/, "狗");
  const petName = text => text.match(/(?:貓咪|貓|狗狗|小狗|狗|兔子|鸚鵡|倉鼠|柴犬|毛孩)(?:的名字是|名字叫|名叫|叫做|叫)\s*([一-龥A-Za-z0-9_-]{1,12})(?=[，,。！!\s]|$)/)?.[1];
  if (animal && /叫什麼|叫啥|名字|叫哪/.test(input) && question.test(input)) {
    const name = facts.filter(t => species(match(t, pet)) === species(animal)).map(petName).find(Boolean);
    return recall(name ? "你說牠叫" + name + "。" : "我還不知道你家" + animal + "的名字。");
  }
  if (animal && petName(input) && !question.test(input)) {
    const name = petName(input);
    if (/終於|第一次/.test(input) && /坐|靠|抱|摸|蹭/.test(input)) {
      return plan("share", name + "主動靠過來的那一刻，你是不是連動都捨不得動？", "跟著分享這件小事的喜悅。");
    }
    return plan("share", "原來牠叫" + name + "！牠平常是什麼個性？", "記清楚寵物和人的名字，接著聊寵物。");
  }
  const what = match(input, eventWord);
  const when = scheduleDate(input);
  if (what && /哪天|幾號|什麼時候|星期幾|禮拜幾|週幾/.test(input) && /我|記得|剛剛/.test(input)) {
    const event = extractSchedule(facts, what);
    return recall(event ? "你最後說的時間是" + event.when + "，要" + what + "。" : "我還不確定" + what + "的時間。");
  }
  if (when && correction.test(input) && !question.test(input)) {
    const event = what || match(previous, eventWord) || (correction.test(previous) && match(history[1] || "", eventWord));
    if (event) return plan("correction", "好，" + event + "改到" + when + "了。", "以更正後的日期為準，不宣稱行事曆已更新。", true);
  }
  if (what && when && /要|預計|安排|排在/.test(input) && !question.test(input) && !/累|緊張|擔心|不要|焦慮|幫我|壓力|取消|不想/.test(input)) {
    const followUp = /回診/.test(what) ? "有想好要跟醫生確認的事嗎？"
      : /聚餐|約會|旅行/.test(what) ? "最期待的是什麼？" : "你準備得怎麼樣了？";
    return plan("event", when + "要" + what + "啊。" + followUp, "接續事件本身，別猜結果。");
  }
  if (/記得|剛剛|我說過/.test(input) && /吃了?什麼|喝了?什麼|買了?什麼|交什麼/.test(input)) {
    const verb = input.match(/(吃|喝|買|交)了?什麼/)[1];
    const evidence = facts.find(t => (!when || t.includes(when)) && t.includes(verb) && !/沒吃|沒喝|沒買|不用交/.test(t));
    const detail = evidence?.split(/[，,。！]/).find(t => t.includes(verb));
    return recall(detail ? "你說的是「" + detail.slice(0, 55) + "」。" : "我沒有這段可以確認的紀錄，先不亂猜。");
  }
  // A quoted message is someone else's words. Ask for the user's intent before drafting.
  const quoted = text => text.match(/對方說[：:]?\s*「([^」]+)」/)?.[1];
  if (/幫我想怎麼回/.test(input) && /對方說/.test(input)) {
    return plan("clarify", quoted(input) ? "你想答應、婉拒，還是想先問清楚一點？" : "對方說了什麼？貼上那句話就好。", "先問清楚使用者想怎麼回。");
  }
  if (quoted(previous)) {
    if (/婉拒|拒絕|不想去|不方便/.test(input)) return plan("draft", "謝謝你想到我，這次我不太方便，就先不參加了。", "根據對方原話，寫一句自然、明確的婉拒，不編理由。");
    if (/問清楚|確認|問細節/.test(input)) return plan("draft", "可以再跟我說一下細節嗎？我想了解清楚再回覆你。", "用一句話確認對方沒有說清楚的細節。");
    if (/答應|願意|接受/.test(input) && !/不|別/.test(input)) return plan("draft", "好啊，我可以。再麻煩你跟我說一下接下來怎麼安排。", "自然地答應對方的邀請。");
  }
  const pair = deliverables([input, ...history.slice(0, 5)]);
  const shorter = /再短|更短|精簡|簡短一點|口語一點/.test(input);
  const draft = /(?:幫我|替我|怎麼|請你|請).{0,8}(?:寫|擬|回|傳|問)|怎麼跟.{1,8}說/.test(input);
  if (pair && (draft || (shorter && /寫|回|優先|再短/.test(previous)))) {
    const { a, b, due, limited } = pair;
    const deadline = due ? due + "前" : "";
    const choices = /[a-z0-9]/i.test(a + b) ? a + " 和 " + b : a + "和" + b;
    const sentence = shorter ? choices + "，要先做哪一個？"
      : deadline + (limited ? "我能先完成一項，" : "") + "想跟你確認一下，" + choices + (/[a-z0-9]$/i.test(b) ? " " : "") + "哪個優先？";
    return plan("draft", sentence, "給一則能直接送出的台灣職場訊息，保留交期和選項，不加導言。");
  }
  const priority = text => text.match(/先(?:做|交|處理|完成|保留|排)\s*([A-Za-z0-9一-龥_-]{1,14})(?=[，,。！!\s]|$)/)?.[1];
  if (/先(?:做|交|處理|完成).{0,3}(?:哪|什麼)/.test(input) && /剛剛|記得|我說/.test(input)) {
    const choice = facts.filter(t => !/不要|不是|不想|不用/.test(t)).map(priority).find(Boolean);
    return recall(choice ? "你說先做 " + choice + "。" : "我還不確定最後決定先做哪一項。");
  }
  if (priority(input) && !question.test(input) && !/不要|不是|不想|不用/.test(input) && (pair || /主管|他說|她說|決定/.test(input))) {
    return plan("decision", "好，先做 " + priority(input) + "。這下順序就清楚了。", "確認選擇，不要捏造另一項的交期。");
  }
  if (draft && /優先|交期|主管|客戶/.test(input) && !pair) {
    if (/確認交期|問交期|確認期限/.test(input)) return plan("draft", "想跟你確認一下，這次最晚需要在哪一天交付？", "只寫一句禮貌的交期確認，不捏造日期。");
    return plan("clarify", "你希望對方看完這則訊息，幫你決定哪件事？", "缺少背景時只問一個必要的問題。");
  }
  const delivery = input.match(/(?:要交|得交|要繳)(?:一份)?([^，。！?？]{2,18})[。！!]?$/);
  if (delivery && when && !question.test(input)) {
    return plan("event", when + "要交" + delivery[1] + "，現在還差哪一段？", "問一個跟交付內容有關的問題。");
  }
  if (/^(?:哈囉|嗨|你好|早安|午安|晚安|在嗎|hi|hello)[!！。？?～~\s]*$/i.test(input)) {
    return plan("greet", /早安/.test(input) ? "早安。今天想從哪件事聊起？" : "嗨，我在。今天過得怎麼樣？", "用自然的台灣口語簡短回應。");
  }
  return null;
}

module.exports = { planTurn };
