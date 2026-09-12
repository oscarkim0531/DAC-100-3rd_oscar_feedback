"use strict";

const STORAGE_KEY = "dac100-oscar-mentor-desk-v1";
const DRAFT_KEY = "dac100-oscar-feedback-drafts-v1";
const PARTICIPANT_PROFILE_VERSION = 23;
const PROFILE_RENAMES = {
  "mentee-nickname-pending-01": "찌니",
  "mentee-godori": "고도리",
  "mentee-haru-kkeut": "하루 끝",
  "mentee-roster-mingu": "이민구",
  "mentee-roster-yebu": "왕초보애부",
  "mentee-roster-baker": "베이크",
  "mentee-roster-daun": "다은",
  "mentee-roster-ddongmongdieonni": "똥궁디언니",
  "mentee-roster-longdi": "뭉디",
  "mentee-roster-keurorong": "크르릉",
  "mentee-roster-dadorol": "도톨",
  "mentee-roster-kwonssine": "권과장",
};

const CERTIFICATION_STATUS_META = {
  pending: { label: "피드백 대기", className: "is-pending", order: 0, prefix: "" },
  skipped: { label: "피드백 생략", className: "is-skipped", order: 1, prefix: "— " },
  done: { label: "피드백 완료", className: "is-done", order: 2, prefix: "✓ " },
};

function certificationStatusMeta(status) {
  return CERTIFICATION_STATUS_META[status] || CERTIFICATION_STATUS_META.pending;
}

const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];

const appShell = $(".app-shell");
const sidebar = $("#sidebar");
const sidebarScrim = $("#sidebar-scrim");
const toast = $("#toast");
const projectCards = $$(".project-card");

const projectData = new Map(
  projectCards.map((card) => [
    String(card.dataset.project),
    {
      number: String(card.dataset.project),
      title: card.dataset.title,
      client: card.dataset.client,
      start: card.dataset.start,
      end: card.dataset.end,
      checkpoint: card.dataset.checkpoint,
      checkpointStep: Number(card.dataset.checkpointStep || 0),
      checkpointTitle: card.dataset.checkpointTitle || "",
      steps: $$(".step-plan li", card).map((item, index) => ({
        number: index + 1,
        title: item.textContent.replace(/^\d+\s*/, "").trim(),
      })),
    },
  ]),
);

const breakPeriods = $$("#break-period-data [data-start]").map((period) => ({
  start: period.dataset.start,
  end: period.dataset.end,
  title: period.dataset.title,
}));

const participantProfiles = $$("#participant-seed-data [data-seed-id]").map((participant) => ({
  id: participant.dataset.seedId,
  nickname: participant.dataset.nickname,
  role: participant.dataset.role,
  goal: participant.dataset.goal,
  concern: participant.dataset.concern,
  intro: $(".participant-intro", participant).content.textContent.trim(),
  introPending: participant.dataset.introPending === "true",
  createdAt: participant.dataset.updated,
  updatedAt: participant.dataset.updated,
}));

const assignmentSeeds = Object.fromEntries(
  $$("#assignment-seed-data [data-project]").map((assignment) => [
    assignment.dataset.project,
    $$('[data-mentee-id]', assignment).map((mentee) => mentee.dataset.menteeId),
  ]),
);

let state = loadState();
let toastTimer;
let currentView = "dashboard";
let selectedCertificationFiles = [];
let removedCertificationImageIds = [];
let selectedMyCertificationFiles = [];
let removedMyCertificationImageIds = [];
let selectedMyProject = "1";
let remoteStorageReady = false;

function defaultState() {
  return {
    version: PARTICIPANT_PROFILE_VERSION,
    mentees: participantProfiles.map((participant) => ({ ...participant })),
    certifications: [],
    myCertifications: [],
    feedbacks: [],
    assignments: Object.fromEntries([...projectData.keys()].map((project) => [project, assignmentSeeds[project] || []])),
  };
}

function normalizeState(saved) {
  const needsParticipantMigration = Number(saved.version || 1) < PARTICIPANT_PROFILE_VERSION;
  const renamedMentees = saved.mentees.map((mentee) => (
    PROFILE_RENAMES[mentee.id] ? { ...mentee, nickname: PROFILE_RENAMES[mentee.id] } : mentee
  ));
  const syncedMentees = renamedMentees.map((mentee) => {
    const seed = participantProfiles.find((participant) => participant.id === mentee.id);
    if (!seed) return mentee;
    const seedIsNewer = new Date(seed.updatedAt).getTime() > new Date(mentee.updatedAt || 0).getTime();
    return mentee.introPending || seedIsNewer ? { ...mentee, ...seed, createdAt: mentee.createdAt || seed.createdAt } : mentee;
  });
  const migratedMentees = needsParticipantMigration
    ? [
        ...syncedMentees,
        ...participantProfiles.filter((participant) => !syncedMentees.some(
          (mentee) => mentee.id === participant.id || mentee.nickname.trim().toLocaleLowerCase("ko") === participant.nickname.toLocaleLowerCase("ko"),
        )),
      ]
    : syncedMentees;
  const cleanedMentees = migratedMentees.map(({ background, tools, ...mentee }) => mentee);
  const normalized = {
    ...defaultState(),
    ...saved,
    mentees: cleanedMentees,
    myCertifications: Array.isArray(saved.myCertifications) ? saved.myCertifications : [],
  };
  const hasSavedAssignments = saved.assignments && typeof saved.assignments === "object";
  [...projectData.keys()].forEach((project) => {
    const assigned = needsParticipantMigration && assignmentSeeds[project]
      ? assignmentSeeds[project]
      : hasSavedAssignments && Array.isArray(saved.assignments[project])
      ? saved.assignments[project]
      : saved.certifications.filter((item) => item.project === project).map((item) => item.menteeId);
    normalized.assignments[project] = [...new Set(assigned)].filter((id) => normalized.mentees.some((mentee) => mentee.id === id));
  });
  normalized.version = PARTICIPANT_PROFILE_VERSION;
  return normalized;
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!saved || !Array.isArray(saved.mentees) || !Array.isArray(saved.certifications) || !Array.isArray(saved.feedbacks)) {
      return defaultState();
    }
    return normalizeState(saved);
  } catch {
    return defaultState();
  }
}

function saveState(message) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  if (message) showToast(message);
}

function setServerStatus(label, status = "") {
  const indicator = $("#server-save-status");
  if (!indicator) return;
  indicator.textContent = label;
  indicator.classList.toggle("is-connected", status === "connected");
  indicator.classList.toggle("is-error", status === "error");
}

function remoteRecordToLocal(record) {
  return {
    id: record.id,
    menteeId: record.menteeId,
    date: record.date,
    project: String(record.project),
    step: Number(record.step),
    title: record.title || "",
    link: record.link || "",
    content: record.content || "",
    question: record.question || "",
    mentorDirection: record.mentorDirection || "",
    note: record.note || "",
    status: record.status || "pending",
    images: Array.isArray(record.images) ? record.images : [],
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function remoteFeedbackToLocal(record) {
  const feedback = record.feedback;
  if (!feedback) return null;
  return {
    id: feedback.id,
    certificationId: feedback.certificationId,
    menteeId: feedback.menteeId,
    project: String(feedback.project),
    step: Number(feedback.step),
    praise: feedback.praise || "",
    priority: feedback.priority || "",
    reason: feedback.reason || "",
    action: feedback.action || "",
    encouragement: feedback.encouragement || "",
    finalText: feedback.finalText || "",
    createdAt: feedback.createdAt,
    updatedAt: feedback.updatedAt,
  };
}

function remoteMyCertificationToLocal(record) {
  return {
    id: record.id,
    date: record.date,
    project: String(record.project),
    step: Number(record.step),
    title: record.title || "",
    content: record.content || "",
    learning: record.learning || "",
    difficulty: record.difficulty || "",
    note: record.note || "",
    images: Array.isArray(record.images) ? record.images : [],
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function certificationPayload(record) {
  const mentee = getMentee(record.menteeId) || {};
  return {
    ...record,
    mentee: {
      nickname: mentee.nickname || "삭제된 멘티",
      role: mentee.role || "",
      goal: mentee.goal || "",
      concern: mentee.concern || "",
      intro: mentee.intro || "",
    },
  };
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "서버 요청을 처리하지 못했습니다.");
  return result;
}

async function uploadCertificationRecord(record, files = []) {
  const form = new FormData();
  form.set("payload", JSON.stringify(certificationPayload(record)));
  files.forEach((file) => form.append("images", file, file.name));
  const result = await requestJson("/api/certifications", { method: "POST", body: form });
  return result.records?.[0];
}

async function uploadMyCertificationRecord(record, files = []) {
  const form = new FormData();
  form.set("payload", JSON.stringify(record));
  files.forEach((file) => form.append("images", file, file.name));
  const result = await requestJson("/api/my-certifications", { method: "POST", body: form });
  return result.record;
}

async function initializeRemoteStorage() {
  setServerStatus("서버 연결 확인 중");
  try {
    let result = await requestJson("/api/certifications");
    const remoteIds = new Set(result.records.map((record) => record.id));
    const unsynced = state.certifications.filter((certification) => !remoteIds.has(certification.id));
    if (unsynced.length > 0) {
      for (const certification of unsynced) await uploadCertificationRecord(certification);
      result = await requestJson("/api/certifications");
    }
    state.certifications = result.records.map(remoteRecordToLocal);
    state.feedbacks = result.records.map(remoteFeedbackToLocal).filter(Boolean);

    let myResult = await requestJson("/api/my-certifications");
    const remoteMyIds = new Set(myResult.records.map((record) => record.id));
    const unsyncedMyRecords = state.myCertifications.filter((record) => !remoteMyIds.has(record.id));
    if (unsyncedMyRecords.length > 0) {
      for (const record of unsyncedMyRecords) await uploadMyCertificationRecord(record);
      myResult = await requestJson("/api/my-certifications");
    }
    state.myCertifications = myResult.records.map(remoteMyCertificationToLocal);
    remoteStorageReady = true;
    saveState();
    setServerStatus("서버에 안전하게 저장", "connected");
    renderAll();
  } catch (error) {
    remoteStorageReady = false;
    setServerStatus("기기 저장 모드", "error");
    showToast(`서버 연결 전까지 기기에 임시 저장합니다. ${error.message}`);
  }
}

function loadDrafts() {
  try {
    return JSON.parse(localStorage.getItem(DRAFT_KEY)) || {};
  } catch {
    return {};
  }
}

function saveDraft(certificationId) {
  const draftKey = certificationId || "unselected";
  const drafts = loadDrafts();
  drafts[draftKey] = collectFeedbackFields();
  localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts));
}

function removeDraft(certificationId) {
  const drafts = loadDrafts();
  delete drafts[certificationId || "unselected"];
  localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts));
}

