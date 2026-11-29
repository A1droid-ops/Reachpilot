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

  $("leads-list").innerHTML =
    '<div class="empty-state">Loading your leads…</div>';

  const { data, error } = await db
    .from("leads")
    .select("*")
    .eq("user_id", currentUser.id)
    .order("created_at", { ascending: false });

  if (error) {
    $("leads-list").innerHTML =
      `<div class="empty-state">Could not load leads: ${escapeHtml(error.message)}</div>`;
    return;
  }

  leadsCache = data || [];
  renderLeads();
  updateStats();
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
            ${l.notes ? `<span class="tag">${escapeHtml(l.notes)}</span>` : ""}
          </div>
        </div>
        <button class="delete-button" data-delete-lead="${l.id}">Delete</button>
      </article>
    `).join("")
    : '<div class="empty-state">No leads found. Add your first lead to get started.</div>';

  document.querySelectorAll("[data-delete-lead]").forEach(b =>
    b.addEventListener("click", () => deleteLead(b.dataset.deleteLead))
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

  const { error } = await db
    .from(table)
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
const GMAIL_FUNCTION_URL = `${SUPABASE_URL}/functions/v1/gmail-connect`;

function ensureGmailInterface() {
  const section = $("view-gmail");
  if (!section) return;

  const heading = section.querySelector("h3");
  if (heading) heading.textContent = "Connected Gmail accounts";

  // Remove the old static setup warning and status text.
  section.querySelectorAll("p").forEach(p => {
    if (
      p.id !== "gmail-message" &&
      (
        p.textContent.includes("Google connection is not configured") ||
        p.textContent.includes("secure Gmail connection needs Google OAuth setup") ||
        p.textContent.includes("No Gmail account is connected")
      )
    ) {
      p.remove();
    }
  });

  let list = $("gmail-accounts-list");

  if (!list) {
    list = document.createElement("div");
    list.id = "gmail-accounts-list";
    list.className = "account-list";

    const status = $("gmail-message");

    if (status?.parentNode) {
      status.parentNode.insertBefore(list, status.nextSibling);
    } else {
      section.appendChild(list);
    }
  }

  let refresh = $("gmail-refresh");

  if (!refresh) {
    refresh = document.createElement("button");
    refresh.id = "gmail-refresh";
    refresh.type = "button";
    refresh.className = "secondary";
    refresh.textContent = "Refresh accounts";

    const button = $("gmail-connect");

    if (button?.parentNode) {
      button.parentNode.insertBefore(refresh, button.nextSibling);
    } else {
      section.appendChild(refresh);
    }

    refresh.addEventListener("click", loadGmailAccounts);
  }

  const connect = $("gmail-connect");
  if (connect) connect.textContent = "Connect another Gmail account";

  return list;
}

async function loadGmailAccounts() {
  if (!currentUser) return;

  const list = ensureGmailInterface();
  if (!list) return;

  list.innerHTML =
    '<div class="empty-state">Loading connected accounts…</div>';

  try {
    const { data, error } = await db.auth.getSession();
    if (error) throw error;

    const token = data.session?.access_token;

    if (!token) {
      throw new Error("Your session has expired. Please sign in again.");
    }

    const response = await fetch(`${GMAIL_FUNCTION_URL}?action=list`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_PUBLISHABLE_KEY
      }
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Could not load Gmail accounts.");
    }

    gmailAccounts = result.accounts || [];
    renderGmailAccounts();
  } catch (err) {
    list.innerHTML =
      `<div class="empty-state">Could not load Gmail accounts: ${escapeHtml(err.message)}</div>`;
  }
}

function renderGmailAccounts() {
  const list = $("gmail-accounts-list");
  if (!list) return;

  if (!gmailAccounts.length) {
    list.innerHTML =
      '<div class="empty-state">No Gmail accounts connected yet. Select “Connect another Gmail account” to add one.</div>';
    return;
  }

  list.innerHTML = gmailAccounts.map(account => `
    <article class="item-card">
      <div>
        <h3>${escapeHtml(account.email)}</h3>
        <p><span class="tag">Connected</span></p>
        <p class="tiny muted">Added ${
          account.connected_at
            ? new Date(account.connected_at).toLocaleString()
            : "recently"
        }</p>
      </div>
    </article>
  `).join("");
}

$("gmail-connect").addEventListener("click", async () => {
  const button = $("gmail-connect");
  const output = $("gmail-message");

  if (!currentUser) {
    message(output, "Please sign in first.", true);
    return;
  }

  button.disabled = true;
  button.textContent = "Connecting…";
  message(output, "Preparing secure Google connection…");

  try {
    const { data, error } = await db.auth.getSession();
    if (error) throw error;

    const session = data.session;

    if (!session?.access_token) {
      throw new Error("Your session has expired. Please sign in again.");
    }

    const response = await fetch(`${GMAIL_FUNCTION_URL}?action=start`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        apikey: SUPABASE_PUBLISHABLE_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({})
    });

    const result = await response.json();

    if (!response.ok || !result.url) {
      throw new Error(result.error || "Could not start Gmail connection.");
    }

    window.location.assign(result.url);
  } catch (err) {
    message(output, err.message || "Gmail connection failed.", true);
    button.disabled = false;
    button.textContent = "Connect another Gmail account";
  }
});

// Handle Google OAuth return
const gmailParams = new URLSearchParams(window.location.search);
const gmailStatus = gmailParams.get("gmail");

if (gmailStatus === "connected") {
  message($("gmail-message"), "Google account connected successfully.");
  history.replaceState({}, document.title, window.location.pathname);
} else if (gmailStatus === "error") {
  message(
    $("gmail-message"),
    gmailParams.get("message") || "Google connection failed. Please try again.",
    true
  );

  history.replaceState({}, document.title, window.location.pathname);
}

// Restore existing session after handlers are registered.
(async () => {
  const { data, error } = await db.auth.getSession();

  if (error) {
    message($("auth-message"), error.message, true);
  }

  if (data?.session?.user) {
    showApp(data.session.user);
  } else {
    showAuth();
  }
})();

function updateSendAccountOptions() {
  const select = $("send-account");
  if (!select) return;

  const previous = select.value;

  select.innerHTML =
    '<option value="">Choose Gmail account</option>' +
    gmailAccounts.map(a =>
      `<option value="${escapeHtml(a.id)}">${escapeHtml(a.email)}</option>`
    ).join("");

  if (gmailAccounts.some(a => a.id === previous)) {
    select.value = previous;
  } else if (gmailAccounts.length === 1) {
    select.value = gmailAccounts[0].id;
  }
}

const originalRenderGmailAccounts = renderGmailAccounts;

renderGmailAccounts = function () {
  originalRenderGmailAccounts();
  updateSendAccountOptions();
};

$("send-test-email")?.addEventListener("click", async () => {
  const button = $("send-test-email");
  const status = $("send-email-status");

  const account_id = $("send-account").value;
  const to = $("send-to").value.trim();
  const subject = $("send-subject").value.trim();
  const messageText = $("send-message").value.trim();

  if (!account_id || !to || !subject || !messageText) {
    message(status, "Complete all fields first.", true);
    return;
  }

  if (!confirm(`Send this test email to ${to}?`)) return;

  button.disabled = true;
  button.textContent = "Sending…";
  message(status, "Sending your test email…");

  try {
    const { data, error } = await db.auth.getSession();
    if (error) throw error;

    const token = data.session?.access_token;
    if (!token) throw new Error("Please sign in again.");

    const response = await fetch(
      `${SUPABASE_URL}/functions/v1/gmail-send`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: SUPABASE_PUBLISHABLE_KEY,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          account_id,
          to,
          subject,
          message: messageText
        })
      }
    );

    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Email could not be sent.");

    message(status, `Success! Gmail accepted the email for ${result.to}.`);
  } catch (err) {
    message(status, err.message || "Sending failed.", true);
  } finally {
    button.disabled = false;
    button.textContent = "Send test email";
  }
});

// ========================================
// REACHPILOT — EMAIL CAMPAIGN AUTOMATION
// ========================================

const automation = {
  running: false,
  paused: false,
  stopped: false,
  sent: 0,
  accountCounts: {},
  timer: null
};

function automationStatus(text, error = false) {
  message($("automation-status"), text, error);
}

function updateAutomationCampaignSelector() {
  const controls = $("emails-per-account")?.closest(".section-card");
  if (!controls) return;

  let select = $("automation-campaign");

  if (!select) {
    const label = document.createElement("label");
    label.htmlFor = "automation-campaign";
    label.textContent = "Campaign to send";

    select = document.createElement("select");
    select.id = "automation-campaign";
    select.innerHTML = '<option value="">Choose a saved campaign</option>';

    const limitLabel = controls.querySelector('label[for="emails-per-account"]');

    if (limitLabel) {
      controls.insertBefore(label, limitLabel);
      controls.insertBefore(select, limitLabel);
    } else {
      controls.prepend(select);
      controls.prepend(label);
    }
  }

  const previous = select.value;

  select.innerHTML =
    '<option value="">Choose a saved campaign</option>' +
    campaigns.map(c =>
      `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`
    ).join("");

  if (campaigns.some(c => String(c.id) === previous)) {
    select.value = previous;
  }
}

function renderAutomationAccounts() {
  const container = $("account-sending-status");
  if (!container) return;

  if (!gmailAccounts.length) {
    container.innerHTML = '<p class="muted">No connected Gmail accounts.</p>';
    return;
  }

  container.innerHTML = `
    <h3>Account sending status</h3>
    ${gmailAccounts.map(account => `
      <div class="item-card">
        <strong>${escapeHtml(account.email)}</strong>
        <p class="muted">
          Sent this run: ${automation.accountCounts[account.id] || 0}
        </p>
      </div>
    `).join("")}
  `;
}

function automationWait(ms) {
  return new Promise(resolve => {
    automation.timer = setTimeout(resolve, ms);
  });
}

async function waitWhilePaused() {
  while (automation.paused && !automation.stopped) {
    await automationWait(500);
  }
}

function getPreviouslySent(campaignId) {
  try {
    return new Set(
      JSON.parse(localStorage.getItem("reachpilot_sent_" + campaignId) || "[]")
    );
  } catch {
    return new Set();
  }
}

function savePreviouslySent(campaignId, sentSet) {
  localStorage.setItem(
    "reachpilot_sent_" + campaignId,
    JSON.stringify([...sentSet])
  );
}

async function sendCampaignEmail(account, lead, campaign, token) {
  const subject = String(campaign.subject || "").replace(
    /\{\{name\}\}/gi,
    lead.name || ""
  );

  const body = String(campaign.body || "")
    .replace(/\{\{name\}\}/gi, lead.name || "")
    .replace(/\{\{company\}\}/gi, lead.company || "");

  const response = await fetch(
    `${SUPABASE_URL}/functions/v1/gmail-send`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_PUBLISHABLE_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        account_id: account.id,
        to: lead.email,
        subject,
        message: body
      })
    }
  );

  const result = await response.json();

  if (!response.ok) {
    throw new Error(result.error || `Could not send to ${lead.email}`);
  }

  return result;
}

async function startCampaignAutomation() {
  if (automation.running) return;

  updateAutomationCampaignSelector();

  const campaignId = $("automation-campaign")?.value;
  const campaign = campaigns.find(c => String(c.id) === campaignId);

  const limit = Number($("emails-per-account")?.value);
  const interval = Number($("send-interval")?.value);

  if (!campaign) {
    automationStatus("Choose a saved campaign first.", true);
    return;
  }

  if (!gmailAccounts.length) {
    automationStatus("Connect at least one Gmail account first.", true);
    return;
  }

  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    automationStatus("Enter an account limit between 1 and 100.", true);
    return;
  }

  if (!Number.isInteger(interval) || interval < 30) {
    automationStatus("The interval must be at least 30 seconds.", true);
    return;
  }

  const recipients = leadsCache.filter(lead =>
    lead.email &&
    !["unsubscribed", "bounced", "do not contact"].includes(
      String(lead.status || "").trim().toLowerCase()
    )
  );

  if (!recipients.length) {
    automationStatus("No eligible leads with email addresses were found.", true);
    return;
  }

  const previouslySent = getPreviouslySent(campaign.id);
  const pending = recipients.filter(
    lead => !previouslySent.has(lead.email.toLowerCase())
  );

  if (!pending.length) {
    automationStatus("All eligible leads have already received this campaign.");
    return;
  }

  const capacity = gmailAccounts.length * limit;

  if (pending.length > capacity) {
    automationStatus(
      `${pending.length} recipients are waiting, but your account limits allow ${capacity} in this run. Increase the limit only if it is within your providers' rules.`,
      true
    );
    return;
  }

  const confirmed = confirm(
    `Campaign: ${campaign.name}\n` +
    `Recipients: ${pending.length}\n` +
    `Connected accounts: ${gmailAccounts.length}\n` +
    `Maximum per account: ${limit}\n` +
    `Interval: ${interval} seconds\n\n` +
    `Confirm that every recipient has agreed to receive these emails, and that unsubscribed or objecting contacts are excluded. Start sending?`
  );

  if (!confirmed) return;

  const { data, error } = await db.auth.getSession();

  if (error || !data.session?.access_token) {
    automationStatus("Your session has expired. Please sign in again.", true);
    return;
  }

  automation.running = true;
  automation.paused = false;
  automation.stopped = false;
  automation.sent = 0;
  automation.accountCounts = {};

  gmailAccounts.forEach(account => {
    automation.accountCounts[account.id] = 0;
  });

  const startButton = $("start-campaign-sending");
  const pauseButton = $("pause-campaign-sending");

  if (startButton) startButton.disabled = true;
  if (pauseButton) {
    pauseButton.disabled = false;
    pauseButton.textContent = "Pause";
  }

  renderAutomationAccounts();

  let accountIndex = 0;
  let completed = 0;
  let failure = null;

  try {
    for (const lead of pending) {
      await waitWhilePaused();

      if (automation.stopped) break;

      // Find the next account that has not reached its configured limit.
      let account = null;

      for (let i = 0; i < gmailAccounts.length; i++) {
        const candidate = gmailAccounts[accountIndex % gmailAccounts.length];
        accountIndex++;

        if (automation.accountCounts[candidate.id] < limit) {
          account = candidate;
          break;
        }
      }

      if (!account) break;

      try {
        await sendCampaignEmail(
          account,
          lead,
          campaign,
          data.session.access_token
        );

        automation.accountCounts[account.id]++;
        automation.sent++;
        completed++;

        previouslySent.add(lead.email.toLowerCase());
        savePreviouslySent(campaign.id, previouslySent);

        renderAutomationAccounts();

        automationStatus(
          `Sending: ${automation.sent} sent. ${pending.length - completed} remaining.`
        );
      } catch (err) {
        failure = err.message;
        break;
      }

      if (completed < pending.length && !automation.stopped) {
        await automationWait(interval * 1000);
      }
    }
  } finally {
    automation.running = false;
    automation.paused = false;

    if (startButton) startButton.disabled = false;
    if (pauseButton) {
      pauseButton.disabled = true;
      pauseButton.textContent = "Pause";
    }

    if (failure) {
      automationStatus(
        `${automation.sent} sent before an error: ${failure}`,
        true
      );
    } else if (automation.stopped) {
      automationStatus(`Sending stopped. ${automation.sent} emails sent.`);
    } else {
      automationStatus(
        `Finished this run. ${automation.sent} emails sent.`
      );
    }

    renderAutomationAccounts();
  }
}

