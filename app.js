// ReachPilot — cloud-connected workspace
const SUPABASE_URL = "https://bsnvuxozcqorzxygkhre.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_-G-1dLXM_9QF874txmoDog_r3z8BNpS";
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

const $ = (id) => document.getElementById(id);

let currentUser = null;
let authMode = "signin";
let leadsCache = [];
let campaigns = [];
let templates = [];
let gmailAccounts = [];

function message(el, text, error = false) {
  if (!el) return;
  el.textContent = text;
  el.style.color = error ? "#b54747" : "#16845b";
}

function showAuth() {
  $("auth-screen").classList.remove("hidden");
  $("app").classList.add("hidden");
}

function showApp(user) {
  if (!user) return;
  currentUser = user;
  $("auth-screen").classList.add("hidden");
  $("app").classList.remove("hidden");
  $("sidebar-email").textContent = user.email || "";
  $("top-email").textContent = user.email || "";
  loadLeads();
  loadCloudItems();
  loadGmailAccounts();
}

function setAuthMode(mode) {
  authMode = mode;
  const signup = mode === "signup";

  $("auth-heading").textContent = signup ? "Create your account" : "Welcome back";
  $("auth-subheading").textContent = signup
    ? "Create a ReachPilot account to keep your workspace in sync."
    : "Sign in to access your workspace from any device.";
  $("auth-submit").textContent = signup ? "Create account" : "Sign in";
  $("auth-switch-text").textContent = signup
    ? "Already have an account?"
    : "New to ReachPilot?";
  $("auth-switch").textContent = signup ? "Sign in" : "Create account";
  $("auth-password").autocomplete = signup ? "new-password" : "current-password";
  $("auth-message").textContent = "";
}

$("auth-switch").addEventListener("click", () =>
  setAuthMode(authMode === "signin" ? "signup" : "signin")
);

$("auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();

  const email = $("auth-email").value.trim();
  const password = $("auth-password").value;
  const btn = $("auth-submit");

  btn.disabled = true;
  btn.textContent = "Please wait…";

  try {
    if (authMode === "signup") {
      const { data, error } = await db.auth.signUp({ email, password });
      if (error) throw error;

      if (data.session) {
        showApp(data.user);
      } else {
        message(
          $("auth-message"),
          "Account created. Check your email for a confirmation link, then sign in."
        );
        setAuthMode("signin");
      }
    } else {
      const { data, error } = await db.auth.signInWithPassword({
        email,
        password
      });

      if (error) throw error;
      showApp(data.user);
    }
  } catch (err) {
    message($("auth-message"), err.message || "Authentication failed.", true);
  } finally {
    btn.disabled = false;
    btn.textContent = authMode === "signup" ? "Create account" : "Sign in";
  }
});

$("sign-out").addEventListener("click", async () => {
  await db.auth.signOut();

  currentUser = null;
  leadsCache = [];
  campaigns = [];
  templates = [];
  gmailAccounts = [];

  showAuth();
});

db.auth.onAuthStateChange((_event, session) => {
  if (session?.user && !currentUser) {
    showApp(session.user);
  } else if (!session?.user) {
    currentUser = null;
    showAuth();
  }
});

// Navigation
function go(view) {
  document.querySelectorAll(".view").forEach(v => v.classList.add("hidden"));

  const target = $("view-" + view);
  if (target) target.classList.remove("hidden");

  document.querySelectorAll(".nav-item[data-view]").forEach(b =>
    b.classList.toggle("active", b.dataset.view === view)
  );

  $("page-title").textContent = view[0].toUpperCase() + view.slice(1);

  if (view === "leads") renderLeads();
  if (view === "campaigns" || view === "templates") renderCloudItems();
  if (view === "gmail") loadGmailAccounts();
}

document.querySelectorAll("[data-view]").forEach(b =>
  b.addEventListener("click", () => go(b.dataset.view))
);

document.querySelectorAll("[data-go]").forEach(b =>
  b.addEventListener("click", () => go(b.dataset.go))
);

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function updateStats() {
  $("stat-leads").textContent = leadsCache.length;
  $("stat-campaigns").textContent = campaigns.length;
  $("stat-templates").textContent = templates.length;
}