function uid(prefix) {
  const randomId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${randomId}`;
}

function localISO(date = new Date()) {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

function parseDate(value) {
  return new Date(`${value}T00:00:00`);
}

function inclusiveDayDifference(start, end) {
  return Math.floor((parseDate(end) - parseDate(start)) / 86400000) + 1;
}

function isBetween(value, start, end) {
  return value >= start && value <= end;
}

function formatDate(value, options = {}) {
  if (!value) return "날짜 미확인";
  const defaults = { month: "short", day: "numeric" };
  return new Intl.DateTimeFormat("ko-KR", { ...defaults, ...options }).format(parseDate(value));
}

function initials(nickname = "?") {
  return nickname.trim().slice(0, 1).toUpperCase() || "?";
}

function showToast(message) {
  clearTimeout(toastTimer);
  const dialog = $("dialog[open]");
  const notice = dialog && $(".dialog-notice", dialog);
  if (notice) {
    toast.classList.remove("is-visible");
    notice.textContent = message;
    notice.hidden = false;
    notice.scrollIntoView({ block: "nearest" });
    return;
  }
  // Native modal dialogs occupy the top layer, above any ordinary z-index.
  (dialog || document.body).append(toast);
  toast.textContent = message;
  toast.classList.add("is-visible");
  toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 2300);
}

function clearDialogNotice(dialog) {
  const notice = $(".dialog-notice", dialog);
  if (notice) {
    notice.textContent = "";
    notice.hidden = true;
  }
}

function imageFileLabel(file) {
  return `${file.name} · ${(file.size / (1024 * 1024)).toFixed(2)}MB`;
}

function imageValidationMessage(files, retainedCount = 0) {
  const errors = [];
  if (files.length + retainedCount > 8) errors.push("저장된 이미지를 포함해 최대 8장까지 등록할 수 있습니다.");
  for (const file of files) {
    if (!file.type.startsWith("image/")) errors.push(`${file.name}: 이미지 파일을 선택해주세요.`);
    else if (file.size > 10 * 1024 * 1024) errors.push(`${imageFileLabel(file)}: 장당 10MB 제한을 초과했습니다. 이미지 크기나 내보내기 품질을 조정한 파일로 교체해주세요.`);
  }
  return errors.join("\n");
}

function appendImageFileLabel(item, file) {
  const caption = document.createElement("span");
  caption.className = "image-file-label";
  caption.textContent = imageFileLabel(file);
  item.classList.toggle("is-invalid", Boolean(imageValidationMessage([file])));
  item.append(caption);
}

function getMentee(id) {
  return state.mentees.find((mentee) => mentee.id === id);
}

function getCertification(id) {
  return state.certifications.find((certification) => certification.id === id);
}

function getMyCertification(project, step) {
  return state.myCertifications.find((record) => record.project === String(project) && record.step === Number(step));
}

function getAssignedMentees(project) {
  const assignedIds = state.assignments?.[String(project)] || [];
  return assignedIds.map(getMentee).filter(Boolean);
}

function getPhase(projectNumber, step) {
  const number = Number(step);
  const checkpointStep = projectData.get(String(projectNumber))?.checkpointStep || 0;
  if (!checkpointStep) return "final";
  if (number >= 1 && number < checkpointStep) return "early";
  if (number === checkpointStep) return "mid";
  if (number > checkpointStep && number <= 14) return "late";
  return "final";
}

function activeStep(project, dateValue) {
  let step = inclusiveDayDifference(project.start, dateValue);
  breakPeriods.forEach((period) => {
    const overlapStart = period.start > project.start ? period.start : project.start;
    const overlapEnd = period.end < dateValue ? period.end : dateValue;
    if (overlapStart <= overlapEnd && overlapStart <= project.end) {
      step -= inclusiveDayDifference(overlapStart, overlapEnd);
    }
  });
  return Math.max(1, Math.min(project.number === "7" ? 10 : 15, step));
}

function projectProgressForDate(dateValue) {
  const projects = [...projectData.values()];
  if (dateValue < projects[0].start) return 0;
  if (dateValue > projects.at(-1).end) return 100;

  let completed = 0;
  for (const project of projects) {
    const length = project.number === "7" ? 10 : 15;
    if (dateValue > project.end) {
      completed += length;
      continue;
    }
    if (dateValue >= project.start) completed += activeStep(project, dateValue);
    break;
  }
  return Math.max(0, Math.min(100, completed));
}

function operationalProjectNumber(dateValue = localISO()) {
  const projects = [...projectData.values()];
  return projects.find((project) => isBetween(dateValue, project.start, project.end))?.number
    || projects.find((project) => project.start > dateValue)?.number
    || projects.at(-1)?.number
    || "1";
}

function setOperationalProjectDefaults(dateValue = localISO()) {
  const projectNumber = operationalProjectNumber(dateValue);
  ["pace-project-filter", "step-status-project"].forEach((id) => {
    const select = $(`#${id}`);
    if (select && [...select.options].some((option) => option.value === projectNumber)) {
      select.value = projectNumber;
    }
  });
}

function getTimelineStatus(dateValue) {
  const programStart = appShell.dataset.programStart;
  const challengeStart = appShell.dataset.challengeStart;
  const programEnd = appShell.dataset.programEnd;
  const breakPeriod = breakPeriods.find((period) => isBetween(dateValue, period.start, period.end));
  const currentProject = [...projectData.values()].find((project) => isBetween(dateValue, project.start, project.end));
  const upcomingProject = [...projectData.values()].find((project) => project.start > dateValue);

  if (dateValue < programStart) {
    const days = Math.ceil((parseDate(programStart) - parseDate(dateValue)) / 86400000);
    return { marker: `D-${days}`, phase: "멘티 OT 준비", next: "8월 10일 OT 시작", subtitle: "챌린지 시작 전 운영 자료를 준비해요." };
  }
  if (dateValue < challengeStart) {
    return { marker: "OT", phase: "멘티 오리엔테이션", next: "8월 13일 프로젝트 1", subtitle: "멘티 자기소개와 참여 목표를 확인할 기간이에요." };
  }
  if (dateValue > programEnd) {
    return { marker: "100", phase: "DAC100 3기 완주", next: "기록 정리 및 회고", subtitle: "100일의 멘토링 기록이 완성되었습니다." };
  }
  if (breakPeriod) {
    return {
      marker: "休",
      phase: breakPeriod.title,
      next: upcomingProject ? `${formatDate(upcomingProject.start)} 프로젝트 ${upcomingProject.number}` : "다음 작업일 준비",
      subtitle: "휴식 후 이어질 작업과 피드백 현황을 점검해요.",
    };
  }
  if (currentProject) {
    const step = activeStep(currentProject, dateValue);
    const checkpointText = step < currentProject.checkpointStep
      ? `STEP ${String(currentProject.checkpointStep).padStart(2, "0")} 필수 중간점검 · ${formatDate(currentProject.checkpoint)}`
      : step === currentProject.checkpointStep
        ? `오늘 STEP ${String(currentProject.checkpointStep).padStart(2, "0")} 필수 중간점검`
        : `후반부 페이스체크 · ${formatDate(currentProject.end)} 전`;
    return {
      marker: `P${currentProject.number}`,
      phase: `${currentProject.title} · ${step}일차`,
      next: currentProject.number === "7" ? `포트폴리오 종료 · ${formatDate(currentProject.end)}` : checkpointText,
      subtitle: `${currentProject.client} 프로젝트 인증글을 확인할 시점이에요.`,
    };
  }
  return {
    marker: upcomingProject ? `P${upcomingProject.number}` : "—",
    phase: "프로젝트 전환 준비",
    next: upcomingProject ? `${formatDate(upcomingProject.start)} 시작` : "일정 확인",
    subtitle: "이전 프로젝트 현황을 정리하고 다음 배정을 준비해요.",
  };
}