// Start
$("start-campaign-sending")?.addEventListener(
  "click",
  startCampaignAutomation
);

// Pause / resume
$("pause-campaign-sending")?.addEventListener("click", () => {
  if (!automation.running) return;

  automation.paused = !automation.paused;

  $("pause-campaign-sending").textContent =
    automation.paused ? "Resume" : "Pause";

  automationStatus(
    automation.paused ? "Sending paused." : "Sending resumed."
  );
});

// Stop
$("stop-campaign-sending")?.addEventListener("click", () => {
  if (!automation.running) return;

  automation.stopped = true;
  automation.paused = false;
  clearTimeout(automation.timer);

  automationStatus("Stopping after the current email...");
});

// Refresh campaign selector when campaigns load.
const previousRenderCloudItems = renderCloudItems;

renderCloudItems = function () {
  previousRenderCloudItems();
  updateAutomationCampaignSelector();
};

// Refresh account status when accounts load.
const previousRenderGmailAccounts = renderGmailAccounts;

renderGmailAccounts = function () {
  previousRenderGmailAccounts();
  updateSendAccountOptions();
  renderAutomationAccounts();
  updateAutomationCampaignSelector();
};

// Initial setup
updateAutomationCampaignSelector();
renderAutomationAccounts();

// ========================================
// REACHPILOT — BULK EMAIL IMPORT
// ========================================