// Leads
async function loadLeads() {
  if (!currentUser) return;
  $("leads-list").innerHTML = '<div class="empty-state">Loading your saved leads…</div>';
  try {
    const all = [];
    const pageSize = 1000;
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await db.from("leads")
        .select("*")
        .eq("user_id", currentUser.id)
        .order("created_at", { ascending: false })
        .range(from, from + pageSize - 1);
      if (error) throw error;
      all.push(...(data || []));
      if (!data || data.length < pageSize) break;
    }
    leadsCache = all;
    renderLeads();
    updateStats();
    renderCampaignSendOptions();
  } catch (err) {
    $("leads-list").innerHTML = `<div class="empty-state">Could not load leads: ${escapeHtml(err.message)}</div>`;
  }
}

function renderLeads() {
  const q = ($("lead-search")?.value || "").toLowerCase();

  const items = leadsCache.filter(l =>
    [l.name, l.email, l.company, l.status, l.notes]
      .join(" ")
      .toLowerCase()
      .includes(q)
  );

  $("leads-list").innerHTML = items.length
    ? items.map(l => `
      <article class="lead-card">
        <div>
          <h3>${escapeHtml(l.name)}</h3>
          <p>${escapeHtml(l.email || "No email")}${l.company ? " · " + escapeHtml(l.company) : ""}</p>
          <div class="lead-meta">
            <span class="tag">${escapeHtml(l.status || "New")}</span>
            <span class="tag">${l.contact_eligible ? "Approved for sending" : "Not approved for sending"}</span>
            ${l.notes ? `<span class="tag">${escapeHtml(l.notes)}</span>` : ""}
          </div>
        </div>
        <div class="button-row">
          <button class="secondary" data-toggle-eligible="${l.id}">${l.contact_eligible ? "Block sending" : "Allow sending"}</button>
          <button class="delete-button" data-delete-lead="${l.id}">Delete</button>
        </div>
      </article>
    `).join("")
    : '<div class="empty-state">No leads found. Add your first lead to get started.</div>';

  document.querySelectorAll("[data-delete-lead]").forEach(b =>
    b.addEventListener("click", () => deleteLead(b.dataset.deleteLead))
  );
  document.querySelectorAll("[data-toggle-eligible]").forEach(b =>
    b.addEventListener("click", () => toggleLeadEligibility(b.dataset.toggleEligible))
  );
}

$("lead-search").addEventListener("input", renderLeads);
$("refresh-leads").addEventListener("click", loadLeads);

$("add-lead-toggle").addEventListener("click", () => {
  $("lead-form").classList.toggle("hidden");
  $("lead-name").focus();
});

$("cancel-lead").addEventListener("click", () => {
  $("lead-form").reset();
  $("lead-form").classList.add("hidden");
});

$("lead-form").addEventListener("submit", async e => {
  e.preventDefault();
  if (!currentUser) return;

  const lead = {
    user_id: currentUser.id,
    name: $("lead-name").value.trim(),
    email: $("lead-email").value.trim() || null,
    company: $("lead-company").value.trim() || null,
    status: $("lead-status").value,
    notes: $("lead-notes").value.trim() || null
  };

  const btn = e.submitter;
  btn.disabled = true;

  try {
    const { error } = await db.from("leads").insert(lead);
    if (error) throw error;

    $("lead-form").reset();
    $("lead-form").classList.add("hidden");

    await loadLeads();
    message($("global-message"), "Lead saved to your cloud workspace.");
  } catch (err) {
    message($("global-message"), "Could not save lead: " + err.message, true);
  } finally {
    btn.disabled = false;
  }
});

async function deleteLead(id) {
  if (!confirm("Delete this lead?")) return;

  const { error } = await db
    .from("leads")
    .delete()
    .eq("id", id)
    .eq("user_id", currentUser.id);

  if (error) {
    message($("global-message"), error.message, true);
    return;
  }

  await loadLeads();
}