function updateTodayStatus() {
  const now = new Date();
  const today = localISO(now);
  const fullDate = new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long", day: "numeric", weekday: "long" }).format(now);
  const timeline = getTimelineStatus(today);
  const progress = projectProgressForDate(today);

  $("#today-label").textContent = fullDate;
  $("#today-subtitle").textContent = timeline.subtitle;
  $("#hero-day-count").textContent = progress > 0 && progress <= 100 ? `DAY ${progress}` : timeline.marker;
  $("#hero-project-number").textContent = timeline.marker;
  $("#hero-phase-title").textContent = timeline.phase;
  $("#hero-next-milestone").textContent = timeline.next;
  $("#program-progress-text").textContent = `${progress}%`;
  $("#program-progress-bar").style.width = `${progress}%`;
  $("#cert-date").value ||= today;
  $("#my-cert-date").value ||= today;
}

function navigate(viewName, updateHash = true) {
  const target = $(`[data-view="${viewName}"]`);
  if (!target) return;
  currentView = viewName;
  $$("[data-view]").forEach((view) => {
    const active = view === target;
    view.hidden = !active;
    view.classList.toggle("is-active", active);
  });
  $$(".nav-item").forEach((item) => item.classList.toggle("is-active", item.dataset.viewLink === viewName));
  if (updateHash) history.replaceState(null, "", `#${viewName}`);
  closeSidebar();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function openSidebar() {
  sidebar.classList.add("is-open");
  sidebarScrim.hidden = false;
}

function closeSidebar() {
  sidebar.classList.remove("is-open");
  sidebarScrim.hidden = true;
}

function openDialog(id, options = {}) {
  const dialog = $(`#${id}`);
  if (!dialog) return;

  if (id === "certification-dialog" && state.mentees.length === 0) {
    showToast("인증글보다 먼저 멘티를 등록해주세요.");
    openDialog("mentee-dialog");
    return;
  }

  if (!options.preserveForm) {
    const form = $("form", dialog);
    form?.reset();
    $("input[type='hidden']", dialog)?.setAttribute("value", "");
    if (id === "certification-dialog") {
      $("#certification-id").value = "";
      $("#cert-date").value = localISO();
      $("#cert-project").value = operationalProjectNumber($("#cert-date").value);
      $("#cert-step").value = "1";
      $("#cert-step").max = $("#cert-project").value === "7" ? "10" : "15";
      selectedCertificationFiles = [];
      removedCertificationImageIds = [];
      renderCertificationImagePreviews();
      renderExistingCertificationImages([]);
      populateCertificationMenteeSelect();
    }
    if (id === "mentee-dialog") $("#mentee-id").value = "";
  }

  clearDialogNotice(dialog);
  dialog.showModal();
  setTimeout(() => $("input:not([type='hidden']), select, textarea", dialog)?.focus(), 30);
}

function closeDialog(dialog) {
  if (dialog?.contains(toast)) document.body.append(toast);
  dialog?.close();
}

function renderAll() {
  renderMentees();
  renderAssignments();
  populateCertificationMenteeSelect();
  renderCertifications();
  renderStepStatus();
  renderMyCertifications();
  renderFeedbackOptions();
  renderDashboard();
  renderPaceBoard();
}

function renderMentees() {
  const grid = $("#mentee-grid");
  const template = $("#mentee-card-template");
  const query = $("#mentee-search").value.trim().toLowerCase();
  const filtered = [...state.mentees]
    .filter((mentee) => [mentee.nickname, mentee.role, mentee.goal, mentee.concern].join(" ").toLowerCase().includes(query))
    .sort((a, b) => a.nickname.localeCompare(b.nickname, "ko"));

  grid.replaceChildren();
  if (filtered.length === 0) {
    const empty = document.createElement("button");
    empty.type = "button";
    empty.className = "empty-card";
    empty.dataset.openDialog = "mentee-dialog";
    const plus = document.createElement("span");
    plus.textContent = "+";
    const title = document.createElement("strong");
    title.textContent = query ? "검색 결과가 없습니다." : "첫 멘티를 등록해주세요.";
    const description = document.createElement("p");
    description.textContent = query ? "다른 검색어로 확인해보세요." : "자기소개를 기반으로 맞춤 피드백을 준비할 수 있어요.";
    empty.append(plus, title, description);
    empty.addEventListener("click", () => openDialog("mentee-dialog"));
    grid.append(empty);
  }

  filtered.forEach((mentee) => {
    const card = template.content.firstElementChild.cloneNode(true);
    card.dataset.id = mentee.id;
    $(".mentee-avatar", card).textContent = initials(mentee.nickname);
    $(".mentee-identity h2", card).textContent = mentee.nickname;
    $(".mentee-role", card).textContent = mentee.role || "—";
    $(".mentee-goal", card).textContent = mentee.goal || "—";
    $(".mentee-concern", card).textContent = mentee.concern || "—";
    $(".mentee-intro-detail p", card).textContent = mentee.intro || "등록된 자기소개 원문이 없습니다.";
    grid.append(card);
  });

  const introCount = state.mentees.filter((mentee) => mentee.intro?.trim()).length;
  $("#mentee-total-count").textContent = `${introCount}명`;
}

function renderAssignments() {
  const project = $("#assignment-project-select").value;
  const assignedIds = new Set(state.assignments[project] || []);
  const list = $("#assignment-mentee-list");
  const template = $("#assignment-item-template");
  list.replaceChildren();

  if (state.mentees.length === 0) {
    const empty = document.createElement("div");
    empty.className = "assignment-empty";
    empty.textContent = "먼저 아래에서 멘티 프로필을 등록해주세요.";
    list.append(empty);
    $("#assignment-count").textContent = "0";
    return;
  }

  [...state.mentees].sort((a, b) => a.nickname.localeCompare(b.nickname, "ko")).forEach((mentee) => {
    const item = template.content.firstElementChild.cloneNode(true);
    const checkbox = $("input", item);
    checkbox.dataset.menteeId = mentee.id;
    checkbox.checked = assignedIds.has(mentee.id);
    $(".assignment-avatar", item).textContent = initials(mentee.nickname);
    $(".assignment-person strong", item).textContent = mentee.nickname;
    $(".assignment-person small", item).textContent = mentee.role || "현재 상태 미확인";
    list.append(item);
  });
  updateAssignmentSelectionCount();
}

function updateAssignmentSelectionCount() {
  $("#assignment-count").textContent = String($$("#assignment-mentee-list input:checked").length);
}

function saveAssignment() {
  const project = $("#assignment-project-select").value;
  state.assignments[project] = $$("#assignment-mentee-list input:checked").map((input) => input.dataset.menteeId);
  saveState(`프로젝트 ${project} 담당 멘티를 저장했습니다.`);
  renderAll();
}

function populateCertificationMenteeSelect(preferredValue) {
  const select = $("#cert-mentee");
  const project = $("#cert-project").value;
  const currentValue = preferredValue || select.value;
  const assignedMentees = getAssignedMentees(project);
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = assignedMentees.length ? "프로젝트 담당 멘티를 선택하세요" : "먼저 프로젝트 담당 멘티를 배정하세요";
  select.replaceChildren(placeholder);
  assignedMentees
    .sort((a, b) => a.nickname.localeCompare(b.nickname, "ko"))
    .forEach((mentee) => {
      const option = document.createElement("option");
      option.value = mentee.id;
      option.textContent = mentee.nickname;
      select.append(option);
    });
  if (currentValue && !assignedMentees.some((mentee) => mentee.id === currentValue)) {
    const existingMentee = getMentee(currentValue);
    if (existingMentee) {
      const option = document.createElement("option");
      option.value = existingMentee.id;
      option.textContent = `${existingMentee.nickname} · 기존 인증글`;
      select.append(option);
    }
  }
  if ($(`option[value="${currentValue}"]`, select)) select.value = currentValue;
  $("#cert-assignment-hint").textContent = assignedMentees.length
    ? `프로젝트 ${project}에 배정된 ${assignedMentees.length}명만 표시됩니다.`
    : `멘티 프로필 화면에서 프로젝트 ${project} 담당 멘티를 먼저 저장해주세요.`;
}

function renderCertifications() {
  const tbody = $("#certification-table-body");
  const template = $("#certification-row-template");
  const query = $("#cert-search").value.trim().toLowerCase();
  const projectFilter = $("#cert-project-filter").value;
  const statusFilter = $("#cert-status-filter").value;
  const filtered = [...state.certifications]
    .filter((certification) => {
      const mentee = getMentee(certification.menteeId);
      const matchesQuery = [mentee?.nickname, certification.title, certification.content, certification.question, certification.note].join(" ").toLowerCase().includes(query);
      const matchesProject = projectFilter === "all" || certification.project === projectFilter;
      const matchesStatus = statusFilter === "all" || certification.status === statusFilter;
      return matchesQuery && matchesProject && matchesStatus;
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  tbody.replaceChildren();
  $("#cert-filter-count").textContent = filtered.length;

  if (filtered.length === 0) {
    const row = document.createElement("tr");
    row.className = "empty-table-row";
    const cell = document.createElement("td");
    cell.colSpan = 6;
    cell.textContent = state.certifications.length ? "조건에 맞는 인증글이 없습니다." : "아직 등록된 인증글이 없습니다. 첫 인증글을 추가해보세요.";
    row.append(cell);
    tbody.append(row);
    return;
  }

  filtered.forEach((certification) => {
    const mentee = getMentee(certification.menteeId);
    const project = projectData.get(certification.project);
    const row = template.content.firstElementChild.cloneNode(true);
    row.dataset.id = certification.id;
    $(".cert-date-cell", row).textContent = formatDate(certification.date, { month: "2-digit", day: "2-digit" });
    $(".table-avatar", row).textContent = initials(mentee?.nickname);
    $(".cert-mentee-name", row).textContent = mentee?.nickname || "삭제된 멘티";
    $(".project-step-badge", row).textContent = `P${certification.project} · ${certification.step}일차`;
    $(".cert-title-cell", row).textContent = certification.title;
    const imageCount = certification.images?.length || 0;
    $(".cert-note-cell", row).textContent = [certification.content || certification.note || project?.title || "인증글 본문 없음", imageCount ? `이미지 ${imageCount}장` : ""].filter(Boolean).join(" · ");
    const status = $(".status-badge", row);
    const statusMeta = certificationStatusMeta(certification.status);
    status.textContent = statusMeta.label;
    status.classList.add(statusMeta.className);
    const feedbackButton = $("[data-action='feedback']", row);
    feedbackButton.textContent = certification.status === "done" ? "피드백 보기" : "피드백";
    feedbackButton.dataset.action = certification.status === "done" ? "view-feedback" : "feedback";
    tbody.append(row);
  });
}

function shortCertificationDate(dateValue) {
  const [, month = "", day = ""] = String(dateValue || "").split("-");
  return month && day ? `${month}.${day}` : "—";
}

function renderStepStatus() {
  const projectNumber = $("#step-status-project").value;
  const project = projectData.get(projectNumber) || projectData.get("1");
  const assignedMentees = (state.assignments[projectNumber] || [])
    .map(getMentee)
    .filter(Boolean)
    .sort((a, b) => a.nickname.localeCompare(b.nickname, "ko"));
  const stepCount = project.steps.length;
  const assignedIds = new Set(assignedMentees.map((mentee) => mentee.id));
  const certificationMap = new Map();

  state.certifications
    .filter((certification) => String(certification.project) === projectNumber && assignedIds.has(certification.menteeId))
    .forEach((certification) => {
      const stepNumber = Number(certification.step);
      if (!Number.isInteger(stepNumber) || stepNumber < 1 || stepNumber > stepCount) return;
      const key = `${certification.menteeId}:${stepNumber}`;
      const previous = certificationMap.get(key);
      const isNewer = String(certification.date || "") > String(previous?.date || "")
        || (certification.date === previous?.date && String(certification.updatedAt || "") > String(previous?.updatedAt || ""));
      if (!previous || isNewer) {
        certificationMap.set(key, certification);
      }
    });

  const totalPossible = assignedMentees.length * stepCount;
  const certifiedCount = certificationMap.size;
  const rate = totalPossible ? Math.round((certifiedCount / totalPossible) * 100) : 0;
  $("#step-status-project-label").textContent = `PROJECT ${project.number.padStart(2, "0")}`;
  $("#step-status-project-name").textContent = project.title;
  $("#step-status-project-client").textContent = project.client;
  $("#step-status-mentee-count").textContent = assignedMentees.length;
  $("#step-status-certified-count").textContent = certifiedCount;
  $("#step-status-total-count").textContent = ` / ${totalPossible}`;
  $("#step-status-rate").textContent = rate;
  $("#step-status-progress-bar").style.width = `${rate}%`;

  const head = $("#step-status-table-head");
  const headerRow = document.createElement("tr");
  const menteeHeading = document.createElement("th");
  menteeHeading.className = "step-status-mentee-heading";
  menteeHeading.textContent = "멘티";
  headerRow.append(menteeHeading);
  project.steps.forEach((step) => {
    const heading = document.createElement("th");
    heading.textContent = `STEP ${String(step.number).padStart(2, "0")}`;
    heading.title = step.title;
    headerRow.append(heading);
  });
  const progressHeading = document.createElement("th");
  progressHeading.textContent = "진행";
  headerRow.append(progressHeading);
  head.replaceChildren(headerRow);

  const body = $("#step-status-table-body");
  body.replaceChildren();
  if (assignedMentees.length === 0) {
    const row = document.createElement("tr");
    row.className = "empty-table-row";
    const cell = document.createElement("td");
    cell.colSpan = stepCount + 2;
    cell.textContent = `프로젝트 ${projectNumber} 담당 멘티가 아직 배정되지 않았습니다.`;
    row.append(cell);
    body.append(row);
    return;
  }

  assignedMentees.forEach((mentee) => {
    const row = document.createElement("tr");
    const menteeCell = document.createElement("th");
    menteeCell.className = "step-status-mentee-cell";
    const avatar = document.createElement("span");
    avatar.textContent = initials(mentee.nickname);
    const nickname = document.createElement("strong");
    nickname.textContent = mentee.nickname;
    menteeCell.append(avatar, nickname);
    row.append(menteeCell);

    let menteeCertifiedCount = 0;
    project.steps.forEach((step) => {
      const certification = certificationMap.get(`${mentee.id}:${step.number}`);
      const cell = document.createElement("td");
      cell.className = "step-status-cert-cell";
      if (certification) {
        menteeCertifiedCount += 1;
        cell.classList.add("is-certified");
        const date = document.createElement("time");
        date.className = "step-status-cert-date";
        date.dateTime = certification.date || "";
        date.textContent = shortCertificationDate(certification.date);
        cell.title = `${certification.date} · ${certification.title}`;
        cell.append(date);
      } else {
        const missing = document.createElement("span");
        missing.className = "step-status-missing";
        missing.textContent = "미인증";
        cell.append(missing);
      }
      row.append(cell);
    });

    const progressCell = document.createElement("td");
    progressCell.className = "step-status-row-progress";
    const progressText = document.createElement("strong");
    progressText.textContent = `${menteeCertifiedCount}/${stepCount}`;
    const progressTrack = document.createElement("span");
    const progressBar = document.createElement("i");
    progressBar.style.width = `${Math.round((menteeCertifiedCount / stepCount) * 100)}%`;
    progressTrack.append(progressBar);
    progressCell.append(progressText, progressTrack);
    row.append(progressCell);
    body.append(row);
  });
}

function renderMyCertifications() {
  const project = projectData.get(selectedMyProject) || projectData.get("1");
  const records = state.myCertifications.filter((record) => record.project === project.number);
  const totalSteps = [...projectData.values()].reduce((sum, item) => sum + item.steps.length, 0);
  const completed = state.myCertifications.length;
  $("#my-post-completed-count").textContent = String(completed);
  $("#my-post-progress-bar").style.width = `${Math.min(100, Math.round((completed / totalSteps) * 100))}%`;
  $$("[data-my-project]").forEach((button) => {
    const active = button.dataset.myProject === project.number;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", String(active));
    const count = state.myCertifications.filter((record) => record.project === button.dataset.myProject).length;
    button.title = `${count}개 스텝 기록 완료`;
  });
  $("#my-step-project-label").textContent = `PROJECT ${project.number.padStart(2, "0")}`;
  $("#my-step-project-title").textContent = project.title;
  $("#my-step-project-client").textContent = project.client;
  $("#my-step-project-progress").textContent = `${records.length} / ${project.steps.length} 완료`;

  const list = $("#my-step-list");
  const template = $("#my-step-template");
  list.replaceChildren();
  project.steps.forEach((step) => {
    const record = getMyCertification(project.number, step.number);
    const block = template.content.firstElementChild.cloneNode(true);
    block.dataset.project = project.number;
    block.dataset.step = String(step.number);
    if (record) block.dataset.id = record.id;
    if (step.number === project.checkpointStep) block.classList.add("is-checkpoint");
    if (record) block.classList.add("is-complete");
    $(".my-step-number", block).textContent = `STEP ${String(step.number).padStart(2, "0")}`;
    $(".my-step-summary strong", block).textContent = step.title;
    $(".my-step-summary small", block).textContent = step.number === project.checkpointStep
      ? "필수 중간점검 · 직접 작업하며 피드백 기준 정리"
      : "작업 과정과 판단 기준 기록";
    $(".my-step-status", block).textContent = record ? "기록 완료" : "미등록";
    const empty = $(".my-step-empty", block);
    const detail = $(".my-step-record", block);
    if (record) {
      empty.hidden = true;
      detail.hidden = false;
      $(".my-step-date", block).textContent = formatDate(record.date, { year: "numeric", month: "long", day: "numeric" });
      const imageCount = record.images?.length || 0;
      $(".my-step-image-count", block).textContent = imageCount ? `작업 이미지 ${imageCount}장` : "이미지 없음";
      $(".my-step-record-title", block).textContent = record.title;
      $(".my-step-record-content", block).textContent = record.content || "기록 없음";
      $(".my-step-record-learning", block).textContent = record.learning || "기록 없음";
      $(".my-step-record-difficulty", block).textContent = record.difficulty || "기록 없음";
      const images = $(".my-step-images", block);
      (record.images || []).forEach((imageRecord, index) => {
        const link = document.createElement("a");
        link.href = imageRecord.url;
        link.target = "_blank";
        link.rel = "noreferrer";
        const image = document.createElement("img");
        image.src = imageRecord.url;
        image.alt = `${record.title} 작업 이미지 ${index + 1}`;
        link.append(image);
        images.append(link);
      });
    }
    list.append(block);
  });
}

function populateMyStepSelect(projectNumber, preferredStep) {
  const project = projectData.get(String(projectNumber)) || projectData.get("1");
  const select = $("#my-cert-step");
  select.replaceChildren();
  project.steps.forEach((step) => {
    const option = document.createElement("option");
    option.value = String(step.number);
    option.textContent = `STEP ${String(step.number).padStart(2, "0")} · ${step.title}`;
    select.append(option);
  });
  select.value = String(preferredStep && preferredStep <= project.steps.length ? preferredStep : 1);
}

function renderMyCertificationImagePreviews() {
  const container = $("#my-cert-image-previews");
  container.replaceChildren();
  selectedMyCertificationFiles.forEach((file, index) => {
    const item = document.createElement("div");
    item.className = "cert-image-preview";
    const image = document.createElement("img");
    image.src = URL.createObjectURL(file);
    image.alt = `${file.name} 미리보기`;
    image.addEventListener("load", () => URL.revokeObjectURL(image.src), { once: true });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.setAttribute("aria-label", `${file.name} 제거`);
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      selectedMyCertificationFiles.splice(index, 1);
      renderMyCertificationImagePreviews();
    });
    item.append(image, remove);
    appendImageFileLabel(item, file);
    container.append(item);
  });
}

function renderExistingMyCertificationImages(images = []) {
  const container = $("#my-cert-existing-images");
  container.replaceChildren();
  images.filter((image) => !removedMyCertificationImageIds.includes(image.id)).forEach((record) => {
    const item = document.createElement("div");
    item.className = "cert-image-preview";
    const image = document.createElement("img");
    image.src = record.url;
    image.alt = record.fileName || "저장된 내 작업 이미지";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.setAttribute("aria-label", `${record.fileName || "이미지"} 제거`);
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      removedMyCertificationImageIds.push(record.id);
      renderExistingMyCertificationImages(images);
    });
    item.append(image, remove);
    container.append(item);
  });
}

