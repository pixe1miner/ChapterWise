import { SYLLABUS } from "./syllabus.js";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Replace with your values from Supabase > Project Settings > API
const SUPABASE_URL = "https://uxnjarusnqgzzphjduon.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_yOpNzPazzY7UHVn3e4mWqg_fUdWCfIw";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const STORAGE_KEY = "chapter_tracker_state_v1";
const THEME_KEY = "chapter_tracker_theme_v1";

const subjectKeys = Object.keys(SYLLABUS);
let activeSubjectKey = subjectKeys[0] || "";
let activeModalChapterId = null;
let currentUser = null;
let state = loadLocalState();

const els = {
  overallProgress: document.getElementById("overall-progress"),
  themeToggle: document.getElementById("theme-toggle"),
  authBtn: document.getElementById("auth-btn"),
  syncStatus: document.getElementById("sync-status"),
  subjectTabs: document.getElementById("subject-tabs"),
  chapterList: document.getElementById("chapter-list"),
  modal: document.getElementById("link-modal"),
  modalTitle: document.getElementById("modal-title"),
  linkForm: document.getElementById("link-form"),
  linkInput: document.getElementById("link-input"),
  removeLinkBtn: document.getElementById("remove-link-btn"),
  cancelModalBtn: document.getElementById("cancel-modal-btn")
};

function loadLocalState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      progress: parsed && typeof parsed.progress === "object" ? parsed.progress : {}
    };
  } catch {
    return { progress: {} };
  }
}

function saveLocalState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function getChapterRecord(chapterId) {
  const entry = state.progress[chapterId] || {};
  return {
    completed: Boolean(entry.completed),
    link: typeof entry.link === "string" ? entry.link.trim() : ""
  };
}

function isSafeUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function setSyncText(text) {
  els.syncStatus.textContent = text;
}

async function syncToCloud() {
  if (!currentUser) return;
  setSyncText("Syncing to cloud...");

  const { error } = await supabase
    .from("user_progress")
    .upsert(
      {
        user_id: currentUser.id,
        progress: state.progress,
        updated_at: new Date().toISOString()
      },
      { onConflict: "user_id" }
    );

  if (error) {
    console.error("Supabase sync error:", error);
    setSyncText("Cloud sync failed — saved locally on device");
  } else {
    setSyncText(`Backed up to cloud (${currentUser.email || "signed in"})`);
  }
}

async function pullFromCloud(user) {
  setSyncText("Restoring backup from cloud...");

  const { data, error } = await supabase
    .from("user_progress")
    .select("progress")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    console.error("Supabase pull error:", error);
    setSyncText("Could not load cloud backup — using local data");
    return;
  }

  const cloudProgress = data && typeof data.progress === "object" ? data.progress : {};
  const merged = { ...cloudProgress };

  for (const [chapterId, localEntry] of Object.entries(state.progress)) {
    const cloudEntry = cloudProgress[chapterId] || {};
    merged[chapterId] = {
      completed: Boolean(localEntry.completed || cloudEntry.completed),
      link: (localEntry.link || cloudEntry.link || "").trim()
    };
  }

  state.progress = merged;
  saveLocalState();
  renderAll();
  await syncToCloud();
}

function updateOverallProgress() {
  let total = 0;
  let completed = 0;

  for (const subj of Object.values(SYLLABUS)) {
    for (const ch of subj.chapters) {
      total += 1;
      if (getChapterRecord(ch.id).completed) completed += 1;
    }
  }

  els.overallProgress.textContent = `${completed} of ${total} chapters completed`;
}

function renderTabs() {
  els.subjectTabs.innerHTML = "";

  subjectKeys.forEach((key) => {
    const subj = SYLLABUS[key];
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tab-btn";
    btn.textContent = subj.name;
    const isSelected = key === activeSubjectKey;
    btn.setAttribute("aria-selected", String(isSelected));
    if (isSelected) btn.classList.add("active");

    btn.addEventListener("click", () => {
      activeSubjectKey = key;
      renderTabs();
      renderChapters();
    });

    els.subjectTabs.appendChild(btn);
  });
}