async function toggleLeadEligibility(id) {
  const lead = leadsCache.find(item => item.id === id);
  if (!lead || !currentUser) return;
  const nextValue = !lead.contact_eligible;
  const { error } = await db.from("leads")
    .update({ contact_eligible: nextValue })
    .eq("id", id)
    .eq("user_id", currentUser.id);
  if (error) {
    message($("global-message"), "Could not update sending permission: " + error.message, true);
    return;
  }
  await loadLeads();
  message($("global-message"), nextValue ? "Lead approved for campaign sending." : "Lead blocked from campaign sending.");
}
// CSV import: supports headers name,email,company,status,notes
$("csv-file").addEventListener("change", async e => {
  const file = e.target.files?.[0];
  if (!file || !currentUser) return;

  try {
    const text = await file.text();
    const rows = parseCSV(text);

    if (rows.length < 2) {
      throw new Error("The CSV needs a header row and at least one lead.");
    }

    const headers = rows[0].map(h => h.trim().toLowerCase());
    const idx = key => headers.indexOf(key);

    if (idx("name") < 0) {
      throw new Error('Add a "name" column to your CSV.');
    }

    const records = rows
      .slice(1)
      .filter(r => r.some(v => v.trim()))
      .map(r => ({
        user_id: currentUser.id,
        name: r[idx("name")]?.trim() || "",
        email: idx("email") >= 0 ? (r[idx("email")]?.trim() || null) : null,
        company: idx("company") >= 0 ? (r[idx("company")]?.trim() || null) : null,
        status: idx("status") >= 0 ? (r[idx("status")]?.trim() || "New") : "New",
        notes: idx("notes") >= 0 ? (r[idx("notes")]?.trim() || null) : null
      }))
      .filter(r => r.name);

    if (!records.length) {
      throw new Error("No valid lead rows were found.");
    }

    const { error } = await db.from("leads").insert(records);
    if (error) throw error;

    await loadLeads();
    message($("global-message"), `${records.length} leads imported successfully.`);
  } catch (err) {
    message($("global-message"), "CSV import failed: " + err.message, true);
  } finally {
    e.target.value = "";
  }
});

function parseCSV(input) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    const next = input[i + 1];

    if (c === '"' && quoted && next === '"') {
      cell += '"';
      i++;
    } else if (c === '"') {
      quoted = !quoted;
    } else if (c === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((c === "\n" || c === "\r") && !quoted) {
      if (c === "\r" && next === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += c;
    }
  }

  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }

  return rows;
}

// Campaigns and templates
async function loadCloudItems() {
  if (!currentUser) return;

  $("campaign-list").innerHTML =
    '<div class="empty-state">Loading campaigns…</div>';
  $("template-list").innerHTML =
    '<div class="empty-state">Loading templates…</div>';

  const [cr, tr] = await Promise.all([
    db.from("campaigns")
      .select("*")
      .eq("user_id", currentUser.id)
      .order("created_at", { ascending: false }),

    db.from("templates")
      .select("*")
      .eq("user_id", currentUser.id)
      .order("created_at", { ascending: false })
  ]);

  campaigns = cr.error ? [] : (cr.data || []);
  templates = tr.error ? [] : (tr.data || []);

  renderCloudItems();
  renderCampaignSendOptions();
  updateStats();

  if (cr.error) {
    $("campaign-list").innerHTML =
      `<div class="empty-state">Campaign error: ${escapeHtml(cr.error.message)}</div>`;
  }

  if (tr.error) {
    $("template-list").innerHTML =
      `<div class="empty-state">Template error: ${escapeHtml(tr.error.message)}</div>`;
  }
}

function renderCloudItems() {
  $("campaign-list").innerHTML = campaigns.length
    ? campaigns.map(c => `
      <article class="item-card">
        <div>
          <h3>${escapeHtml(c.name)}</h3>
          <p><strong>${escapeHtml(c.subject || "No subject added")}</strong></p>
          <p>${escapeHtml(c.body || "")}</p>
          <span class="tag">${escapeHtml(c.status || "Draft")} · ${Number(c.daily_target || 100)} emails/day preferred target</span>
        </div>
        <button class="delete-button" data-delete-campaign="${c.id}">Delete</button>
      </article>
    `).join("")
    : '<div class="empty-state">No campaign drafts yet. Create your first campaign.</div>';

  $("template-list").innerHTML = templates.length
    ? templates.map(t => `
      <article class="item-card">
        <div>
          <h3>${escapeHtml(t.name)}</h3>
          <p><strong>${escapeHtml(t.subject || "No subject")}</strong></p>
          <p>${escapeHtml(t.body || "")}</p>
          <span class="tag">Saved to your cloud workspace</span>
        </div>
        <button class="delete-button" data-delete-template="${t.id}">Delete</button>
      </article>
    `).join("")
    : '<div class="empty-state">No templates yet. Save your first email template.</div>';

  document.querySelectorAll("[data-delete-campaign]").forEach(b =>
    b.addEventListener("click", () =>
      deleteCloudItem("campaigns", b.dataset.deleteCampaign)
    )
  );

  document.querySelectorAll("[data-delete-template]").forEach(b =>
    b.addEventListener("click", () =>
      deleteCloudItem("templates", b.dataset.deleteTemplate)
    )
  );
}

