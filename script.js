"use strict";

const STORAGE_KEY = "dac100-oscar-mentor-desk-v1";
const DRAFT_KEY = "dac100-oscar-feedback-drafts-v1";
const PARTICIPANT_PROFILE_VERSION = 3;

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
  background: participant.dataset.background,
  role: participant.dataset.role,
  tools: participant.dataset.tools,
  goal: participant.dataset.goal,
  concern: participant.dataset.concern,
  intro: $(".participant-intro", participant).content.textContent.trim(),
  createdAt: participant.dataset.updated,
  updatedAt: participant.dataset.updated,
}));

let state = loadState();
let toastTimer;
let currentView = "dashboard";

function defaultState() {
  return {
    version: PARTICIPANT_PROFILE_VERSION,
    mentees: participantProfiles.map((participant) => ({ ...participant })),
    certifications: [],
    feedbacks: [],
    assignments: Object.fromEntries([...projectData.keys()].map((project) => [project, []])),
  };
}

function normalizeState(saved) {
  const needsParticipantMigration = Number(saved.version || 1) < PARTICIPANT_PROFILE_VERSION;
  const migratedMentees = needsParticipantMigration
    ? [
        ...saved.mentees,
        ...participantProfiles.filter((participant) => !saved.mentees.some(
          (mentee) => mentee.nickname.trim().toLocaleLowerCase("ko") === participant.nickname.toLocaleLowerCase("ko"),
        )),
      ]
    : saved.mentees;
  const normalized = { ...defaultState(), ...saved, mentees: migratedMentees };
  const hasSavedAssignments = saved.assignments && typeof saved.assignments === "object";
  [...projectData.keys()].forEach((project) => {
    const assigned = hasSavedAssignments && Array.isArray(saved.assignments[project])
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
  toast.textContent = message;
  toast.classList.add("is-visible");
  toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 2300);
}

function getMentee(id) {
  return state.mentees.find((mentee) => mentee.id === id);
}

function getCertification(id) {
  return state.certifications.find((certification) => certification.id === id);
}

function getAssignedMentees(project) {
  const assignedIds = state.assignments?.[String(project)] || [];
  return assignedIds.map(getMentee).filter(Boolean);
}

function getBackgroundLabel(value) {
  return $(`#mentee-background option[value="${value}"]`)?.textContent || "미확인";
}

function getPhase(step) {
  const number = Number(step);
  if (number >= 1 && number <= 6) return "early";
  if (number === 7) return "mid";
  if (number >= 8 && number <= 14) return "late";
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
    const checkpointText = step < 7 ? `7일차 필수 점검 · ${formatDate(currentProject.checkpoint)}` : step === 7 ? "오늘 7일차 필수 점검" : `최종 피드백 · ${formatDate(currentProject.end)}`;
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
      $("#cert-step").value = "1";
      $("#cert-step").max = "15";
      populateCertificationMenteeSelect();
    }
    if (id === "mentee-dialog") $("#mentee-id").value = "";
  }

  dialog.showModal();
  setTimeout(() => $("input:not([type='hidden']), select, textarea", dialog)?.focus(), 30);
}

function closeDialog(dialog) {
  dialog?.close();
}

function renderAll() {
  renderMentees();
  renderAssignments();
  populateCertificationMenteeSelect();
  renderCertifications();
  renderFeedbackOptions();
  renderDashboard();
  renderPaceBoard();
}

function renderMentees() {
  const grid = $("#mentee-grid");
  const template = $("#mentee-card-template");
  const query = $("#mentee-search").value.trim().toLowerCase();
  const filtered = [...state.mentees]
    .filter((mentee) => [mentee.nickname, mentee.role, mentee.tools, mentee.goal].join(" ").toLowerCase().includes(query))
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
    $(".background-badge", card).textContent = getBackgroundLabel(mentee.background);
    $(".mentee-role", card).textContent = mentee.role || "현재 상태 미확인";
    $(".mentee-goal", card).textContent = mentee.goal || "미확인";
    $(".mentee-tools", card).textContent = mentee.tools || "미확인";
    $(".mentee-concern", card).textContent = mentee.concern || "미확인";
    $(".mentee-intro-detail p", card).textContent = mentee.intro || "등록된 자기소개 원문이 없습니다.";
    grid.append(card);
  });

  const majorCount = state.mentees.filter((mentee) => mentee.background === "major").length;
  const nonmajorCount = state.mentees.filter((mentee) => mentee.background === "nonmajor").length;
  $("#mentee-total-count").textContent = `${state.mentees.length}명`;
  $("#mentee-major-count").textContent = `${majorCount}명`;
  $("#mentee-nonmajor-count").textContent = `${nonmajorCount}명`;
  $("#mentee-unknown-count").textContent = `${state.mentees.length - majorCount - nonmajorCount}명`;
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
    $(".assignment-person small", item).textContent = `${getBackgroundLabel(mentee.background)} · ${mentee.role || "현재 상태 미확인"}`;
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
      const matchesQuery = [mentee?.nickname, certification.title, certification.note].join(" ").toLowerCase().includes(query);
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
    $(".cert-note-cell", row).textContent = certification.note || project?.title || "작업 메모 없음";
    const status = $(".status-badge", row);
    status.textContent = certification.status === "done" ? "피드백 완료" : "피드백 대기";
    status.classList.add(certification.status === "done" ? "is-done" : "is-pending");
    $("[data-action='feedback']", row).textContent = certification.status === "done" ? "피드백 수정" : "피드백";
    tbody.append(row);
  });
}

