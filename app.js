import { base64ToBytes, bytesToBase64, decryptEnvelope, encryptEnvelope } from "./crypto.js";

const CFG_KEY = "noir_vault_cfg_v1";
const CACHE_KEY = "noir_vault_snap_v1";

let tab = "laptop";
let search = "";
let status = "Ready — configure GitHub Sync to pull encrypted vault";
let snapshot = loadJson(CACHE_KEY, null);
let remoteSha = null;
let cfg = loadJson(CFG_KEY, {
  owner: "",
  repo: "",
  branch: "main",
  path: "vault.enc.json",
  pat: "",
  passphrase: "",
});

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, val) {
  localStorage.setItem(key, JSON.stringify(val));
}

function esc(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function pullSnapshot() {
  if (!cfg.owner || !cfg.repo || !cfg.pat || !cfg.passphrase) {
    status = "Enter GitHub Owner, Repo, PAT & Passphrase in Sync tab";
    tab = "sync";
    render();
    return;
  }
  status = "Pulling & decrypting vault.enc.json...";
  render();
  const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${cfg.path}?ref=${encodeURIComponent(cfg.branch || "main")}`;
  const resp = await fetch(url, {
    headers: {
      Authorization: `Bearer ${cfg.pat}`,
      Accept: "application/vnd.github+json",
    },
  });
  if (!resp.ok) {
    status = `GitHub GET failed (${resp.status})`;
    render();
    return;
  }
  const data = await resp.json();
  remoteSha = data.sha;
  const envBytes = base64ToBytes(data.content);
  const env = JSON.parse(new TextDecoder().decode(envBytes));
  const plainBytes = await decryptEnvelope(env, cfg.passphrase);
  snapshot = JSON.parse(new TextDecoder().decode(plainBytes));
  saveJson(CACHE_KEY, snapshot);
  status = `Synced ${snapshot.videos?.length ?? 0} videos • ${snapshot.bookmarks?.filter((b) => !b.deleted).length ?? 0} bookmarks`;
  render();
}

async function pushSnapshot() {
  if (!snapshot) return;
  status = "Encrypting (AES-256-GCM) & pushing to GitHub...";
  render();
  snapshot.updated_at = new Date().toISOString();
  snapshot.device = "android-pwa";
  saveJson(CACHE_KEY, snapshot);

  const bytes = new TextEncoder().encode(JSON.stringify(snapshot));
  const env = await encryptEnvelope(bytes, cfg.passphrase, "android-pwa");
  const content = bytesToBase64(new TextEncoder().encode(JSON.stringify(env, null, 2)));
  const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${cfg.path}`;

  const resp = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${cfg.pat}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      message: `android-pwa bookmark sync ${new Date().toISOString()}`,
      content,
      branch: cfg.branch || "main",
      sha: remoteSha || undefined,
    }),
  });
  if (!resp.ok) {
    status = `Push failed (${resp.status}) — tap Sync and retry`;
    render();
    return;
  }
  const res = await resp.json();
  remoteSha = res.content?.sha || remoteSha;
  status = "Encrypted & pushed to GitHub ✓";
  render();
}