$("campaign-form").addEventListener("submit", createCampaign);

async function createCampaign(e) {
  e.preventDefault();
  if (!currentUser) return;

  const name = $("campaign-name").value.trim();
  const subject = $("campaign-subject").value.trim();
  const body = $("campaign-body").value.trim();
  const dailyTarget = Number($("campaign-target").value);

  if (!name || !body || !Number.isInteger(dailyTarget) || dailyTarget < 1) {
    message(
      $("global-message"),
      "Complete the required fields and enter a valid daily target.",
      true
    );
    return;
  }

  const btn = e.submitter;
  btn.disabled = true;
  btn.textContent = "Saving…";

  try {
    const { error } = await db.from("campaigns").insert({
      user_id: currentUser.id,
      name,
      subject,
      body,
      status: "draft",
      daily_target: dailyTarget
    });

    if (error) throw error;

    $("campaign-form").reset();
    $("campaign-target").value = 100;

    await loadCloudItems();
    message($("global-message"), "Campaign saved successfully.");
  } catch (err) {
    message($("global-message"), "Could not save campaign: " + err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = "Save campaign";
  }
}

$("template-form").addEventListener("submit", async e => {
  e.preventDefault();
  if (!currentUser) return;

  const name = $("template-name").value.trim();
  const subject = $("template-subject").value.trim();
  const body = $("template-body").value.trim();

  if (!name || !body) {
    message($("global-message"), "Enter a template name and message.", true);
    return;
  }

  const btn = e.submitter;
  btn.disabled = true;
  btn.textContent = "Saving…";

  try {
    const { error } = await db.from("templates").insert({
      user_id: currentUser.id,
      name,
      subject,
      body
    });

    if (error) throw error;

    $("template-form").reset();
    await loadCloudItems();

    message($("global-message"), "Template saved successfully.");
  } catch (err) {
    message($("global-message"), "Could not save template: " + err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = "Save template";
  }
});

async function deleteCloudItem(table, id) {
  if (!confirm("Delete this item?")) return;

  const { error } = await db.from(table)
    .delete()
    .eq("id", id)
    .eq("user_id", currentUser.id);

  if (error) {
    message($("global-message"), error.message, true);
    return;
  }

  await loadCloudItems();
  message($("global-message"), "Item deleted.");
}
// Gmail account manager
function ensureGmailInterface() {
  if (!$("gmail-accounts-list")) return;
}

async function loadGmailAccounts() {
  if (!currentUser) return;
  ensureGmailInterface();

  const { data: sessionData } = await db.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) return;

  try {
    const response = await fetch(
      `${SUPABASE_URL}/functions/v1/gmail-connect?action=list`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: SUPABASE_PUBLISHABLE_KEY
        }
      }
    );

    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not load Gmail accounts.");

    gmailAccounts = result.accounts || [];
    renderGmailAccounts();
  } catch (err) {
    message($("gmail-message"), err.message, true);
  }
}

function renderGmailAccounts() {
  const list = $("gmail-accounts-list");
  if (list) {
    list.innerHTML = gmailAccounts.length
      ? gmailAccounts.map(account => `
        <div class="account-card">
          <div>
            <strong>${escapeHtml(account.email)}</strong>
            <p class="muted">Connected ${account.connected_at ? new Date(account.connected_at).toLocaleDateString() : ""}</p>
          </div>
          <span class="tag">Connected</span>
        </div>
      `).join("")
      : '<p class="muted">No Gmail accounts connected yet.</p>';
  }
  updateSendAccountOptions();
}