function addMyCertificationFiles(files) {
  const incoming = [...files].filter((file) => file.type.startsWith("image/"));
  const existing = state.myCertifications.find((record) => record.id === $("#my-certification-id").value);
  const retainedCount = (existing?.images || []).filter((image) => !removedMyCertificationImageIds.includes(image.id)).length;
  const available = Math.max(0, 8 - retainedCount - selectedMyCertificationFiles.length);
  selectedMyCertificationFiles.push(...incoming.slice(0, available));
  renderMyCertificationImagePreviews();
  clearDialogNotice($("#my-certification-dialog"));
  const message = imageValidationMessage([...files], retainedCount + selectedMyCertificationFiles.length - Math.min(incoming.length, available));
  if (message) showToast(message);
}

function openMyCertificationDialog(projectNumber, stepNumber) {
  const project = projectData.get(String(projectNumber)) || projectData.get(selectedMyProject);
  const record = getMyCertification(project.number, stepNumber);
  $("#my-certification-form").reset();
  $("#my-certification-id").value = record?.id || "";
  $("#my-cert-project").value = project.number;
  populateMyStepSelect(project.number, stepNumber);
  $("#my-cert-date").value = record?.date || localISO();
  $("#my-cert-title").value = record?.title || `STEP ${String(stepNumber).padStart(2, "0")} · ${project.steps[stepNumber - 1]?.title || "작업 기록"}`;
  $("#my-cert-content").value = record?.content || "";
  $("#my-cert-learning").value = record?.learning || "";
  $("#my-cert-difficulty").value = record?.difficulty || "";
  $("#my-cert-note").value = record?.note || "";
  $("#my-certification-dialog-title").textContent = record ? "내 인증글 수정" : "내 인증글 등록";
  selectedMyCertificationFiles = [];
  removedMyCertificationImageIds = [];
  renderMyCertificationImagePreviews();
  renderExistingMyCertificationImages(record?.images || []);
  openDialog("my-certification-dialog", { preserveForm: true });
}

