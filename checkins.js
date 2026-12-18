// Appointments are displayed locally. Only an explicitly sent chat draft enters chat history.
function setupCheckins(request, dom) {
  const byId = id => document.getElementById(id);
  const dialog = byId("checkinDialog");
  const form = byId("checkinForm");
  const topic = byId("checkinTopic");
  const time = byId("checkinTime");
  const outcome = byId("checkinOutcome");
  const status = byId("checkinStatus");
  const button = byId("checkinBtn");
  const save = byId("saveCheckin");
  const endpoint = "/api/user/checkins";
  const labels = { scheduled: "等待關心", asked: "已問過", completed: "已結案", cancelled: "已取消" };
  const active = item => item.state === "scheduled" || item.state === "asked";
  const taipei = instant => new Date(new Date(instant).getTime() + 8 * 3600000).toISOString().slice(0, 16);
  const tomorrow = () => taipei(Date.now() + 86400000).slice(0, 10) + "T18:00";
  let user, editing, current, loading = false;

  function node(tag, text, className = "") {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
  }

  function action(parent, text, fn, primary = false) {
    const control = node("button", text, primary ? "auth-primary" : "ghost");
    control.type = "button";
    control.addEventListener("click", fn);
    parent.append(control);
  }

  function edit(item = null, complete = false) {
    editing = item;
    topic.readOnly = Boolean(item);
    topic.value = item?.topic || "";
    outcome.value = "";
    time.value = item && Date.parse(item.due_at) > Date.now() ? taipei(item.due_at) : tomorrow();
    time.disabled = complete;
    byId("checkinWhen").classList.toggle("hidden", complete);
    byId("outcomeField").classList.toggle("hidden", !complete);
    byId("resetCheckin").classList.toggle("hidden", !item);
    save.textContent = complete ? "記下結果並結案" : item ? "同意改到這個時間" : "同意到時問我";
    status.textContent = "";
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    (complete ? outcome : item ? time : topic).focus();
  }

  function dismiss() {
    byId("checkinPrompt")?.remove();
    current = null;
  }

  function talk(item) {
    const draft = "關於「" + item.topic + "」，" + (item.outcome || "");
    if (draft.length + dom.input.value.length + 1 > dom.input.maxLength) {
      if (!dialog.open) dialog.showModal();
      status.textContent = "請先處理聊天框裡的草稿，空間不夠放入這段內容。";
      return;
    }
    if (dialog.open) dialog.close();
    dom.input.value = draft + (dom.input.value ? " " + dom.input.value : "");
    dom.input.dispatchEvent(new Event("input"));
    dom.input.focus();
    dom.input.setSelectionRange(dom.input.value.length, dom.input.value.length);
    dismiss();
  }

  function actions(item, parent, prompt = false) {
    const bar = node("div", "", "checkin-actions");
    if (prompt || item.state === "asked" || item.state === "completed") {
      action(bar, "聊聊", () => talk(item), prompt);
    }
    if (active(item)) {
      action(bar, "改期", () => edit(item));
      action(bar, "結案", () => edit(item, true));
      action(bar, "取消關心", () => {
        if (confirm("取消這次約定？之後不會再問這件事。")) {
          sync({ action: "cancel", id: item.id, revision: item.revision }, "已取消關心。");
        }
      });
    }
    if (prompt) action(bar, "先略過", dismiss);
    parent.append(bar);
  }

  function render({ items, prompt }) {
    const count = items.filter(active).length;
    button.textContent = count ? "約定關心 · " + count : "約定關心";
    const list = byId("checkinList");
    list.replaceChildren();
    for (const item of [...items.filter(active), ...items.filter(i => !active(i)).reverse()]) {
      const row = node("article", "", "checkin-entry");
      row.append(node("strong", item.topic),
        node("div", labels[item.state] + " · " + taipei(item.due_at).replace("T", " "), "checkin-date"));
      if (item.outcome) row.append(node("p", item.outcome));
      actions(item, row);
      list.append(row);
    }
    if (current && !items.some(i => i.id === current.id && i.revision === current.revision)) {
      dismiss();
    }
    if (!prompt) return;
    current = prompt;
    const card = node("article", "", "msg lover");
    card.id = "checkinPrompt";
    card.append(node("small", "Samantha · 約好的關心"),
      node("div", "之前你想聊的「" + prompt.topic + "」，後來怎麼樣了？"));
    actions(prompt, card, true);
    dom.messages.append(card);
    dom.messages.scrollTop = dom.messages.scrollHeight;
  }

  async function sync(body, success) {
    if (!user) return;
    if (loading) {
      if (success) status.textContent = "正在同步約定，請稍後再試。";
      return;
    }
    const owner = user;
    loading = true;
    save.disabled = true;
    try {
      const data = await request(endpoint, body && { ...body, account_id: owner.id });
      if (owner !== user) return;
      render(data);
      if (success && dialog.open) {
        edit();
        status.textContent = success;
      }
    } catch (error) {
      if (dialog.open) status.textContent = error.message;
      else dom.authStatus.textContent = "約定關心：" + error.message;
    } finally {
      loading = false;
      save.disabled = false;
    }
  }

  function onReturn() {
    if (!user || document.visibilityState !== "visible" || dialog.open) return;
    sync(current && byId("checkinPrompt") ? undefined : { action: "claim" });
  }
  document.addEventListener("visibilitychange", onReturn);
  window.addEventListener("pageshow", event => { if (event.persisted) onReturn(); });
  byId("closeCheckins").onclick = () => dialog.close();
  byId("resetCheckin").onclick = () => edit();
  button.onclick = () => {
    if (!user) {
      dom.authStatus.textContent = "登入後就能約定下次關心的時間。";
      dom.emailInput.closest("dialog")?.showModal();
      dom.emailInput.focus();
      return;
    }
    edit();
    sync();
  };
  form.onsubmit = event => {
    event.preventDefault();
    if (loading) return;
    const reference = editing ? { id: editing.id, revision: editing.revision } : {};
    if (time.disabled) {
      sync({ ...reference, action: "complete", outcome: outcome.value }, "已結案，之後不會再問。");
      return;
    }
    const due = Date.parse(time.value + ":00+08:00");
    if (!topic.value.trim() || !Number.isFinite(due) || due <= Date.now()) {
      status.textContent = "請填寫主題並選擇未來的台灣時間。";
      return;
    }
    sync({ ...reference, action: editing ? "reschedule" : "create", topic: topic.value.trim(),
      consent: true, due_at: new Date(due).toISOString() }, editing ? "已改期，原時間不會再問。" : "約好了，到時見。");
  };
  return { setUser(account) {
    user = account;
    dismiss();
    byId("checkinList").replaceChildren();
    button.textContent = "約定關心";
    onReturn();
  } };
}