$("gmail-connect").addEventListener("click", async () => {
  const button = $("gmail-connect");
  button.disabled = true;
  message($("gmail-message"), "Opening Google sign-in…");

  try {
    const { data: sessionData, error: sessionError } = await db.auth.getSession();
    if (sessionError || !sessionData.session?.access_token) {
      throw new Error("Please sign in again.");
    }

    const response = await fetch(
      `${SUPABASE_URL}/functions/v1/gmail-connect?action=start`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${sessionData.session.access_token}`,
          apikey: SUPABASE_PUBLISHABLE_KEY
        }
      }
    );

    const result = await response.json();
    if (!response.ok || !result.url) {
      throw new Error(result.error || "Could not start Google connection.");
    }

    window.location.href = result.url;
  } catch (err) {
    message($("gmail-message"), err.message, true);
    button.disabled = false;
  }
});

$("gmail-refresh").addEventListener("click", loadGmailAccounts);

// Handle Google OAuth return
(async function handleGmailCallback() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("gmail_connected") === "1") {
    window.history.replaceState({}, document.title, window.location.pathname);
    message($("gmail-message"), "Google account connected successfully.");
    await loadGmailAccounts();
  } else if (params.get("gmail_error")) {
    message($("gmail-message"), params.get("gmail_error"), true);
    window.history.replaceState({}, document.title, window.location.pathname);
  }
})();

// Restore existing session after handlers are registered.
(async function restoreSession() {
  const { data } = await db.auth.getSession();
  if (data.session?.user && !currentUser) {
    showApp(data.session.user);
  } else if (!data.session?.user) {
    showAuth();
  }
})();

function updateSendAccountOptions() {
  const select = $("send-account");
  if (!select) return;

  const previous = select.value;
  select.innerHTML = '<option value="">Choose Gmail account</option>' +
    gmailAccounts.map(account =>
      `<option value="${escapeHtml(account.id)}">${escapeHtml(account.email)}</option>`
    ).join("");

  if (gmailAccounts.some(account => account.id === previous)) {
    select.value = previous;
  } else if (gmailAccounts.length === 1) {
    select.value = gmailAccounts[0].id;
  }
}

// Send one test email
$("send-test-email")?.addEventListener("click", async () => {
  const button = $("send-test-email");
  const accountId = $("send-account").value;
  const to = $("send-to").value.trim();
  const subject = $("send-subject").value.trim();
  const body = $("send-message").value.trim();

  if (!accountId || !to || !subject || !body) {
    return message($("send-email-status"), "Complete all fields first.", true);
  }

  button.disabled = true;
  button.textContent = "Sending…";
  message($("send-email-status"), "Sending test email…");

  try {
    const { data: sessionData, error: sessionError } = await db.auth.getSession();
    if (sessionError || !sessionData.session?.access_token) {
      throw new Error("Your session expired. Please sign in again.");
    }

    const response = await fetch(`${SUPABASE_URL}/functions/v1/gmail-send`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${sessionData.session.access_token}`,
        apikey: SUPABASE_PUBLISHABLE_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        account_id: accountId,
        to,
        subject,
        message: body
      })
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Email could not be sent.");

    message($("send-email-status"), "Test email sent successfully.");
  } catch (err) {
    message($("send-email-status"), err.message, true);
  } finally {
    button.disabled = false;
    button.textContent = "Send test email";
  }
});

// ========================================
// SAVED BULK EMAIL IMPORT
// Every imported address is inserted into Supabase, not kept only in the browser.
// ========================================
const bulkInput = $("bulk-emails");
const bulkCount = $("bulk-email-count");
const bulkStatus = $("bulk-import-status");

if (bulkInput && bulkCount) {
  bulkInput.addEventListener("input", () => {
    const found = bulkInput.value.match(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+/gi) || [];
    bulkCount.textContent = `${new Set(found.map(e => e.toLowerCase())).size.toLocaleString()} email addresses detected`;
  });
}