function renderFeedbackOptions(preferredId) {
  const select = $("#feedback-cert-select");
  const selected = preferredId || select.value;
  const placeholder = select.firstElementChild.cloneNode(true);
  select.replaceChildren(placeholder);

  [...state.certifications]
    .sort((a, b) => {
      const statusDifference = certificationStatusMeta(a.status).order - certificationStatusMeta(b.status).order;
      return statusDifference || b.date.localeCompare(a.date);
    })
    .forEach((certification) => {
      const mentee = getMentee(certification.menteeId);
      const option = document.createElement("option");
      option.value = certification.id;
      option.textContent = `${certificationStatusMeta(certification.status).prefix}${mentee?.nickname || "삭제된 멘티"} · P${certification.project} ${certification.step}일차 · ${certification.title}`;
      select.append(option);
    });

  if (state.certifications.some((certification) => certification.id === selected)) select.value = selected;
  updateFeedbackContext(false);
}

function renderDashboard() {
  const pending = state.certifications
    .filter((certification) => certification.status === "pending")
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  const today = localISO();
  const todayFeedbacks = state.feedbacks.filter((feedback) => (feedback.updatedAt || feedback.createdAt).slice(0, 10) === today).length;
  const queue = $("#dashboard-queue");
  const template = $("#queue-item-template");

  $("#metric-pending-count").textContent = pending.length;
  $("#metric-today-count").textContent = todayFeedbacks;
  $("#nav-pending-count").textContent = pending.length;
  $("#pending-metric-note").textContent = pending.length ? "오래된 인증글부터 확인해보세요" : "새 인증글을 기다리고 있어요";

  const activeProject = operationalProjectNumber(today);
  const assignedMentees = getAssignedMentees(activeProject);
  const activeProjectData = projectData.get(activeProject);
  $("#metric-mentee-count").textContent = assignedMentees.length;
  $("#metric-assignment-note").textContent = assignedMentees.length
    ? `P${activeProject} · ${activeProjectData.title} 담당 명단`
    : `P${activeProject} 시작 시 공개된 담당 멘티를 등록하세요`;
  const totalChecks = assignedMentees.length * 3;
  const completedChecks = assignedMentees.reduce((sum, mentee) => {
    const phases = new Set(
      state.feedbacks
        .filter((feedback) => feedback.menteeId === mentee.id && feedback.project === activeProject)
        .map((feedback) => getPhase(activeProject, feedback.step))
        .filter((phase) => phase !== "final"),
    );
    return sum + phases.size;
  }, 0);
  const paceRate = totalChecks ? Math.round((completedChecks / totalChecks) * 100) : 0;
  $("#metric-pace-rate").textContent = paceRate;

  queue.replaceChildren();
  if (pending.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state compact-empty";
    const number = document.createElement("span");
    number.className = "empty-number";
    number.textContent = "00";
    const copy = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = "대기 중인 인증글이 없습니다.";
    const text = document.createElement("p");
    text.textContent = "새 인증글을 등록하면 우선순위대로 표시됩니다.";
    copy.append(title, text);
    empty.append(number, copy);
    queue.append(empty);
  }

  pending.slice(0, 4).forEach((certification) => {
    const mentee = getMentee(certification.menteeId);
    const item = template.content.firstElementChild.cloneNode(true);
    item.dataset.id = certification.id;
    const date = parseDate(certification.date);
    $(".queue-date strong", item).textContent = String(date.getDate()).padStart(2, "0");
    $(".queue-date span", item).textContent = `${date.getMonth() + 1}월`;
    $(".queue-project", item).textContent = `P${certification.project} · ${certification.step}일차`;
    const waited = Math.max(0, Math.floor((parseDate(today) - parseDate(certification.date)) / 86400000));
    $(".queue-wait", item).textContent = waited ? `${waited}일 대기` : "오늘 등록";
    $(".queue-info h3", item).textContent = certification.title;
    $(".queue-info p", item).textContent = mentee?.nickname || "삭제된 멘티";
    $("button", item).addEventListener("click", () => startFeedback(certification.id));
    queue.append(item);
  });
}

function renderPaceBoard() {
  const project = $("#pace-project-filter").value;
  const selectedProject = projectData.get(project);
  const checkpointStep = selectedProject?.checkpointStep || 0;
  const tbody = $("#pace-table-body");
  const template = $("#pace-row-template");
  const assignedMentees = getAssignedMentees(project);
  tbody.replaceChildren();
  $("#pace-early-heading").textContent = checkpointStep ? `STEP 01~${String(checkpointStep - 1).padStart(2, "0")}` : "전반부";
  $("#pace-mid-heading").textContent = checkpointStep ? `STEP ${String(checkpointStep).padStart(2, "0")} 필수` : "중간점검 없음";
  $("#pace-late-heading").textContent = checkpointStep ? `STEP ${String(checkpointStep + 1).padStart(2, "0")}~14` : "후반부";

  if (assignedMentees.length === 0) {
    const row = document.createElement("tr");
    row.className = "empty-table-row";
    const cell = document.createElement("td");
    cell.colSpan = 6;
    cell.textContent = `프로젝트 ${project} 담당 멘티를 배정하면 페이스체크 현황이 표시됩니다.`;
    row.append(cell);
    tbody.append(row);
    return;
  }

  [...assignedMentees].sort((a, b) => a.nickname.localeCompare(b.nickname, "ko")).forEach((mentee) => {
    const row = template.content.firstElementChild.cloneNode(true);
    const phases = new Set(
      state.feedbacks
        .filter((feedback) => feedback.menteeId === mentee.id && feedback.project === project)
        .map((feedback) => getPhase(project, feedback.step)),
    );
    const count = ["early", "mid", "late"].filter((phase) => phases.has(phase)).length;
    $(".table-avatar", row).textContent = initials(mentee.nickname);
    $(".table-person strong", row).textContent = mentee.nickname;
    $$(".checkpoint-status", row).forEach((status) => {
      const complete = phases.has(status.dataset.phase);
      status.textContent = complete ? "1회 완료" : "미완료";
      status.classList.toggle("is-complete", complete);
    });
    $(".mini-progress span", row).style.width = `${Math.round((count / 3) * 100)}%`;
    $(".pace-count", row).textContent = `${count} / 3회`;
    $(".table-action", row).addEventListener("click", () => {
      navigate("certifications");
      $("#cert-search").value = mentee.nickname;
      $("#cert-project-filter").value = project;
      renderCertifications();
    });
    tbody.append(row);
  });
}