function renderChapters() {
  els.chapterList.innerHTML = "";
  const subj = SYLLABUS[activeSubjectKey];
  if (!subj) return;

  subj.chapters.forEach((chapter) => {
    const record = getChapterRecord(chapter.id);
    const hasLink = Boolean(record.link) && isSafeUrl(record.link);

    const card = document.createElement("article");
    card.className = `chapter-card${record.completed ? " is-done" : ""}`;

    const main = document.createElement("div");
    main.className = "chapter-main";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "chapter-checkbox";
    checkbox.checked = record.completed;
    checkbox.setAttribute("aria-label", `Mark ${chapter.title} as completed`);
    checkbox.addEventListener("change", async () => {
      state.progress[chapter.id] = {
        ...record,
        completed: checkbox.checked
      };
      saveLocalState();
      renderChapters();
      updateOverallProgress();
      await syncToCloud();
    });

    const title = document.createElement("span");
    title.className = "chapter-title";
    title.textContent = chapter.title;

    main.append(checkbox, title);

    const actions = document.createElement("div");
    actions.className = "chapter-actions";

    if (hasLink) {
      const watchBtn = document.createElement("a");
      watchBtn.className = "btn btn-primary";
      watchBtn.href = record.link;
      watchBtn.target = "_blank";
      watchBtn.rel = "noopener noreferrer";
      watchBtn.textContent = "Watch";
      actions.appendChild(watchBtn);
    }

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-ghost";
    editBtn.textContent = hasLink ? "Edit" : "Add Link";
    editBtn.addEventListener("click", () => openLinkModal(chapter));
    actions.appendChild(editBtn);

    card.append(main, actions);
    els.chapterList.appendChild(card);
  });
}

function openLinkModal(chapter) {
  activeModalChapterId = chapter.id;
  const record = getChapterRecord(chapter.id);
  els.modalTitle.textContent = chapter.title;
  els.linkInput.value = record.link;
  els.removeLinkBtn.style.display = record.link ? "inline-flex" : "none";

  if (typeof els.modal.showModal === "function") {
    els.modal.showModal();
  } else {
    els.modal.setAttribute("open", "");
  }
  els.linkInput.focus();
}

function closeLinkModal() {
  activeModalChapterId = null;
  if (typeof els.modal.close === "function" && els.modal.open) {
    els.modal.close();
  } else {
    els.modal.removeAttribute("open");
  }
}

els.linkForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!activeModalChapterId) return;

  const rawUrl = els.linkInput.value.trim();
  if (rawUrl && !isSafeUrl(rawUrl)) {
    alert("Please enter a valid http:// or https:// URL, or leave it blank.");
    return;
  }

  const current = getChapterRecord(activeModalChapterId);
  state.progress[activeModalChapterId] = {
    ...current,
    link: rawUrl
  };

  saveLocalState();
  renderChapters();
  closeLinkModal();
  await syncToCloud();
});

els.removeLinkBtn.addEventListener("click", async () => {
  if (!activeModalChapterId) return;

  const current = getChapterRecord(activeModalChapterId);
  state.progress[activeModalChapterId] = {
    ...current,
    link: ""
  };

  saveLocalState();
  renderChapters();
  closeLinkModal();
  await syncToCloud();
});

els.cancelModalBtn.addEventListener("click", closeLinkModal);

// Theme handling
function applyTheme(theme) {
  if (theme === "dark") {
    document.documentElement.dataset.theme = "dark";
  } else {
    delete document.documentElement.dataset.theme;
  }
  localStorage.setItem(THEME_KEY, theme);
}

const savedTheme =
  localStorage.getItem(THEME_KEY) ||
  (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light");
applyTheme(savedTheme);

els.themeToggle.addEventListener("click", () => {
  const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(nextTheme);
});

// Supabase Email Magic Link Auth
els.authBtn.addEventListener("click", async () => {
  if (currentUser) {
    await supabase.auth.signOut();
    return;
  }

  const email = window.prompt("Enter your email to receive a sign-in link:");
  if (!email || !email.trim()) return;

  setSyncText("Sending sign-in link...");
  const { error } = await supabase.auth.signInWithOtp({
    email: email.trim(),
    options: {
      emailRedirectTo: window.location.origin + window.location.pathname
    }
  });

  if (error) {
    console.error("Email sign-in error:", error);
    setSyncText(`Sign-in issue: ${error.message}`);
  } else {
    setSyncText(`Check ${email.trim()} and tap the sign-in link`);
  }
});

supabase.auth.onAuthStateChange(async (_event, session) => {
  currentUser = session?.user || null;
  if (currentUser) {
    els.authBtn.textContent = "Sign out";
    await pullFromCloud(currentUser);
  } else {
    els.authBtn.textContent = "Sign in with Email";
    setSyncText("Local only — sign in with email to back up to cloud");
  }
});

function renderAll() {
  renderTabs();
  renderChapters();
  updateOverallProgress();
}

renderAll();