$("import-pasted-emails")?.addEventListener("click", async () => {
  const input = $("bulk-emails");
  const status = $("bulk-import-status");
  const button = $("import-pasted-emails");
  const approved = $("bulk-contact-approval")?.checked;

  if (!currentUser) return message(status, "Please sign in first.", true);
  if (!input?.value.trim()) return message(status, "Paste email addresses first.", true);
  if (!approved) return message(status, "Please confirm you have a lawful basis to contact these people and will honor opt-outs.", true);

  const found = input.value.match(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+/gi) || [];
  const emails = [...new Set(found.map(e => e.toLowerCase()))];
  if (!emails.length) return message(status, "No valid email addresses found.", true);

  button.disabled = true;
  button.textContent = "Saving…";
  message(status, `Saving ${emails.length.toLocaleString()} addresses to your cloud leads…`);

  try {
    let inserted = 0, duplicates = 0;
    for (let i = 0; i < emails.length; i += 300) {
      const batch = emails.slice(i, i + 300);
      const { data: existing, error: lookupError } = await db.from("leads")
        .select("email").eq("user_id", currentUser.id).in("email", batch);
      if (lookupError) throw lookupError;

      const seen = new Set((existing || []).map(x => String(x.email || "").toLowerCase()));
      const records = batch.filter(e => !seen.has(e)).map(email => ({
        user_id: currentUser.id,
        name: email.split("@")[0],
        email,
        status: "New",
        contact_eligible: true,
        unsubscribed: false
      }));

      duplicates += batch.length - records.length;
      if (records.length) {
        const { error } = await db.from("leads").insert(records);
        if (error) throw error;
        inserted += records.length;
      }

      message(status, `Saving… ${Math.min(i + batch.length, emails.length).toLocaleString()} / ${emails.length.toLocaleString()}`);
    }

    await loadLeads();
    input.value = "";
    if (bulkCount) bulkCount.textContent = "0 email addresses detected";
    $("bulk-contact-approval").checked = false;

    message(status, `Saved to Supabase: ${inserted.toLocaleString()} new leads. ${duplicates.toLocaleString()} duplicates skipped. These leads are now available to campaigns.`);
  } catch (err) {
    message(status, "Import failed: " + (err.message || "Unknown error"), true);
  } finally {
    button.disabled = false;
    button.textContent = "Import emails";
  }
});
// ========================================
// CAMPAIGN SENDING — reads saved leads and records every successful send.
// One selected Gmail account is used per run; accounts are not rotated to bypass limits.
// The browser must remain open while a run is active.
// ========================================
let campaignRun = { running: false, paused: false, stopped: false };