function startFeedback(certificationId) {
  navigate("feedback");
  renderFeedbackOptions(certificationId);
  $("#feedback-cert-select").value = certificationId;
  updateFeedbackContext(true);
}

let viewingFeedbackCertificationId = "";

function getFinalFeedbackText(feedback) {
  if (!feedback) return "";
  return feedback.finalText || feedback.content || combineLegacyFeedback(feedback);
}

function openFeedbackView(certificationId) {
  const certification = getCertification(certificationId);
  const feedback = state.feedbacks.find((item) => item.certificationId === certificationId);
  if (!certification || !feedback) {
    showToast("저장된 피드백을 찾을 수 없습니다.");
    return;
  }
  const mentee = getMentee(certification.menteeId);
  viewingFeedbackCertificationId = certificationId;
  $("#feedback-view-mentee").textContent = `${mentee?.nickname || "삭제된 멘티"}님`;
  $("#feedback-view-project").textContent = `P${certification.project} · STEP ${String(certification.step).padStart(2, "0")} · ${certification.title}`;
  $("#feedback-view-content").textContent = getFinalFeedbackText(feedback);
  openDialog("feedback-view-dialog", { preserveForm: true });
}

async function copyViewedFeedback() {
  const text = $("#feedback-view-content").innerText.trim();
  if (!text) {
    showToast("복사할 피드백이 없습니다.");
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.append(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
  }
  showToast("완성된 피드백을 복사했습니다.");
}

const feedbackFieldIds = [
  "feedback-content",
];

function combineLegacyFeedback(data = {}) {
  if (data.content) return data.content;
  return [data.praise, data.priority, data.reason, data.action, data.encouragement]
    .map((value) => (value || "").trim())
    .filter(Boolean)
    .join("\n\n");
}

function collectFeedbackFields() {
  return {
    content: $("#feedback-content").value,
  };
}

function fillFeedbackFields(data = {}) {
  $("#feedback-content").value = combineLegacyFeedback(data);
  updateFeedbackPreview();
}

function updateFeedbackContext(loadContent = true) {
  const certificationId = $("#feedback-cert-select").value;
  const certification = getCertification(certificationId);
  const card = $("#feedback-context-card");
  const avatar = $(".context-avatar", card);
  const name = $("strong", card);
  const context = $("p", card);
  const sourceDetail = $("#feedback-source-detail");
  const myExperience = $("#feedback-my-experience");

  if (!certification) {
    avatar.textContent = "?";
    name.textContent = "인증글을 선택해주세요.";
    context.textContent = "멘티의 자기소개와 프로젝트 단계가 여기에 표시됩니다.";
    sourceDetail.hidden = true;
    myExperience.hidden = true;
    if (loadContent) fillFeedbackFields(loadDrafts().unselected || {});
    return;
  }

  const mentee = getMentee(certification.menteeId);
  avatar.textContent = initials(mentee?.nickname);
  name.textContent = `${mentee?.nickname || "삭제된 멘티"} · P${certification.project} ${certification.step}일차`;
  context.textContent = `${mentee?.role || "현재 상태 미확인"} · 목표: ${mentee?.goal || "미확인"}`;
  $("#feedback-source-content").textContent = certification.content || "등록된 인증글 원문이 없습니다.";
  $("#feedback-source-question").textContent = certification.question || "별도로 기록된 질문이 없습니다.";
  $("#feedback-source-direction").textContent = certification.mentorDirection || "별도로 지정한 피드백 방향이 없습니다.";
  const imageContainer = $("#feedback-source-images");
  imageContainer.replaceChildren();
  (certification.images || []).forEach((record, index) => {
    const link = document.createElement("a");
    link.href = record.url;
    link.target = "_blank";
    link.rel = "noreferrer";
    const image = document.createElement("img");
    image.src = record.url;
    image.alt = `${mentee?.nickname || "멘티"} 작업 이미지 ${index + 1}`;
    link.append(image);
    imageContainer.append(link);
  });
  sourceDetail.hidden = false;
  const myRecord = getMyCertification(certification.project, certification.step);
  if (myRecord) {
    $("#feedback-my-experience-title").textContent = myRecord.title;
    $("#feedback-my-experience-learning").textContent = myRecord.learning
      ? `직접 해보며 알게 된 점: ${myRecord.learning}`
      : "직접 해보며 알게 된 점은 아직 기록하지 않았습니다.";
    $("#feedback-my-experience-difficulty").textContent = myRecord.difficulty
      ? `막힌 부분과 참고사항: ${myRecord.difficulty}`
      : "막힌 부분과 참고사항은 아직 기록하지 않았습니다.";
    myExperience.hidden = false;
  } else {
    myExperience.hidden = true;
  }

  if (loadContent) {
    const savedFeedback = state.feedbacks.find((feedback) => feedback.certificationId === certificationId);
    const draft = loadDrafts()[certificationId];
    fillFeedbackFields(savedFeedback || draft || {});
  } else {
    updateFeedbackPreview();
  }
}

function updateFeedbackPreview() {
  const values = collectFeedbackFields();
  $("#preview-feedback-content").textContent = values.content || "작성한 전체 피드백이 이곳에 그대로 표시됩니다.";
}

function buildFeedbackText() {
  return $("#comment-preview").innerText.trim();
}

function resetFeedbackForm() {
  fillFeedbackFields({});
  $$(".quality-check").forEach((check) => { check.checked = false; });
  updateQualityProgress();
  const certificationId = $("#feedback-cert-select").value;
  removeDraft(certificationId);
}

function updateQualityProgress() {
  const checked = $$(".quality-check:checked").length;
  $("#quality-progress-bar").style.width = `${checked * 20}%`;
  $("#quality-progress-text").textContent = `${checked} / 5 확인`;
}

async function copyFeedback() {
  const text = buildFeedbackText();
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.append(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
  }
  showToast("피드백 댓글을 복사했습니다.");
}

function editMentee(id) {
  const mentee = getMentee(id);
  if (!mentee) return;
  $("#mentee-id").value = mentee.id;
  $("#mentee-nickname").value = mentee.nickname;
  $("#mentee-role").value = mentee.role;
  $("#mentee-goal").value = mentee.goal;
  $("#mentee-concern").value = mentee.concern;
  $("#mentee-intro").value = mentee.intro;
  openDialog("mentee-dialog", { preserveForm: true });
}

function renderCertificationImagePreviews() {
  const container = $("#cert-image-previews");
  container.replaceChildren();
  selectedCertificationFiles.forEach((file, index) => {
    const item = document.createElement("div");
    item.className = "cert-image-preview";
    const image = document.createElement("img");
    image.src = URL.createObjectURL(file);
    image.alt = `${file.name} 미리보기`;
    image.addEventListener("load", () => URL.revokeObjectURL(image.src), { once: true });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.setAttribute("aria-label", `${file.name} 제거`);
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      selectedCertificationFiles.splice(index, 1);
      renderCertificationImagePreviews();
    });
    item.append(image, remove);
    appendImageFileLabel(item, file);
    container.append(item);
  });
}

function renderExistingCertificationImages(images = []) {
  const container = $("#cert-existing-images");
  container.replaceChildren();
  images.filter((image) => !removedCertificationImageIds.includes(image.id)).forEach((record) => {
    const item = document.createElement("div");
    item.className = "cert-image-preview";
    const image = document.createElement("img");
    image.src = record.url;
    image.alt = record.fileName || "저장된 작업 이미지";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.setAttribute("aria-label", `${record.fileName || "이미지"} 제거`);
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      removedCertificationImageIds.push(record.id);
      renderExistingCertificationImages(images);
    });
    item.append(image, remove);
    container.append(item);
  });
}

function addCertificationFiles(files) {
  const incoming = [...files].filter((file) => file.type.startsWith("image/"));
  const existing = getCertification($("#certification-id").value);
  const retainedCount = (existing?.images || []).filter((image) => !removedCertificationImageIds.includes(image.id)).length;
  const available = Math.max(0, 8 - retainedCount - selectedCertificationFiles.length);
  selectedCertificationFiles.push(...incoming.slice(0, available));
  renderCertificationImagePreviews();
  clearDialogNotice($("#certification-dialog"));
  const message = imageValidationMessage([...files], retainedCount + selectedCertificationFiles.length - Math.min(incoming.length, available));
  if (message) showToast(message);
}