function renderFeedbackOptions(preferredId) {
  const select = $("#feedback-cert-select");
  const selected = preferredId || select.value;
  const placeholder = select.firstElementChild.cloneNode(true);
  select.replaceChildren(placeholder);

  [...state.certifications]
    .sort((a, b) => (a.status === b.status ? b.date.localeCompare(a.date) : a.status === "pending" ? -1 : 1))
    .forEach((certification) => {
      const mentee = getMentee(certification.menteeId);
      const option = document.createElement("option");
      option.value = certification.id;
      option.textContent = `${certification.status === "done" ? "✓ " : ""}${mentee?.nickname || "삭제된 멘티"} · P${certification.project} ${certification.step}일차 · ${certification.title}`;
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

  const activeProject = [...projectData.values()].find((project) => isBetween(today, project.start, project.end))?.number
    || [...projectData.values()].find((project) => project.start > today)?.number
    || "7";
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
        .map((feedback) => getPhase(feedback.step))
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
  const tbody = $("#pace-table-body");
  const template = $("#pace-row-template");
  const assignedMentees = getAssignedMentees(project);
  tbody.replaceChildren();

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
        .map((feedback) => getPhase(feedback.step)),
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

const feedbackFieldIds = [
  "feedback-praise",
  "feedback-priority",
  "feedback-reason",
  "feedback-action",
  "feedback-encouragement",
];

function collectFeedbackFields() {
  return {
    praise: $("#feedback-praise").value,
    priority: $("#feedback-priority").value,
    reason: $("#feedback-reason").value,
    action: $("#feedback-action").value,
    encouragement: $("#feedback-encouragement").value,
  };
}

function fillFeedbackFields(data = {}) {
  $("#feedback-praise").value = data.praise || "";
  $("#feedback-priority").value = data.priority || "";
  $("#feedback-reason").value = data.reason || "";
  $("#feedback-action").value = data.action || "";
  $("#feedback-encouragement").value = data.encouragement || "";
  updateFeedbackPreview();
}

function updateFeedbackContext(loadContent = true) {
  const certificationId = $("#feedback-cert-select").value;
  const certification = getCertification(certificationId);
  const card = $("#feedback-context-card");
  const avatar = $(".context-avatar", card);
  const name = $("strong", card);
  const context = $("p", card);

  if (!certification) {
    avatar.textContent = "?";
    name.textContent = "인증글을 선택해주세요.";
    context.textContent = "멘티의 자기소개와 프로젝트 단계가 여기에 표시됩니다.";
    $("#preview-nickname").textContent = "멘티";
    if (loadContent) fillFeedbackFields(loadDrafts().unselected || {});
    return;
  }

  const mentee = getMentee(certification.menteeId);
  avatar.textContent = initials(mentee?.nickname);
  name.textContent = `${mentee?.nickname || "삭제된 멘티"} · P${certification.project} ${certification.step}일차`;
  context.textContent = `${getBackgroundLabel(mentee?.background || "unknown")} · ${mentee?.role || "현재 상태 미확인"} · 목표: ${mentee?.goal || "미확인"}`;
  $("#preview-nickname").textContent = mentee?.nickname || "멘티";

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
  $("#preview-praise").textContent = values.praise || "구체적으로 잘된 점을 적으면 이곳에 표시됩니다.";
  $("#preview-priority").textContent = values.priority || "가장 효과가 큰 수정 한두 가지를 안내해주세요.";
  $("#preview-reason").textContent = values.reason || "왜 수정해야 하는지 설명하면 기준을 스스로 익힐 수 있어요.";
  $("#preview-action").textContent = values.action || "바로 실행할 수 있는 순서를 남겨주세요.";
  $("#preview-encouragement").textContent = values.encouragement || "지금의 시도를 다음 단계까지 잘 이어가 봅시다!";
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
  const text = $("#comment-preview").innerText.trim();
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
  $("#mentee-background").value = mentee.background;
  $("#mentee-role").value = mentee.role;
  $("#mentee-tools").value = mentee.tools;
  $("#mentee-goal").value = mentee.goal;
  $("#mentee-concern").value = mentee.concern;
  $("#mentee-intro").value = mentee.intro;
  openDialog("mentee-dialog", { preserveForm: true });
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
  $("#cert-title").value = certification.title;
  $("#cert-link").value = certification.link;
  $("#cert-note").value = certification.note;
  openDialog("certification-dialog", { preserveForm: true });
}

function deleteMentee(id) {
  const mentee = getMentee(id);
  if (!mentee || !confirm(`${mentee.nickname} 멘티와 연결된 인증글·피드백 기록을 모두 삭제할까요?`)) return;
  const certificationIds = state.certifications.filter((item) => item.menteeId === id).map((item) => item.id);
  state.mentees = state.mentees.filter((item) => item.id !== id);
  state.certifications = state.certifications.filter((item) => item.menteeId !== id);
  state.feedbacks = state.feedbacks.filter((item) => item.menteeId !== id && !certificationIds.includes(item.certificationId));
  Object.keys(state.assignments).forEach((project) => {
    state.assignments[project] = state.assignments[project].filter((menteeId) => menteeId !== id);
  });
  saveState("멘티와 연결 기록을 삭제했습니다.");
  renderAll();
}

function deleteCertification(id) {
  const certification = getCertification(id);
  if (!certification || !confirm(`‘${certification.title}’ 인증글과 연결된 피드백을 삭제할까요?`)) return;
  state.certifications = state.certifications.filter((item) => item.id !== id);
  state.feedbacks = state.feedbacks.filter((item) => item.certificationId !== id);
  removeDraft(id);
  saveState("인증글을 삭제했습니다.");
  renderAll();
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
    background: $("#mentee-background").value,
    role: $("#mentee-role").value.trim(),
    tools: $("#mentee-tools").value.trim(),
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

function handleCertificationSubmit(event) {
  event.preventDefault();
  const id = $("#certification-id").value;
  const existing = getCertification(id);
  const record = {
    id: id || uid("post"),
    menteeId: $("#cert-mentee").value,
    date: $("#cert-date").value,
    project: $("#cert-project").value,
    step: Number($("#cert-step").value),
    title: $("#cert-title").value.trim(),
    link: $("#cert-link").value.trim(),
    note: $("#cert-note").value.trim(),
    status: existing?.status || "pending",
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  if (!record.menteeId || !record.date || !record.title) return;

  if (existing) state.certifications = state.certifications.map((item) => item.id === id ? record : item);
  else state.certifications.push(record);
  saveState(existing ? "인증글을 수정했습니다." : "새 인증글을 등록했습니다.");
  closeDialog($("#certification-dialog"));
  renderAll();
}

function handleFeedbackSubmit(event) {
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
    ...values,
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  if (existing) state.feedbacks = state.feedbacks.map((feedback) => feedback.id === existing.id ? record : feedback);
  else state.feedbacks.push(record);
  state.certifications = state.certifications.map((item) => item.id === certificationId ? { ...item, status: "done", updatedAt: new Date().toISOString() } : item);
  removeDraft(certificationId);
  saveState(existing ? "피드백을 수정했습니다." : "피드백을 저장하고 페이스체크에 반영했습니다.");
  renderAll();
  renderFeedbackOptions(certificationId);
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
  $("#feedback-form").addEventListener("submit", handleFeedbackSubmit);

  $("#mentee-search").addEventListener("input", renderMentees);
  $("#cert-search").addEventListener("input", renderCertifications);
  $("#cert-project-filter").addEventListener("change", renderCertifications);
  $("#cert-status-filter").addEventListener("change", renderCertifications);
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
    if (action.dataset.action === "edit") editCertification(id);
    if (action.dataset.action === "delete") deleteCertification(id);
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
  bindEvents();
  renderAll();
  updateFeedbackPreview();
  updateQualityProgress();
  const initialView = location.hash.slice(1);
  navigate($(`[data-view="${initialView}"]`) ? initialView : "dashboard", false);
}

initialize();