function renderCampaignSendOptions() {
  const select = $("sending-campaign");
  if (!select) return;

  const previous = select.value;
  select.innerHTML = '<option value="">Choose a saved campaign</option>' + campaigns.map(c =>
    `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`
  ).join("");

  if (campaigns.some(c => c.id === previous)) select.value = previous;
  else if (campaigns.length === 1) select.value = campaigns[0].id;
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function waitForSendResume() {
  while (campaignRun.paused && !campaignRun.stopped) await delay(300);
}

function updateAutomationStatus(text, error = false) {
  message($("automation-status"), text, error);
}

async function callGmailSend(sessionToken, accountId, to, subject, body) {
  const response = await fetch(`${SUPABASE_URL}/functions/v1/gmail-send`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${sessionToken}`,
      apikey: SUPABASE_PUBLISHABLE_KEY,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      account_id: accountId,
      to,
      subject,
      message: body
    })
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Gmail send failed (${response.status}).`);
  return result;
}

$("start-campaign-sending")?.addEventListener("click", async () => {
  if (campaignRun.running) return;

  const campaignId = $("sending-campaign")?.value;
  const accountId = $("send-account")?.value;
  const limit = Number($("emails-per-account")?.value || 0);
  const interval = Number($("send-interval")?.value || 0);
  const confirmed = $("send-compliance-confirm")?.checked;
  const campaign = campaigns.find(c => c.id === campaignId);

  if (!campaign) return updateAutomationStatus("Choose a saved campaign first.", true);
  if (!accountId) return updateAutomationStatus("Choose one connected Gmail account.", true);
  if (!Number.isInteger(limit) || limit < 1) return updateAutomationStatus("Enter a valid sending quantity.", true);
  if (!Number.isInteger(interval) || interval < 30) return updateAutomationStatus("Use an interval of at least 30 seconds.", true);
  if (!confirmed) return updateAutomationStatus("Confirm the recipients are appropriate to contact and that you will honor opt-outs.", true);

  if (!confirm(`Start this campaign using the selected Gmail account? It will send to eligible saved leads only, skip previous sends, and stop at ${limit} emails for this run.`)) return;

  const { data: sessionData, error: sessionError } = await db.auth.getSession();
  if (sessionError || !sessionData.session?.access_token) {
    return updateAutomationStatus("Your session expired. Sign in again.", true);
  }

  const token = sessionData.session.access_token;

  campaignRun = { running: true, paused: false, stopped: false };
  $("start-campaign-sending").disabled = true;
  $("pause-campaign-sending").disabled = false;
  $("stop-campaign-sending").disabled = false;

  let sent = 0, failed = 0;

  try {
    // Re-fetch saved leads from Supabase.
    const eligible = [];

    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from("leads")
        .select("id,email,name,contact_eligible,unsubscribed")
        .eq("user_id", currentUser.id)
        .eq("contact_eligible", true)
        .eq("unsubscribed", false)
        .not("email", "is", null)
        .order("created_at", { ascending: true })
        .range(from, from + 999);

      if (error) throw error;

      eligible.push(...(data || []).filter(x => x.email));
      if (!data || data.length < 1000) break;
    }

    if (!eligible.length) {
      throw new Error("No eligible saved leads. Import addresses with the approval box checked or use Allow sending on individual leads.");
    }

    const { data: history, error: historyError } = await db.from("campaign_sends")
      .select("lead_id")
      .eq("user_id", currentUser.id)
      .eq("campaign_id", campaignId)
      .eq("status", "sent");

    if (historyError) throw historyError;

    const alreadySent = new Set((history || []).map(x => x.lead_id));
    const queue = eligible.filter(x => !alreadySent.has(x.id));

    if (!queue.length) {
      throw new Error("All eligible leads have already received this campaign.");
    }

    const work = queue.slice(0, limit);

    updateAutomationStatus(
      `Starting: ${work.length} eligible recipients. ${alreadySent.size} previous sends will be skipped.`
    );

    for (let i = 0; i < work.length; i++) {
      await waitForSendResume();
      if (campaignRun.stopped) break;

      const lead = work[i];
      updateAutomationStatus(`Sending ${i + 1} of ${work.length}: ${lead.email}`);

      try {
        const body = String(campaign.body || "")
          .replace(/\{\{name\}\}/gi, lead.name || "there")
          .replace(/\{\{email\}\}/gi, lead.email);

        await callGmailSend(
          token,
          accountId,
          lead.email,
          campaign.subject || "",
          body
        );

        const { error: logError } = await db.from("campaign_sends").insert({
          user_id: currentUser.id,
          campaign_id: campaignId,
          lead_id: lead.id,
          recipient_email: lead.email,
          sender_account_id: accountId,
          status: "sent",
          sent_at: new Date().toISOString()
        });

        if (logError) {
          throw new Error(
            "Gmail accepted the message, but the send log could not be saved. Stop and check the campaign_sends table before retrying. " +
            logError.message
          );
        }

        sent++;
      } catch (err) {
        failed++;
        updateAutomationStatus(
          `Stopped after an error for ${lead.email}: ${err.message}`,
          true
        );
        break;
      }

      if (i < work.length - 1 && !campaignRun.stopped) {
        let remaining = interval;

        while (remaining > 0 && !campaignRun.stopped) {
          await waitForSendResume();
          if (campaignRun.stopped) break;

          await delay(500);
          remaining -= 0.5;
        }
      }
    }

    if (campaignRun.stopped) {
      updateAutomationStatus(
        `Stopped. ${sent} sent, ${failed} failed. Successful sends are saved and will be skipped next time.`
      );
    } else if (failed) {
      updateAutomationStatus(
        `Run ended with an error. ${sent} sent, ${failed} failed. Check the error above and reconnect Gmail if needed.`,
        true
      );
    } else {
      updateAutomationStatus(
        `Run complete. ${sent} emails sent and logged. Previous sends will be skipped next time.`
      );
    }
  } catch (err) {
    updateAutomationStatus(err.message || "Campaign could not start.", true);
  } finally {
    campaignRun.running = false;
    campaignRun.paused = false;
    $("start-campaign-sending").disabled = false;
    $("pause-campaign-sending").disabled = true;
    $("stop-campaign-sending").disabled = true;
    $("pause-campaign-sending").textContent = "Pause";
  }
});

$("pause-campaign-sending")?.addEventListener("click", () => {
  if (!campaignRun.running) return;

  campaignRun.paused = !campaignRun.paused;
  $("pause-campaign-sending").textContent = campaignRun.paused ? "Resume" : "Pause";

  updateAutomationStatus(
    campaignRun.paused ? "Paused. Your saved progress is safe." : "Resuming campaign…"
  );
});

$("stop-campaign-sending")?.addEventListener("click", () => {
  if (!campaignRun.running) return;

  campaignRun.stopped = true;
  campaignRun.paused = false;

  updateAutomationStatus("Stopping after the current email…");
});
