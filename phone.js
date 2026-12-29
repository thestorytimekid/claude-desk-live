// Lets the dashboard page work away from the computer, through a private repo on the owner's own GitHub
// account. The key stays in this phone's browser and is sent only to GitHub. phone.py is the other half.
(() => {
  const STORE = "claude-desk-key", owner = location.hostname.split(".")[0], repo = "claude-desk-phone";
  const API = `https://api.github.com/repos/${owner}/${repo}/contents/`;
  const acks = {};
  let key = localStorage.getItem(STORE), show, say, last = "", opened = 0, hello = "", refused = 0;

  const ask = (path, options = {}) => fetch(API + path, {cache: "no-cache", ...options,
    headers: {Authorization: "Bearer " + key, Accept: "application/vnd.github.raw+json", "X-GitHub-Api-Version": "2022-11-28"}});
  const wait = ms => new Promise(r => setTimeout(r, ms));

  async function look() {
    const r = await ask("desk.json?ref=data");
    if (r.status === 401) { // GitHub can stumble once, so only believe it the third time
      if (++refused < 3) throw Error();
      return unlinked("GitHub no longer accepts this phone's key. It has expired or was deleted, so make a new one.");
    }
    refused = 0;
    if (r.status === 403 || r.status === 404) return unlinked("That key can't open the desk. Check that it covers claude-desk-phone, with Contents set to read and write.");
    if (!r.ok) throw Error();
    const body = await r.text();
    if (body !== last) {
      const desk = JSON.parse(last = body);
      Object.assign(acks, desk.acks);
      show(desk);
    }
    if (hello in acks) say(true, "Live");
    else say(false, Date.now() - opened < 45000 ? "Reaching your computer" : "Your computer is asleep");
  }
  async function tap(data) {
    const id = `${Date.now()}-${[...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, "0")).join("")}`;
    const content = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(data))));
    for (let i = 0; i < 4; i++) {
      const r = await ask(`in/${id}.json`, {method: "PUT", body: JSON.stringify({message: "Tap", content, branch: "main"})});
      if (r.ok) return id;
      if (r.status !== 409) throw Error();
      await wait(800 * (i + 1)); // two taps landed at once
    }
    throw Error();
  }
  async function greet() {
    if (!key || document.visibilityState !== "visible") return;
    opened = Date.now();
    try { hello = await tap({action: "hello"}); } catch { /* look() says what is wrong */ }
  }
  async function keepLooking() {
    while (key) {
      if (document.visibilityState === "visible") try { await look(); } catch { say(false, "No connection"); }
      await wait(4000);
    }
  }

  // Tries a pasted key before keeping it, and says exactly what is wrong if it doesn't work.
  async function tryKey(value) {
    if (!/^github_pat_\w+$/.test(value)) return "That isn't a GitHub key. It should start with github_pat_.";
    if (value.length < 93) return `Only ${value.length} of the key's 93 characters came through. On GitHub, tap the copy button beside the key instead of selecting it by hand.`;
    key = value;
    try {
      let r;
      for (let i = 0; i < 3; i++) { // a brand new key can take a moment to work
        r = await ask("desk.json?ref=data");
        if (r.status !== 401) break;
        await wait(2000);
      }
      if (r.status === 401) return `GitHub doesn't know the key ending ${value.slice(-4)}. It may be an old one your phone filled in. Copy the new key and use the Paste button.`;
      if (r.status === 403 || r.status === 404) return `That key works, but it can't open ${repo}. Edit it on GitHub, choose Only select repositories, and pick ${repo}.`;
      if (!r.ok) return "GitHub is having trouble. Try again in a minute.";
      try { await tap({action: "hello"}); }
      catch { return "That key can read the desk but can't send. Edit it on GitHub and set Contents to Read and write."; }
      localStorage.setItem(STORE, value);
      return "";
    } catch { return "No connection. Try again."; }
    finally { key = null; }
  }
  function unlinked(problem = "") {
    localStorage.removeItem(STORE);
    key = null;
    const make = "https://github.com/settings/personal-access-tokens/new?" + new URLSearchParams({
      name: "Claude Desk phone", description: "Lets my phone open Claude Desk", target_name: owner, expires_in: "90", contents: "write"});
    say(false, "Not linked", {make, repo, problem, tryKey});
  }

  window.deskPhone = {
    start(onData, onStatus) {
      if (window.top !== window.self) return; // never inside someone else's page
      show = onData;
      say = onStatus;
      if (!key) return unlinked();
      say(false, "Opening");
      greet();
      document.addEventListener("visibilitychange", greet);
      setInterval(greet, 9 * 60000);
      keepLooking();
    },
    // Sends a tap to the computer and waits for it to say what happened.
    async send(data) {
      let id;
      try { id = await tap(data); } catch { return {problem: "Couldn't send it. Check your connection and try again."}; }
      for (let i = 0; i < 90 && !(id in acks); i++) await wait(500);
      return id in acks ? {problem: acks[id]} : {note: "Sent. Your computer hasn't picked it up yet. It will when it's awake and online."};
    }
  };
})();