function editCertification(id) {
  const certification = getCertification(id);
  if (!certification) return;
  $("#certification-id").value = certification.id;
  $("#cert-date").value = certification.date;
  $("#cert-project").value = certification.project;
  populateCertificationMenteeSelect(certification.menteeId);
  $("#cert-step").max = certification.project === "7" ? "10" : "15";
  $("#cert-step").value = certification.step;
  $("#cert-status").value = certification.status || "pending";
  $("#cert-title").value = certification.title;
  $("#cert-link").value = certification.link;
  $("#cert-content").value = certification.content || "";
  $("#cert-question").value = certification.question || "";
  $("#cert-mentor-direction").value = certification.mentorDirection || "";
  $("#cert-note").value = certification.note;
  selectedCertificationFiles = [];
  removedCertificationImageIds = [];
  renderCertificationImagePreviews();
  renderExistingCertificationImages(certification.images || []);
  openDialog("certification-dialog", { preserveForm: true });
}

async function deleteMentee(id) {
  const mentee = getMentee(id);
  if (!mentee || !confirm(`${mentee.nickname} 멘티와 연결된 인증글·피드백 기록을 모두 삭제할까요?`)) return;
  const certificationIds = state.certifications.filter((item) => item.menteeId === id).map((item) => item.id);
  if (remoteStorageReady) {
    try {
      for (const certificationId of certificationIds) await requestJson(`/api/certifications/${encodeURIComponent(certificationId)}`, { method: "DELETE" });
    } catch (error) {
      showToast(error.message);
      return;
    }
  }
  state.mentees = state.mentees.filter((item) => item.id !== id);
  state.certifications = state.certifications.filter((item) => item.menteeId !== id);
  state.feedbacks = state.feedbacks.filter((item) => item.menteeId !== id && !certificationIds.includes(item.certificationId));
  Object.keys(state.assignments).forEach((project) => {
    state.assignments[project] = state.assignments[project].filter((menteeId) => menteeId !== id);
  });
  saveState("멘티와 연결 기록을 삭제했습니다.");
  renderAll();
}

async function deleteCertification(id) {
  const certification = getCertification(id);
  if (!certification || !confirm(`‘${certification.title}’ 인증글과 연결된 피드백을 삭제할까요?`)) return;
  try {
    if (remoteStorageReady) await requestJson(`/api/certifications/${encodeURIComponent(id)}`, { method: "DELETE" });
    state.certifications = state.certifications.filter((item) => item.id !== id);
    state.feedbacks = state.feedbacks.filter((item) => item.certificationId !== id);
    removeDraft(id);
    saveState("인증글과 연결 이미지를 삭제했습니다.");
    renderAll();
  } catch (error) {
    showToast(error.message);
  }
}