$("import-pasted-emails")?.addEventListener("click", async () => {
  const input = $("bulk-emails");
  const status = $("bulk-import-status");
  const button = $("import-pasted-emails");

  if (!currentUser) {
    message(status, "Please sign in first.", true);
    return;
  }

  const pasted = input.value.trim();

  if (!pasted) {
    message(status, "Paste your email addresses first.", true);
    return;
  }

  // Extract email addresses from pasted text.
  const found = pasted.match(
    /[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?)+/g
  ) || [];

  const uniqueEmails = [...new Set(
    found.map(email => email.toLowerCase())
  )];

  if (!uniqueEmails.length) {
    message(status, "No valid email addresses were found.", true);
    return;
  }

  button.disabled = true;
  button.textContent = "Importing...";
  message(status, `Preparing ${uniqueEmails.length} email addresses...`);

  try {
    let inserted = 0;
    let skipped = 0;

    // Process in batches to avoid oversized database requests.
    for (let i = 0; i < uniqueEmails.length; i += 500) {
      const batch = uniqueEmails.slice(i, i + 500);

      const { data: existing, error: lookupError } = await db
        .from("leads")
        .select("email")
        .eq("user_id", currentUser.id)
        .in("email", batch);

      if (lookupError) throw lookupError;

      const existingSet = new Set(
        (existing || []).map(item => item.email.toLowerCase())
      );

      const newRecords = batch
        .filter(email => !existingSet.has(email))
        .map(email => ({
          user_id: currentUser.id,
          name: email.split("@")[0],
          email,
          status: "New"
        }));

      skipped += batch.length - newRecords.length;

      if (newRecords.length) {
        const { error: insertError } = await db
          .from("leads")
          .insert(newRecords);

        if (insertError) throw insertError;

        inserted += newRecords.length;
      }

      message(
        status,
        `Importing... ${Math.min(i + 500, uniqueEmails.length)} of ${uniqueEmails.length}`
      );
    }

    input.value = "";
    await loadLeads();

    message(
      status,
      `Import complete! ${inserted} new emails added. ${skipped} duplicates skipped.`
    );

  } catch (err) {
    message(status, "Import failed: " + err.message, true);
  } finally {
    button.disabled = false;
    button.textContent = "Import emails";
  }
});