function render() {
  document.querySelectorAll(".nav-item").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });
  const root = document.getElementById("app");
  const q = search.trim().toLowerCase();

  if (tab === "sync") {
    root.innerHTML = `
      <div class="status-bar">${esc(status)}</div>
      <form class="card" id="sync-form">
        <div class="card-title" style="margin-bottom:10px;">Encrypted GitHub Sync</div>
        <input class="input" id="f-owner" placeholder="GitHub Owner" value="${esc(cfg.owner)}" required />
        <input class="input" id="f-repo" placeholder="Private Repo Name" value="${esc(cfg.repo)}" required />
        <input class="input" id="f-branch" placeholder="Branch (main)" value="${esc(cfg.branch || "main")}" />
        <input class="input" id="f-path" placeholder="vault.enc.json" value="${esc(cfg.path || "vault.enc.json")}" />
        <input class="input" id="f-pat" type="password" placeholder="Fine-Grained PAT" value="${esc(cfg.pat)}" required />
        <input class="input" id="f-pass" type="password" placeholder="Master Passphrase" value="${esc(cfg.passphrase)}" required />
        <button class="btn primary" type="submit">Save & Pull Encrypted Vault</button>
      </form>
      <div class="card">
        <div class="card-title">Offline Status</div>
        <div class="meta">
          <span>${snapshot ? `Last snapshot: ${esc(snapshot.updated_at)}` : "No local snapshot cached yet."}</span>
        </div>
      </div>
    `;
    document.getElementById("sync-form").onsubmit = async (e) => {
      e.preventDefault();
      cfg = {
        owner: document.getElementById("f-owner").value.trim(),
        repo: document.getElementById("f-repo").value.trim(),
        branch: document.getElementById("f-branch").value.trim() || "main",
        path: document.getElementById("f-path").value.trim() || "vault.enc.json",
        pat: document.getElementById("f-pat").value.trim(),
        passphrase: document.getElementById("f-pass").value,
      };
      saveJson(CFG_KEY, cfg);
      try {
        await pullSnapshot();
      } catch (err) {
        status = `Decrypt/Sync failed: ${err.message}`;
        render();
      }
    };
    return;
  }

  if (!snapshot) {
    root.innerHTML = `<div class="status-bar">${esc(status)}</div><div class="card">Open the <b>Sync</b> tab to unlock your encrypted GitHub snapshot.</div>`;
    return;
  }

  let html = `<div class="status-bar">${esc(status)}</div>`;
  html += `<input class="input" id="search-box" placeholder="Search..." value="${esc(search)}" />`;

  if (tab === "laptop") {
    const vids = (snapshot.videos || []).filter(
      (v) => !q || v.title.toLowerCase().includes(q) || v.folder.toLowerCase().includes(q)
    );
    html += `<div class="meta" style="margin-bottom:10px;">
      <span class="pill">${vids.filter((v) => !v.is_classic).length} Catalog</span>
      <span class="pill classic">${vids.filter((v) => v.is_classic).length} Classics</span>
    </div>`;
    html += vids
      .slice(0, 150)
      .map(
        (v) => `<div class="card">
          <div class="card-title">${esc(v.title)}</div>
          <div class="meta">
            <span class="pill ${v.is_classic ? "classic" : ""}">${esc(v.is_classic ? v.subfolder : v.folder)}</span>
            <span class="pill">${esc(v.quality)}</span>
            <span>${esc(v.duration_str)}</span>
            <span>${Number(v.size_mb).toFixed(0)} MB</span>
          </div>
        </div>`
      )
      .join("");
  } else if (tab === "releases") {
    const rels = (snapshot.releases || []).filter(
      (r) => !q || r.title.toLowerCase().includes(q) || r.source.toLowerCase().includes(q)
    );
    html += rels
      .slice(0, 120)
      .map(
        (r) => `<div class="card">
          <div class="card-title">${esc(r.title)}</div>
          <div class="meta" style="margin-bottom:8px;">
            <span class="pill">${esc(r.date_str)}</span>
            <span class="pill">${esc(r.source)}</span>
            <span class="pill">${esc(r.quality)} • ${esc(r.size_str)}</span>
            ${r.downloaded ? '<span class="pill ok">ON LAPTOP ✓</span>' : ""}
          </div>
          <div class="row">
            <a class="btn sm" href="${esc(r.url)}" target="_blank" rel="noreferrer">Open ↗</a>
            <button class="btn sm" data-bm-url="${esc(r.url)}" data-bm-title="${esc(r.title)}">+ Bookmark</button>
          </div>
        </div>`
      )
      .join("");
  } else if (tab === "stars") {
    const drops = (snapshot.star_drops || []).filter(
      (d) => !q || d.title.toLowerCase().includes(q) || d.star.toLowerCase().includes(q)
    );
    html += drops
      .slice(0, 120)
      .map(
        (d) => `<div class="card">
          <div class="card-title">${esc(d.title)}</div>
          <div class="meta" style="margin-bottom:8px;">
            <span class="pill">${esc(d.star)}</span>
            <span class="pill">${esc(d.platform)}</span>
            <span class="pill">${esc(d.date_str)}</span>
            ${d.downloaded ? '<span class="pill ok">ON LAPTOP ✓</span>' : ""}
          </div>
          <div class="row">
            <a class="btn sm" href="${esc(d.url)}" target="_blank" rel="noreferrer">Open ↗</a>
            <button class="btn sm" data-bm-url="${esc(d.url)}" data-bm-title="${esc(d.title)}">+ Bookmark</button>
          </div>
        </div>`
      )
      .join("");
  } else if (tab === "bookmarks") {
    const bms = (snapshot.bookmarks || []).filter(
      (b) => !b.deleted && (!q || b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q))
    );
    html += `
      <form class="card" id="bm-form">
        <input class="input" id="bm-url" placeholder="Paste URL to save..." required />
        <input class="input" id="bm-title" placeholder="Optional title" />
        <button class="btn primary" type="submit">Add & Sync Encrypted</button>
      </form>
    `;
    html += bms
      .map(
        (b) => `<div class="card">
          <div class="card-title">${esc(b.title)}</div>
          <div class="meta" style="margin-bottom:8px;">
            <span class="pill">${esc(b.domain)}</span>
            ${b.downloaded ? '<span class="pill ok">ON LAPTOP ✓</span>' : '<span class="pill">PENDING</span>'}
          </div>
          <div class="row">
            <a class="btn sm" href="${esc(b.url)}" target="_blank" rel="noreferrer">Open ↗</a>
            <button class="btn sm" data-del-url="${esc(b.url)}">Delete</button>
          </div>
        </div>`
      )
      .join("");
  }

  root.innerHTML = html;

  const sbox = document.getElementById("search-box");
  if (sbox) {
    sbox.oninput = (e) => {
      search = e.target.value;
      render();
      const el = document.getElementById("search-box");
      if (el) {
        el.focus();
        el.setSelectionRange(search.length, search.length);
      }
    };
  }

  root.querySelectorAll("[data-bm-url]").forEach((btn) => {
    btn.onclick = async () => {
      const url = btn.dataset.bmUrl;
      const title = btn.dataset.bmTitle || url;
      const now = new Date().toISOString();
      snapshot.bookmarks = snapshot.bookmarks || [];
      const ex = snapshot.bookmarks.find((b) => b.url === url);
      if (ex) {
        ex.deleted = false;
        ex.updated_at = now;
      } else {
        let domain = "link";
        try { domain = new URL(url).hostname.replace(/^www\./, ""); } catch {}
        snapshot.bookmarks.unshift({ url, title, domain, tag: "mobile", notes: "", added_at: now, updated_at: now, deleted: false, downloaded: false });
      }
      await pushSnapshot();
    };
  });

  root.querySelectorAll("[data-del-url]").forEach((btn) => {
    btn.onclick = async () => {
      const url = btn.dataset.delUrl;
      const ex = (snapshot.bookmarks || []).find((b) => b.url === url);
      if (ex) {
        ex.deleted = true;
        ex.updated_at = new Date().toISOString();
        await pushSnapshot();
      }
    };
  });

  function resolveSmartTitle(url, explicitTitle) {
    if (explicitTitle && explicitTitle.trim() && explicitTitle.trim() !== url) {
      return explicitTitle.trim();
    }
    const relHit = (snapshot?.releases || []).find((r) => r.url === url);
    if (relHit?.title) return relHit.title;
    const dropHit = (snapshot?.star_drops || []).find((d) => d.url === url || d.alt_url === url);
    if (dropHit?.title) return dropHit.title;
    try {
      const segs = new URL(url).pathname.split("/").filter(Boolean);
      const last = segs[segs.length - 1] || "";
      if (last && !last.startsWith("~") && !/^\d+$/.test(last)) {
        const cleaned = last
          .replace(/\.[a-z0-9]{2,5}$/i, "")
          .replace(/[%+\-_]+/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        if (cleaned.length >= 3) {
          return cleaned.replace(/\b\w/g, (c) => c.toUpperCase());
        }
      }
    } catch {}
    return url;
  }

  const bmForm = document.getElementById("bm-form");
  if (bmForm) {
    bmForm.onsubmit = async (e) => {
      e.preventDefault();
      const url = document.getElementById("bm-url").value.trim();
      const rawTitle = document.getElementById("bm-title").value.trim();
      const title = resolveSmartTitle(url, rawTitle);
      const now = new Date().toISOString();
      let domain = "link";
      try { domain = new URL(url).hostname.replace(/^www\./, ""); } catch {}
      snapshot.bookmarks = snapshot.bookmarks || [];
      snapshot.bookmarks.unshift({ url, title, domain, tag: "mobile", notes: "", added_at: now, updated_at: now, deleted: false, downloaded: false });
      await pushSnapshot();
    };
  }
}

