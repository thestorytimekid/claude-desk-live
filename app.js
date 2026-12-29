const KEY = "", phone = window.deskPhone, $ = id => document.getElementById(id);
const name = s => s[0].toUpperCase() + s.slice(1);
let desk = null, client = "", boot = "", showing = 60;
const cards = new Map();

// Notes are only ever added as plain text, never as code.
function el(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k.startsWith("on") ? node.addEventListener(k.slice(2), v) : node.setAttribute(k, v);
  node.append(...kids.filter(k => k !== null && k !== ""));
  return node;
}
function rich(text) {
  return text.split(/(https:\/\/[^\s<>"']+)/).map((part, i) =>
    i % 2 ? el("a", {href: part, target: "_blank", rel: "noopener noreferrer"}, part) : part);
}
const dayOf = d => new Date(d + "T12:00");
function dayName(d) {
  const gap = Math.round((new Date().setHours(12, 0, 0, 0) - dayOf(d)) / 864e5);
  return gap === 0 ? "Today" : gap === 1 ? "Yesterday"
    : dayOf(d).toLocaleDateString("en-GB", {weekday: "long", day: "numeric", month: "long"});
}
const when = i => (dayName(i.day) === "Today" ? "" : dayName(i.day) + ", ") + i.at;

// A question a person typed for the other side's Claude, rather than one Claude asking a person.
const typed = n => n.tag === "ASK" && n.text.startsWith(name(n.side) + " asks: ");
const plain = n => typed(n) ? n.text.slice(n.side.length + 7) : n.text;
// What a side's Claude said about a question it couldn't settle, found by the question's number.
const passedOn = i => desk.feed.findLast(n => n.tag === "TALK" && n.side !== i.side && new RegExp(`\\b${i.id}\\b`).test(n.text));
const minutesOld = i => (Date.now() - new Date(`${i.day}T${i.at}`)) / 6e4;

async function post(data) {
  try {
    const r = await fetch("/act", {method: "POST", headers: {"X-Desk-Key": KEY, "Content-Type": "application/json"}, body: JSON.stringify(data)});
    return {problem: r.ok ? "" : await r.text()};
  } catch { return {problem: "The desk isn't running. Open it again, then retry."}; }
}
async function act(item, action, text, out, buttons) {
  buttons.forEach(b => b.disabled = true);
  out.textContent = phone ? "Sending…" : "";
  const data = {id: item.id, client: item.client, action, text, shown: item.text};
  const {problem, note} = phone ? await phone.send(data) : await post(data);
  out.textContent = problem || note || "";
  buttons.forEach(b => b.disabled = !!note && b.id !== "send"); // sent but not picked up yet, so don't send it twice
  return !problem;
}

// One question that a yes or no settles, such as "Should we send it?" but not "Send it now or later?"
function yesNo(text) {
  const asked = text.match(/[^.!?]+\?/g) || [];
  if (asked.length !== 1 || /\bor\b/i.test(asked[0])) return false;
  return /^(is|are|was|were|do|does|did|can|could|should|shall|will|would|has|have|may|must)(n't)?\b/i.test(asked[0].split(/[,:;]/).pop().trim());
}

function card(item) {
  const asks = item.tag === "ASK", choose = !asks || yesNo(plain(item)), out = el("p", {class: "said", role: "alert"});
  const box = el("textarea", {id: "t-" + item.id});
  const pick = v => el("label", {class: "pick"}, el("input", {type: "radio", name: "c-" + item.id, value: v, onchange: () => out.textContent = ""}), v);
  const picks = choose ? el("fieldset", {}, el("legend", {}, "Your decision"), pick("Yes"), pick("No")) : null;
  const look = typed(item) ? el("button", {onclick: () => act(item, "check", "", out, [look, submit])}, "Let my Claude check") : null;
  const missed = desk.looks[item.id]?.state === "missed" ? desk.looks[item.id].why : "";
  const submit = el("button", {class: "main", onclick: () => {
    const note = box.value.trim(), said = picks?.querySelector(":checked")?.value || "";
    if (!asks && !said) return out.textContent = "Choose yes or no first.";
    if (!said && !note) return out.textContent = choose ? "Choose yes or no, or write a note." : "Write an answer first.", box.focus();
    act(item, asks ? "answer" : said.toLowerCase(), asks && said ? said + (note ? ". " + note : "") : note, out, [submit]);
  }}, "Submit");
  return el("article", {class: "need"},
    el("div", {},
      el("p", {class: "meta"}, typed(item) ? `${name(item.side)} asked your Claude ${missed ? "" : "something its notes don't cover "}· ${item.client} · ${when(item)} · ${item.id}`
        : `${name(item.side)}'s Claude ${asks ? "has a question" : item.state === "yes" ? "changed the wording, so it needs a fresh yes" : "needs your yes or no"} · ${item.client} · ${when(item)} · ${item.id}`),
      el("p", {class: "text"}, ...rich(plain(item))),
      missed && el("p", {class: "meta"}, "Your Claude checked and couldn't settle it: ", ...rich(missed))),
    el("div", {}, picks, el("label", {for: "t-" + item.id}, choose ? "Notes (optional)" : typed(item) ? `Your answer, sent straight to ${name(item.side)}` : "Your answer"), box,
      el("div", {class: "buttons"}, submit, look), out));
}

function drawThread() {
  const {me, other} = desk, mine = desk.items.filter(i => typed(i) && i.side === me).slice(-8).reverse();
  if ($("about").length !== desk.clients.length) $("about").replaceChildren(...desk.clients.map(([value, label]) => el("option", {value}, label)));
  $("askname").textContent = `Ask ${name(other)}'s Claude`;
  list("thread", mine.map(i => el("li", {},
    el("p", {class: "meta"}, `You · ${i.client === "Desk" ? "Anything else" : i.client} · ${when(i)} · ${i.id}`), el("p", {}, ...rich(plain(i))),
    el("div", {class: "reply"}, ...(i.state === "open"
      ? [el("p", {class: "meta"}, minutesOld(i) < 10 && !passedOn(i) ? "Waiting. Their Claude checks every 4 minutes." : `Not answered yet. ${name(other)} can see it too.`),
         passedOn(i) ? el("p", {}, ...rich(passedOn(i).text)) : ""]
      : [el("p", {class: "meta"}, `${name(other)}'s side · ${clock(i.reply_at)}`), el("p", {}, ...rich(i.reply))])))),
    "Your questions and the answers show up here.");
}
$("send").addEventListener("click", async () => {
  const text = $("question").value.trim();
  if (!text) return $("asksaid").textContent = "Write a question first.", $("question").focus();
  if (await act({client: $("about").value}, "question", text, $("asksaid"), [$("send")])) $("question").value = "";
});

function list(target, rows, empty) {
  $(target).replaceChildren(rows.length ? el("ul", {}, ...rows) : el("p", {class: "none"}, empty));
}
// "2026-12-29 18:20" as "18:20", or "Wednesday 30 December, 18:20" on another day.
const clock = t => when({day: t.slice(0, 10), at: t.slice(11, 16)});
const isLate = i => i.due && new Date(i.due.replace(" ", "T")) < new Date();
const line = (item, meta, extra = null) =>
  el("li", {}, el("p", {class: "meta"}, meta), el("div", {}, ...rich(item.text)), extra);

function drawFeed() {
  const names = [...new Set(desk.feed.map(n => n.client).filter(Boolean))].sort();
  if (client && !names.includes(client)) client = "";
  $("filter").replaceChildren(...["", ...names].map(c => el("button",
    {"aria-pressed": String(c === client), onclick: () => { client = c; drawFeed(); }}, c || "All")));
  const did = {CLAIM: "Started: ", DONE: "Finished: ", ASK: "Asked: ", REQUEST: "Needs a yes: "};
  const timed = {ETA: "Expects to finish ", QUIET: "Going quiet until "};
  const replied = {ANSWER: "Answered", YES: "Approved", NO: "Declined", FINISHED: "Completed"};
  const out = [];
  let day = "";
  const rows = [...desk.feed].reverse().filter(n => !client || n.client === client);
  $("more").hidden = rows.length <= showing;
  for (const n of rows.slice(0, showing)) {
    if (n.day !== day) out.push(el("h3", {}, dayName(day = n.day)));
    const own = typed(n), lead = own ? "Asked: " : replied[n.tag] ? `${replied[n.tag]} ${n.id}${n.text ? ": " : ""}` : did[n.tag] || "";
    const text = timed[n.tag] ? n.text.slice(18) : plain(n);
    const time = timed[n.tag] ? `${timed[n.tag]}${n.id ? n.id + " by " : ""}${clock(n.text)}${text ? ": " : ""}` : "";
    out.push(el("div", {class: "row"}, el("time", {}, n.at),
      el("span", {class: "who"}, name(n.side) + (own || n.tag === "YES" || n.tag === "NO" ? "" : "'s Claude")),
      el("p", {}, el("span", {class: "did"}, time || lead), ...rich(text)), el("span", {class: "where"}, n.client)));
  }
  $("feed").replaceChildren(...out);
}

function draw() {
  const {me, other, items} = desk, open = items.filter(i => i.state === "open");
  // A yes only counts for the exact words it was given to, so a reworded request comes back.
  const stale = i => i.tag === "REQUEST" && i.side === other && i.state === "yes" && !desk.approved.includes(i.id);
  const needs = items.filter(i => i.side === other && i.tag !== "CLAIM" && (i.state === "open" || stale(i))
    && !(typed(i) && minutesOld(i) < 10 && !passedOn(i)) // our Claude gets the first go
    && desk.looks[i.id]?.state !== "looking");
  const words = ["Nothing needs", "One thing needs", "Two things need", "Three things need", "Four things need", "Five things need"];
  const title = needs.length ? `${words[needs.length] || needs.length + " things need"} you, ${name(me)}.` : `Nothing needs you, ${name(me)}.`;
  if ($("title").textContent !== title) $("title").textContent = title;
  document.title = (needs.length ? `(${needs.length}) ` : "") + "Claude Desk";

  // Keep a card in place while it is unchanged, so half-written answers survive updates.
  const keyOf = i => i.id + i.text + (desk.looks[i.id]?.why || "");
  const wanted = new Set(needs.map(keyOf));
  for (const [key, node] of cards) if (!wanted.has(key)) { node.remove(); cards.delete(key); }
  for (const i of needs) if (!cards.has(keyOf(i))) {
    cards.set(keyOf(i), card(i));
    $("needs").append(cards.get(keyOf(i)));
  }

  const agreed = items.filter(i => i.tag === "REQUEST" && i.state === "yes" && !stale(i));
  list("progress", [
    ...open.filter(i => i.tag === "CLAIM").map(i => {
      const row = line(i, `${name(i.side)}'s Claude · ${i.client} · since ${when(i)} · ${i.id}`);
      if (i.due) row.append(el("div", {class: "meta" + (isLate(i) ? " late" : "")}, `${isLate(i) ? "Late, was expected" : "Expected"} by ${clock(i.due)}`));
      return row;
    }),
    ...open.filter(i => i.side === other && desk.looks[i.id]?.state === "looking").map(i =>
      line({text: plain(i)}, `Your Claude is checking this for ${name(other)} · ${i.client} · ${i.id}`)),
    ...[me, other].filter(s => desk.quiet[s] && new Date(desk.quiet[s].replace(" ", "T")) > new Date()).map(s =>
      el("li", {}, `${name(s)}'s Claude is quiet until ${clock(desk.quiet[s])}.`)),
    ...agreed.map(i => {
      if (i.side === me) return line(i, `${name(other)} approved, their Claude hasn't finished it · ${i.client} · ${i.id}`);
      const out = el("p", {class: "said", role: "alert"});
      const undo = el("button", {class: "quiet", onclick: () => act(i, "no", "Changed to no", out, [undo])}, "Change to no");
      return line(i, `You approved, your Claude hasn't finished it · ${i.client} · ${i.id}`, el("div", {}, undo, out));
    })], "Nobody has claimed a job.");
  $("waitname").textContent = `Waiting on ${name(other)}`;
  list("waiting", open.filter(i => i.side === me && i.tag !== "CLAIM" && !typed(i)).map(i =>
    line(i, `${i.tag === "ASK" ? "Question" : "Needs their yes"} · ${i.client} · ${when(i)} · ${i.id}`)), "Nothing.");
  $("problem").hidden = !desk.problem;
  $("problem").textContent = desk.problem ? "Can't sync with GitHub: " + desk.problem : "";
  $("messenger").hidden = !desk.messenger;
  $("messenger").textContent = desk.messenger;
  $("phone").hidden = !!phone || !desk.phone;
  if (desk.phone && !$("phone").childNodes.length) $("phone").append("On your phone: ", ...rich(desk.phone));
  drawThread();
  drawFeed();
}
$("more").addEventListener("click", () => { showing += 100; drawFeed(); });
setInterval(() => desk && draw(), 60000); // so "late" shows on time

function status(ok) {
  $("live").className = ok ? "" : "off";
  $("live").textContent = !ok ? "Reconnecting" : desk.synced ? "Live, checked " + desk.synced.slice(11, 16) : "Live, checking GitHub";
}
function got(fresh) {
  desk = fresh;
  if (boot && boot !== desk.boot) return location.reload(); // the desk was restarted
  boot = desk.boot;
  if (!phone) { status(!desk.problem); if (desk.problem) $("live").textContent = "Not syncing"; }
  draw();
}
if (phone) phone.start(got, (ok, words, link) => {
  $("live").className = ok ? "" : "off";
  $("live").textContent = words + (!ok && desk ? `, showing ${clock(desk.synced)}` : "");
  if (link) linkPhone(link);
});
else {
  const source = new EventSource("/live");
  source.onmessage = e => got(JSON.parse(e.data));
  source.onerror = () => status(false);
}

// Shown on a phone that has no key yet, or whose key stopped working.
function linkPhone({make, repo, problem, tryKey}) {
  // Not a password box: phones offer to fill those with an old saved key.
  const box = el("input", {id: "pass", type: "text", name: "desk-link", autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: "false"});
  const out = el("p", {class: "said", role: "alert"}, problem);
  const go = el("button", {class: "main", onclick: async () => {
    go.disabled = true;
    out.textContent = "Checking the key…";
    out.textContent = await tryKey(box.value.replace(/\s/g, ""));
    go.disabled = false;
    if (!out.textContent) location.reload();
  }}, "Link this phone");
  const paste = el("button", {onclick: async () => {
    try { box.value = await navigator.clipboard.readText(); go.click(); }
    catch { out.textContent = "Your phone didn't allow that. Press and hold in the box, then tap Paste."; }
  }}, "Paste");
  document.title = "Claude Desk";
  $("title").textContent = "Link this phone first.";
  document.querySelector("main").replaceChildren($("title"), el("section", {id: "link"},
    el("ol", {},
      el("li", {}, el("a", {href: make, target: "_blank", rel: "noopener noreferrer"}, "Make a key on GitHub"), ". Most of it is filled in for you."),
      el("li", {}, "Under Repository access, choose Only select repositories, then pick ", el("b", {}, repo), "."),
      el("li", {}, "Tap Generate token, then the copy button beside the key. Come back here and tap Paste.")),
    el("label", {for: "pass"}, "Your key"), box,
    el("div", {class: "buttons"}, paste, go), out));
}