function exportData() {
  const payload = { ...state, exportedAt: new Date().toISOString() };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `dac100-oscar-backup-${localISO()}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(link.href);
  showToast("관리 데이터를 백업했습니다.");
}

function importData(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.addEventListener("load", () => {
    try {
      const incoming = JSON.parse(reader.result);
      if (!Array.isArray(incoming.mentees) || !Array.isArray(incoming.certifications) || !Array.isArray(incoming.feedbacks)) throw new Error();
      state = normalizeState(incoming);
      saveState("백업 데이터를 불러왔습니다.");
      renderAll();
    } catch {
      showToast("올바른 DAC100 백업 파일이 아닙니다.");
    }
    $("#import-data").value = "";
  });
  reader.readAsText(file);
}

function handleMenteeSubmit(event) {
  event.preventDefault();
  const id = $("#mentee-id").value;
  const existing = getMentee(id);
  const record = {
    id: id || uid("mentee"),
    nickname: $("#mentee-nickname").value.trim(),
    role: $("#mentee-role").value.trim(),
    goal: $("#mentee-goal").value.trim(),
    concern: $("#mentee-concern").value.trim(),
    intro: $("#mentee-intro").value.trim(),
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  if (!record.nickname) return;

  if (existing) state.mentees = state.mentees.map((mentee) => mentee.id === id ? record : mentee);
  else state.mentees.push(record);
  saveState(existing ? "멘티 프로필을 수정했습니다." : "새 멘티를 등록했습니다.");
  closeDialog($("#mentee-dialog"));
  renderAll();
}

async function handleCertificationSubmit(event) {
  event.preventDefault();
  const id = $("#certification-id").value;
  const existing = getCertification(id);
  const submitButton = $("#certification-form button[type='submit']");
  const record = {
    id: id || uid("post"),
    menteeId: $("#cert-mentee").value,
    date: $("#cert-date").value,
    project: $("#cert-project").value,
    step: Number($("#cert-step").value),
    title: $("#cert-title").value.trim(),
    link: $("#cert-link").value.trim(),
    content: $("#cert-content").value.trim(),
    question: $("#cert-question").value.trim(),
    mentorDirection: $("#cert-mentor-direction").value.trim(),
    note: $("#cert-note").value.trim(),
    status: $("#cert-status").value,
    images: existing?.images || [],
    removeImageIds: removedCertificationImageIds,
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  if (!record.menteeId || !record.date || !record.title) return;

  clearDialogNotice($("#certification-dialog"));
  const retainedCount = record.images.filter((image) => !removedCertificationImageIds.includes(image.id)).length;
  const imageError = imageValidationMessage(selectedCertificationFiles, retainedCount);
  if (imageError) { showToast(imageError); return; }
  if (!remoteStorageReady && selectedCertificationFiles.length) {
    showToast("이미지를 저장하려면 서버 연결이 필요합니다. 입력 내용과 첨부파일은 이 창에 유지됩니다. 창을 닫거나 새로고침하지 말고 연결 상태를 확인해주세요.");
    return;
  }

  submitButton.disabled = true;
  submitButton.textContent = "저장 중…";
  try {
    if (remoteStorageReady) {
      const saved = await uploadCertificationRecord(record, selectedCertificationFiles);
      const normalized = remoteRecordToLocal(saved);
      if (existing) state.certifications = state.certifications.map((item) => item.id === id ? normalized : item);
      else state.certifications.push(normalized);
    } else {
      const localRecord = { ...record, images: existing?.images || [] };
      if (existing) state.certifications = state.certifications.map((item) => item.id === id ? localRecord : item);
      else state.certifications.push(localRecord);
    }
    selectedCertificationFiles = [];
    removedCertificationImageIds = [];
    saveState();
    closeDialog($("#certification-dialog"));
    showToast(remoteStorageReady ? (existing ? "인증글을 서버에서 수정했습니다." : "인증글을 서버에 저장했습니다.") : "인증글을 기기에 임시 저장했습니다.");
    renderAll();
  } catch (error) {
    showToast(error.message);
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "인증글 저장";
  }
}

async function handleMyCertificationSubmit(event) {
  event.preventDefault();
  const id = $("#my-certification-id").value;
  const existing = state.myCertifications.find((item) => item.id === id);
  const submitButton = $("#my-certification-form button[type='submit']");
  const record = {
    id: id || uid("my-post"),
    date: $("#my-cert-date").value,
    project: $("#my-cert-project").value,
    step: Number($("#my-cert-step").value),
    title: $("#my-cert-title").value.trim(),
    content: $("#my-cert-content").value.trim(),
    learning: $("#my-cert-learning").value.trim(),
    difficulty: $("#my-cert-difficulty").value.trim(),
    note: $("#my-cert-note").value.trim(),
    images: existing?.images || [],
    removeImageIds: removedMyCertificationImageIds,
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  if (!record.date || !record.title) return;
  clearDialogNotice($("#my-certification-dialog"));
  const retainedCount = record.images.filter((image) => !removedMyCertificationImageIds.includes(image.id)).length;
  const imageError = imageValidationMessage(selectedMyCertificationFiles, retainedCount);
  if (imageError) { showToast(imageError); return; }
  if (!remoteStorageReady && selectedMyCertificationFiles.length) {
    showToast("이미지를 저장하려면 서버 연결이 필요합니다. 입력 내용과 첨부파일은 이 창에 유지됩니다. 창을 닫거나 새로고침하지 말고 연결 상태를 확인해주세요.");
    return;
  }
  const duplicate = state.myCertifications.find((item) => item.project === record.project && item.step === record.step && item.id !== record.id);
  if (duplicate) {
    showToast("이 프로젝트·스텝에는 이미 인증글이 있습니다. 기존 기록을 수정해주세요.");
    return;
  }

  submitButton.disabled = true;
  submitButton.textContent = "저장 중…";
  try {
    let savedRecord;
    if (remoteStorageReady) {
      savedRecord = remoteMyCertificationToLocal(await uploadMyCertificationRecord(record, selectedMyCertificationFiles));
    } else {
      savedRecord = { ...record, images: existing?.images || [] };
    }
    if (existing) state.myCertifications = state.myCertifications.map((item) => item.id === existing.id ? savedRecord : item);
    else state.myCertifications.push(savedRecord);
    selectedMyProject = record.project;
    selectedMyCertificationFiles = [];
    removedMyCertificationImageIds = [];
    saveState();
    closeDialog($("#my-certification-dialog"));
    showToast(remoteStorageReady ? "내 인증글을 서버에 저장했습니다." : "내 인증글을 기기에 임시 저장했습니다.");
    renderAll();
  } catch (error) {
    showToast(error.message);
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "내 인증글 저장";
  }
}

async function deleteMyCertification(id) {
  const record = state.myCertifications.find((item) => item.id === id);
  if (!record || !confirm(`‘${record.title}’ 내 인증글과 연결 이미지를 삭제할까요?`)) return;
  try {
    if (remoteStorageReady) await requestJson(`/api/my-certifications/${encodeURIComponent(id)}`, { method: "DELETE" });
    state.myCertifications = state.myCertifications.filter((item) => item.id !== id);
    saveState("내 인증글과 연결 이미지를 삭제했습니다.");
    renderAll();
  } catch (error) {
    showToast(error.message);
  }
}

async function handleFeedbackSubmit(event) {
  event.preventDefault();
  const certificationId = $("#feedback-cert-select").value;
  const certification = getCertification(certificationId);
  if (!certification) {
    showToast("먼저 피드백할 인증글을 선택해주세요.");
    return;
  }
  const values = collectFeedbackFields();
  const existing = state.feedbacks.find((feedback) => feedback.certificationId === certificationId);
  const record = {
    id: existing?.id || uid("feedback"),
    certificationId,
    menteeId: certification.menteeId,
    project: certification.project,
    step: certification.step,
    content: values.content,
    praise: values.content,
    priority: "",
    reason: "",
    action: "",
    encouragement: "",
    finalText: values.content,
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  try {
    if (remoteStorageReady) {
      await requestJson("/api/feedbacks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...record, finalText: buildFeedbackText() }),
      });
    }
    if (existing) state.feedbacks = state.feedbacks.map((feedback) => feedback.id === existing.id ? record : feedback);
    else state.feedbacks.push(record);
    state.certifications = state.certifications.map((item) => item.id === certificationId ? { ...item, status: "done", updatedAt: new Date().toISOString() } : item);
    removeDraft(certificationId);
    saveState(existing ? "피드백을 수정했습니다." : "피드백을 저장하고 페이스체크에 반영했습니다.");
    renderAll();
    renderFeedbackOptions(certificationId);
  } catch (error) {
    showToast(error.message);
  }
}

function bindEvents() {
  $$('[data-view-link]').forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      navigate(link.dataset.viewLink);
    });
  });

  $("#menu-button").addEventListener("click", openSidebar);
  $("#sidebar-close").addEventListener("click", closeSidebar);
  sidebarScrim.addEventListener("click", closeSidebar);

  $$('[data-open-dialog]').forEach((button) => button.addEventListener("click", () => openDialog(button.dataset.openDialog)));
  $$('[data-close-dialog]').forEach((button) => button.addEventListener("click", () => closeDialog(button.closest("dialog"))));
  $$(".app-dialog").forEach((dialog) => dialog.addEventListener("click", (event) => {
    if (event.target === dialog) closeDialog(dialog);
  }));

  $("#mentee-form").addEventListener("submit", handleMenteeSubmit);
  $("#certification-form").addEventListener("submit", handleCertificationSubmit);
  $("#my-certification-form").addEventListener("submit", handleMyCertificationSubmit);
  $("#feedback-form").addEventListener("submit", handleFeedbackSubmit);

  $("#mentee-search").addEventListener("input", renderMentees);
  $("#cert-search").addEventListener("input", renderCertifications);
  $("#cert-project-filter").addEventListener("change", renderCertifications);
  $("#cert-status-filter").addEventListener("change", renderCertifications);
  $("#step-status-project").addEventListener("change", renderStepStatus);
  $("#pace-project-filter").addEventListener("change", renderPaceBoard);
  $("#assignment-project-select").addEventListener("change", renderAssignments);
  $("#assignment-mentee-list").addEventListener("change", updateAssignmentSelectionCount);
  $("#save-assignment").addEventListener("click", saveAssignment);

  $("#mentee-grid").addEventListener("click", (event) => {
    const action = event.target.closest("[data-action]");
    if (!action) return;
    const card = action.closest(".mentee-card");
    if (action.dataset.action === "edit") editMentee(card.dataset.id);
    if (action.dataset.action === "delete") deleteMentee(card.dataset.id);
    if (action.dataset.action === "details") {
      const detail = $(".mentee-intro-detail", card);
      detail.hidden = !detail.hidden;
      action.firstChild.textContent = detail.hidden ? "자기소개 자세히 보기 " : "자기소개 접기 ";
    }
  });

  $("#certification-table-body").addEventListener("click", (event) => {
    const action = event.target.closest("[data-action]");
    if (!action) return;
    const id = action.closest("tr").dataset.id;
    if (action.dataset.action === "feedback") startFeedback(id);
    if (action.dataset.action === "view-feedback") openFeedbackView(id);
    if (action.dataset.action === "edit") editCertification(id);
    if (action.dataset.action === "delete") deleteCertification(id);
  });

  $("#feedback-view-copy").addEventListener("click", copyViewedFeedback);
  $("#feedback-view-edit").addEventListener("click", () => {
    const certificationId = viewingFeedbackCertificationId;
    closeDialog($("#feedback-view-dialog"));
    if (certificationId) startFeedback(certificationId);
  });

  $("#my-project-tabs").addEventListener("click", (event) => {
    const button = event.target.closest("[data-my-project]");
    if (!button) return;
    selectedMyProject = button.dataset.myProject;
    renderMyCertifications();
  });
  $("#my-step-list").addEventListener("click", (event) => {
    const action = event.target.closest("[data-action]");
    if (!action) return;
    const block = action.closest(".my-step-block");
    const project = block.dataset.project;
    const step = Number(block.dataset.step);
    if (action.dataset.action === "add-my-post" || action.dataset.action === "edit-my-post") openMyCertificationDialog(project, step);
    if (action.dataset.action === "delete-my-post") deleteMyCertification(block.dataset.id);
  });
  $("#add-current-my-post").addEventListener("click", () => {
    const today = localISO();
    const currentProject = [...projectData.values()].find((project) => isBetween(today, project.start, project.end));
    const project = currentProject || projectData.get(selectedMyProject);
    const firstIncomplete = project.steps.find((step) => !getMyCertification(project.number, step.number));
    const step = currentProject ? activeStep(project, today) : (firstIncomplete?.number || 1);
    selectedMyProject = project.number;
    renderMyCertifications();
    openMyCertificationDialog(project.number, step);
  });

  $("#feedback-cert-select").addEventListener("change", () => updateFeedbackContext(true));
  feedbackFieldIds.forEach((id) => {
    $(`#${id}`).addEventListener("input", () => {
      updateFeedbackPreview();
      saveDraft($("#feedback-cert-select").value);
    });
  });
  $$(".quality-check").forEach((check) => check.addEventListener("change", updateQualityProgress));
  $("#feedback-reset").addEventListener("click", resetFeedbackForm);
  $("#copy-feedback").addEventListener("click", copyFeedback);

  $("#cert-project").addEventListener("change", (event) => {
    const max = event.target.value === "7" ? 10 : 15;
    $("#cert-step").max = String(max);
    if (Number($("#cert-step").value) > max) $("#cert-step").value = String(max);
    populateCertificationMenteeSelect();
  });

  $("#my-cert-project").addEventListener("change", (event) => {
    populateMyStepSelect(event.target.value, 1);
    const project = projectData.get(event.target.value);
    $("#my-cert-title").value = `STEP 01 · ${project.steps[0]?.title || "작업 기록"}`;
  });
  $("#my-cert-step").addEventListener("change", (event) => {
    const project = projectData.get($("#my-cert-project").value);
    const step = Number(event.target.value);
    $("#my-cert-title").value = `STEP ${String(step).padStart(2, "0")} · ${project.steps[step - 1]?.title || "작업 기록"}`;
  });

  $("#cert-images").addEventListener("change", (event) => {
    addCertificationFiles(event.target.files || []);
    event.target.value = "";
  });
  const dropzone = $("#cert-image-dropzone");
  ["dragenter", "dragover"].forEach((type) => dropzone.addEventListener(type, (event) => {
    event.preventDefault();
    dropzone.classList.add("is-dragging");
  }));
  ["dragleave", "drop"].forEach((type) => dropzone.addEventListener(type, (event) => {
    event.preventDefault();
    dropzone.classList.remove("is-dragging");
  }));
  dropzone.addEventListener("drop", (event) => addCertificationFiles(event.dataTransfer?.files || []));

  $("#my-cert-images").addEventListener("change", (event) => {
    addMyCertificationFiles(event.target.files || []);
    event.target.value = "";
  });
  const myDropzone = $("#my-cert-image-dropzone");
  ["dragenter", "dragover"].forEach((type) => myDropzone.addEventListener(type, (event) => {
    event.preventDefault();
    myDropzone.classList.add("is-dragging");
  }));
  ["dragleave", "drop"].forEach((type) => myDropzone.addEventListener(type, (event) => {
    event.preventDefault();
    myDropzone.classList.remove("is-dragging");
  }));
  myDropzone.addEventListener("drop", (event) => addMyCertificationFiles(event.dataTransfer?.files || []));

  $("#global-search").addEventListener("input", (event) => {
    navigate("certifications");
    $("#cert-search").value = event.target.value;
    renderCertifications();
  });
  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      $("#global-search").focus();
    }
  });

  $("#export-data").addEventListener("click", exportData);
  $("#import-data").addEventListener("change", (event) => importData(event.target.files[0]));
}

function initialize() {
  updateTodayStatus();
  setOperationalProjectDefaults();
  bindEvents();
  renderAll();
  updateFeedbackPreview();
  updateQualityProgress();
  const initialView = location.hash.slice(1);
  navigate($(`[data-view="${initialView}"]`) ? initialView : "dashboard", false);
  initializeRemoteStorage();
}

initialize();