// Handle Android Share Target URLs
const params = new URLSearchParams(location.search);
const sharedUrl = params.get("url") || (params.get("text")?.match(/https?:\/\/\S+/)?.[0] ?? "");
if (sharedUrl && snapshot) {
  const now = new Date().toISOString();
  let domain = "link";
  try { domain = new URL(sharedUrl).hostname.replace(/^www\./, ""); } catch {}
  snapshot.bookmarks = snapshot.bookmarks || [];
  if (!snapshot.bookmarks.some((b) => b.url === sharedUrl && !b.deleted)) {
    const relHit = (snapshot.releases || []).find((r) => r.url === sharedUrl);
    const dropHit = (snapshot.star_drops || []).find((d) => d.url === sharedUrl);
    snapshot.bookmarks.unshift({
      url: sharedUrl,
      title: params.get("title") || relHit?.title || dropHit?.title || sharedUrl,
      domain,
      tag: "shared",
      notes: "",
      added_at: now,
      updated_at: now,
      deleted: false,
      downloaded: false,
    });
    tab = "bookmarks";
    pushSnapshot().catch(() => {});
  }
}

document.querySelectorAll(".nav-item").forEach((b) => {
  b.onclick = () => {
    tab = b.dataset.tab;
    render();
  };
});

document.getElementById("btn-refresh").onclick = () => pullSnapshot().catch((e) => {
  status = `Sync error: ${e.message}`;
  render();
});

const panicEl = document.getElementById("panic-overlay");
document.getElementById("btn-panic").onclick = () => panicEl.classList.remove("hidden");
panicEl.ondblclick = () => panicEl.classList.add("hidden");

let deferredInstallPrompt = null;
const installBtn = document.getElementById("btn-install");

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (installBtn) installBtn.classList.remove("hidden");
});

if (installBtn) {
  installBtn.onclick = async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    try {
      await deferredInstallPrompt.userChoice;
    } catch {}
    deferredInstallPrompt = null;
    installBtn.classList.add("hidden");
  };
}

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  if (installBtn) installBtn.classList.add("hidden");
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

render();
