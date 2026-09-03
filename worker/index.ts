import { DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES, handleImageOptimization } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import { schemaStatements } from "../db/schema";

interface D1Result<T = Record<string, unknown>> {
  results?: T[];
  success: boolean;
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  run(): Promise<D1Result>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch(statements: D1PreparedStatement[]): Promise<D1Result[]>;
}

interface R2ObjectBody {
  body: ReadableStream;
  httpEtag: string;
  httpMetadata?: { contentType?: string };
}

interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | null>;
  put(key: string, value: ReadableStream | ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  delete(key: string): Promise<void>;
}

interface AssetFetcher {
  fetch(request: Request): Promise<Response>;
}

interface Env {
  ASSETS: AssetFetcher;
  DB: D1Database;
  UPLOADS: R2Bucket;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

interface CertificationRow {
  id: string;
  mentee_id: string;
  mentee_nickname: string;
  mentee_role: string;
  mentee_goal: string;
  mentee_concern: string;
  mentee_intro: string;
  certification_date: string;
  project: string;
  step: number;
  title: string;
  source_link: string;
  post_content: string;
  mentee_question: string;
  mentor_direction: string;
  note: string;
  status: string;
  created_at: string;
  updated_at: string;
}

interface ImageRow {
  id: string;
  certification_id: string;
  storage_key: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  sort_order: number;
  caption: string;
  created_at: string;
}

interface FeedbackRow {
  id: string;
  certification_id: string;
  mentee_id: string;
  project: string;
  step: number;
  praise: string;
  priority: string;
  reason: string;
  next_action: string;
  encouragement: string;
  final_text: string;
  created_at: string;
  updated_at: string;
}

interface MyCertificationRow {
  id: string;
  certification_date: string;
  project: string;
  step: number;
  title: string;
  post_content: string;
  learning: string;
  difficulty: string;
  note: string;
  created_at: string;
  updated_at: string;
}

let schemaReady: Promise<void> | null = null;
const D1_BIND_CHUNK_SIZE = 90;

function json(data: unknown, init: ResponseInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(data), { ...init, headers });
}

async function ensureSchema(env: Env) {
  if (!schemaReady) {
    schemaReady = env.DB.batch(schemaStatements.map((statement) => env.DB.prepare(statement))).then(() => undefined);
  }
  return schemaReady;
}

function cleanString(value: unknown, max = 20000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function validId(value: string) {
  return /^[a-zA-Z0-9_-]{3,120}$/.test(value);
}

function imageDto(image: ImageRow, origin: string) {
  return {
    id: image.id,
    fileName: image.file_name,
    contentType: image.content_type,
    size: image.size_bytes,
    sortOrder: image.sort_order,
    caption: image.caption,
    url: `${origin}/api/certifications/${encodeURIComponent(image.certification_id)}/images/${encodeURIComponent(image.id)}`,
  };
}

function myImageDto(image: ImageRow, origin: string) {
  return {
    id: image.id,
    fileName: image.file_name,
    contentType: image.content_type,
    size: image.size_bytes,
    sortOrder: image.sort_order,
    caption: image.caption,
    url: `${origin}/api/my-certifications/${encodeURIComponent(image.certification_id)}/images/${encodeURIComponent(image.id)}`,
  };
}

function myCertificationDto(row: MyCertificationRow, images: ImageRow[], origin: string) {
  return {
    id: row.id,
    date: row.certification_date,
    project: row.project,
    step: row.step,
    title: row.title,
    content: row.post_content,
    learning: row.learning,
    difficulty: row.difficulty,
    note: row.note,
    images: images.map((image) => myImageDto(image, origin)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function feedbackDto(feedback?: FeedbackRow) {
  if (!feedback) return null;
  return {
    id: feedback.id,
    certificationId: feedback.certification_id,
    menteeId: feedback.mentee_id,
    project: feedback.project,
    step: feedback.step,
    praise: feedback.praise,
    priority: feedback.priority,
    reason: feedback.reason,
    action: feedback.next_action,
    encouragement: feedback.encouragement,
    finalText: feedback.final_text,
    createdAt: feedback.created_at,
    updatedAt: feedback.updated_at,
  };
}

function certificationDto(row: CertificationRow, images: ImageRow[], feedback: FeedbackRow | undefined, origin: string) {
  return {
    id: row.id,
    menteeId: row.mentee_id,
    mentee: {
      nickname: row.mentee_nickname,
      role: row.mentee_role,
      goal: row.mentee_goal,
      concern: row.mentee_concern,
      intro: row.mentee_intro,
    },
    date: row.certification_date,
    project: row.project,
    step: row.step,
    title: row.title,
    link: row.source_link,
    content: row.post_content,
    question: row.mentee_question,
    mentorDirection: row.mentor_direction,
    note: row.note,
    status: row.status,
    images: images.map((image) => imageDto(image, origin)),
    feedback: feedbackDto(feedback),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function listCertifications(request: Request, env: Env) {
  await ensureSchema(env);
  const url = new URL(request.url);
  const filters: string[] = [];
  const values: unknown[] = [];
  const date = cleanString(url.searchParams.get("date"), 10);
  const mentee = cleanString(url.searchParams.get("mentee"), 100);
  const project = cleanString(url.searchParams.get("project"), 2);
  const id = cleanString(url.searchParams.get("id"), 120);
  if (date) { filters.push("certification_date = ?"); values.push(date); }
  if (mentee) { filters.push("mentee_nickname = ?"); values.push(mentee); }
  if (project) { filters.push("project = ?"); values.push(project); }
  if (id) { filters.push("id = ?"); values.push(id); }
  const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  const rows = (await env.DB.prepare(`SELECT * FROM certifications ${where} ORDER BY certification_date DESC, updated_at DESC`).bind(...values).all<CertificationRow>()).results || [];
  const ids = rows.map((row) => row.id);
  let images: ImageRow[] = [];
  let feedbacks: FeedbackRow[] = [];
  for (let start = 0; start < ids.length; start += D1_BIND_CHUNK_SIZE) {
    const chunk = ids.slice(start, start + D1_BIND_CHUNK_SIZE);
    const placeholders = chunk.map(() => "?").join(",");
    const chunkImages = (await env.DB.prepare(
      `SELECT * FROM certification_images WHERE certification_id IN (${placeholders}) ORDER BY certification_id, sort_order`,
    ).bind(...chunk).all<ImageRow>()).results || [];
    const chunkFeedbacks = (await env.DB.prepare(
      `SELECT * FROM feedbacks WHERE certification_id IN (${placeholders})`,
    ).bind(...chunk).all<FeedbackRow>()).results || [];
    images.push(...chunkImages);
    feedbacks.push(...chunkFeedbacks);
  }
  const origin = url.origin;
  const records = rows.map((row) => certificationDto(
    row,
    images.filter((image) => image.certification_id === row.id),
    feedbacks.find((feedback) => feedback.certification_id === row.id),
    origin,
  ));
  return json({ records, count: records.length, filters: { date, mentee, project, id } });
}

async function readPayload(request: Request) {
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const payloadValue = form.get("payload");
    if (typeof payloadValue !== "string") throw new Error("인증글 정보가 없습니다.");
    return { payload: JSON.parse(payloadValue) as Record<string, unknown>, files: form.getAll("images").filter((item): item is File => item instanceof File) };
  }
  return { payload: await request.json() as Record<string, unknown>, files: [] as File[] };
}

function validateImageFiles(files: File[]) {
  if (files.length > 8) return "이미지는 최대 8장까지 등록할 수 있습니다.";
  const errors = files.flatMap((file) => {
    if (!file.type.startsWith("image/")) return [`${file.name}: 이미지 파일만 등록할 수 있습니다.`];
    if (file.size > 10 * 1024 * 1024) return [`${file.name} (${(file.size / (1024 * 1024)).toFixed(2)}MB): 장당 10MB 제한을 초과했습니다. 이미지 크기나 내보내기 품질을 조정한 파일로 교체해주세요.`];
    return [];
  });
  return errors.join("\n");
}

async function saveCertification(request: Request, env: Env) {
  await ensureSchema(env);
  const { payload, files } = await readPayload(request);
  const id = cleanString(payload.id, 120) || `post-${crypto.randomUUID()}`;
  if (!validId(id)) return json({ error: "올바르지 않은 인증글 ID입니다." }, { status: 400 });
  const mentee = (payload.mentee && typeof payload.mentee === "object" ? payload.mentee : {}) as Record<string, unknown>;
  const date = cleanString(payload.date, 10);
  const title = cleanString(payload.title, 300);
  const menteeId = cleanString(payload.menteeId, 120);
  const nickname = cleanString(mentee.nickname, 100);
  const project = cleanString(payload.project, 2);
  const step = Math.max(1, Math.min(15, Number(payload.step) || 1));
  if (!date || !title || !menteeId || !nickname || !project) {
    return json({ error: "멘티, 날짜, 프로젝트, 제목은 필수입니다." }, { status: 400 });
  }
  const imageError = validateImageFiles(files);
  if (imageError) return json({ error: imageError }, { status: 400 });
  const now = new Date().toISOString();
  const existing = await env.DB.prepare("SELECT created_at FROM certifications WHERE id = ?").bind(id).first<{ created_at: string }>();
  await env.DB.prepare(`INSERT INTO certifications (
    id, mentee_id, mentee_nickname, mentee_role, mentee_goal, mentee_concern, mentee_intro,
    certification_date, project, step, title, source_link, post_content, mentee_question,
    mentor_direction, note, status, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    mentee_id = excluded.mentee_id, mentee_nickname = excluded.mentee_nickname,
    mentee_role = excluded.mentee_role, mentee_goal = excluded.mentee_goal,
    mentee_concern = excluded.mentee_concern, mentee_intro = excluded.mentee_intro,
    certification_date = excluded.certification_date, project = excluded.project, step = excluded.step,
    title = excluded.title, source_link = excluded.source_link, post_content = excluded.post_content,
    mentee_question = excluded.mentee_question, mentor_direction = excluded.mentor_direction,
    note = excluded.note, status = excluded.status, updated_at = excluded.updated_at`).bind(
      id, menteeId, nickname, cleanString(mentee.role, 500), cleanString(mentee.goal),
      cleanString(mentee.concern), cleanString(mentee.intro), date, project, step, title,
      cleanString(payload.link, 2000), cleanString(payload.content, 50000), cleanString(payload.question, 10000),
      cleanString(payload.mentorDirection, 10000), cleanString(payload.note, 10000), cleanString(payload.status, 20) || "pending",
      existing?.created_at || cleanString(payload.createdAt, 40) || now, now,
    ).run();

  const removeImageIds = Array.isArray(payload.removeImageIds) ? payload.removeImageIds.map((value) => cleanString(value, 120)).filter(validId) : [];
  for (const imageId of removeImageIds) {
    const image = await env.DB.prepare("SELECT storage_key FROM certification_images WHERE id = ? AND certification_id = ?").bind(imageId, id).first<{ storage_key: string }>();
    if (image) {
      await env.UPLOADS.delete(image.storage_key);
      await env.DB.prepare("DELETE FROM certification_images WHERE id = ? AND certification_id = ?").bind(imageId, id).run();
    }
  }
  const currentCount = await env.DB.prepare("SELECT COUNT(*) AS count FROM certification_images WHERE certification_id = ?").bind(id).first<{ count: number }>();
  if ((currentCount?.count || 0) + files.length > 8) return json({ error: "인증글당 이미지는 최대 8장입니다." }, { status: 400 });
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    const imageId = `image-${crypto.randomUUID()}`;
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100) || "image";
    const storageKey = `certifications/${id}/${imageId}-${safeName}`;
    await env.UPLOADS.put(storageKey, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
    await env.DB.prepare(`INSERT INTO certification_images
      (id, certification_id, storage_key, file_name, content_type, size_bytes, sort_order, caption, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
        imageId, id, storageKey, file.name.slice(0, 255), file.type, file.size, (currentCount?.count || 0) + index, "", now,
      ).run();
  }
  const followup = new Request(`${new URL(request.url).origin}/api/certifications?id=${encodeURIComponent(id)}`);
  return listCertifications(followup, env);
}

async function listMyCertifications(request: Request, env: Env) {
  await ensureSchema(env);
  const url = new URL(request.url);
  const project = cleanString(url.searchParams.get("project"), 2);
  const rows = (await env.DB.prepare(
    `SELECT * FROM my_certifications ${project ? "WHERE project = ?" : ""} ORDER BY CAST(project AS INTEGER), step`,
  ).bind(...(project ? [project] : [])).all<MyCertificationRow>()).results || [];
  const ids = rows.map((row) => row.id);
  let images: ImageRow[] = [];
  for (let start = 0; start < ids.length; start += D1_BIND_CHUNK_SIZE) {
    const chunk = ids.slice(start, start + D1_BIND_CHUNK_SIZE);
    const placeholders = chunk.map(() => "?").join(",");
    const chunkImages = (await env.DB.prepare(
      `SELECT * FROM my_certification_images WHERE certification_id IN (${placeholders}) ORDER BY certification_id, sort_order`,
    ).bind(...chunk).all<ImageRow>()).results || [];
    images.push(...chunkImages);
  }
  const records = rows.map((row) => myCertificationDto(
    row,
    images.filter((image) => image.certification_id === row.id),
    url.origin,
  ));
  return json({ records, count: records.length });
}

async function saveMyCertification(request: Request, env: Env) {
  await ensureSchema(env);
  const { payload, files } = await readPayload(request);
  const id = cleanString(payload.id, 120) || `my-post-${crypto.randomUUID()}`;
  if (!validId(id)) return json({ error: "올바르지 않은 내 인증글 ID입니다." }, { status: 400 });
  const date = cleanString(payload.date, 10);
  const project = cleanString(payload.project, 2);
  const maxStep = project === "7" ? 10 : 15;
  const step = Math.max(1, Math.min(maxStep, Number(payload.step) || 1));
  const title = cleanString(payload.title, 300);
  if (!date || !project || !title) return json({ error: "날짜, 프로젝트, 제목은 필수입니다." }, { status: 400 });
  const imageError = validateImageFiles(files);
  if (imageError) return json({ error: imageError }, { status: 400 });
  const sameStep = await env.DB.prepare("SELECT id FROM my_certifications WHERE project = ? AND step = ? AND id != ?")
    .bind(project, step, id).first<{ id: string }>();
  if (sameStep) return json({ error: "이 프로젝트 스텝에는 이미 내 인증글이 있습니다. 기존 기록을 수정해주세요." }, { status: 409 });

  const now = new Date().toISOString();
  const existing = await env.DB.prepare("SELECT created_at FROM my_certifications WHERE id = ?").bind(id).first<{ created_at: string }>();
  await env.DB.prepare(`INSERT INTO my_certifications (
    id, certification_date, project, step, title, post_content, learning, difficulty, note, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    certification_date = excluded.certification_date, project = excluded.project, step = excluded.step,
    title = excluded.title, post_content = excluded.post_content, learning = excluded.learning,
    difficulty = excluded.difficulty, note = excluded.note, updated_at = excluded.updated_at`).bind(
      id, date, project, step, title, cleanString(payload.content, 50000), cleanString(payload.learning, 20000),
      cleanString(payload.difficulty, 20000), cleanString(payload.note, 10000),
      existing?.created_at || cleanString(payload.createdAt, 40) || now, now,
    ).run();

  const removeImageIds = Array.isArray(payload.removeImageIds)
    ? payload.removeImageIds.map((value) => cleanString(value, 120)).filter(validId)
    : [];
  for (const imageId of removeImageIds) {
    const image = await env.DB.prepare("SELECT storage_key FROM my_certification_images WHERE id = ? AND certification_id = ?")
      .bind(imageId, id).first<{ storage_key: string }>();
    if (image) {
      await env.UPLOADS.delete(image.storage_key);
      await env.DB.prepare("DELETE FROM my_certification_images WHERE id = ? AND certification_id = ?").bind(imageId, id).run();
    }
  }
  const currentCount = await env.DB.prepare("SELECT COUNT(*) AS count FROM my_certification_images WHERE certification_id = ?")
    .bind(id).first<{ count: number }>();
  if ((currentCount?.count || 0) + files.length > 8) return json({ error: "인증글당 이미지는 최대 8장입니다." }, { status: 400 });
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    const imageId = `my-image-${crypto.randomUUID()}`;
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100) || "image";
    const storageKey = `my-certifications/${id}/${imageId}-${safeName}`;
    await env.UPLOADS.put(storageKey, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
    await env.DB.prepare(`INSERT INTO my_certification_images
      (id, certification_id, storage_key, file_name, content_type, size_bytes, sort_order, caption, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
        imageId, id, storageKey, file.name.slice(0, 255), file.type, file.size,
        (currentCount?.count || 0) + index, "", now,
      ).run();
  }
  const followup = new Request(`${new URL(request.url).origin}/api/my-certifications?project=${encodeURIComponent(project)}`);
  const response = await listMyCertifications(followup, env);
  const result = await response.json() as { records: Array<{ id: string }> };
  return json({ record: result.records.find((record) => record.id === id) });
}

async function deleteMyCertification(id: string, env: Env) {
  await ensureSchema(env);
  if (!validId(id)) return json({ error: "올바르지 않은 내 인증글 ID입니다." }, { status: 400 });
  const images = (await env.DB.prepare("SELECT storage_key FROM my_certification_images WHERE certification_id = ?")
    .bind(id).all<{ storage_key: string }>()).results || [];
  await Promise.all(images.map((image) => env.UPLOADS.delete(image.storage_key)));
  await env.DB.batch([
    env.DB.prepare("DELETE FROM my_certification_images WHERE certification_id = ?").bind(id),
    env.DB.prepare("DELETE FROM my_certifications WHERE id = ?").bind(id),
  ]);
  return json({ ok: true });
}

async function serveMyImage(certificationId: string, imageId: string, env: Env) {
  await ensureSchema(env);
  const image = await env.DB.prepare("SELECT * FROM my_certification_images WHERE id = ? AND certification_id = ?")
    .bind(imageId, certificationId).first<ImageRow>();
  if (!image) return new Response("Not found", { status: 404 });
  const object = await env.UPLOADS.get(image.storage_key);
  if (!object) return new Response("Not found", { status: 404 });
  return new Response(object.body, {
    headers: {
      "content-type": image.content_type || object.httpMetadata?.contentType || "application/octet-stream",
      "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(image.file_name)}`,
      "cache-control": "private, max-age=300",
      etag: object.httpEtag,
    },
  });
}

async function deleteCertification(id: string, env: Env) {
  await ensureSchema(env);
  if (!validId(id)) return json({ error: "올바르지 않은 인증글 ID입니다." }, { status: 400 });
  const images = (await env.DB.prepare("SELECT storage_key FROM certification_images WHERE certification_id = ?").bind(id).all<{ storage_key: string }>()).results || [];
  await Promise.all(images.map((image) => env.UPLOADS.delete(image.storage_key)));
  await env.DB.batch([
    env.DB.prepare("DELETE FROM feedbacks WHERE certification_id = ?").bind(id),
    env.DB.prepare("DELETE FROM certification_images WHERE certification_id = ?").bind(id),
    env.DB.prepare("DELETE FROM certifications WHERE id = ?").bind(id),
  ]);
  return json({ ok: true });
}

async function serveImage(certificationId: string, imageId: string, env: Env) {
  await ensureSchema(env);
  const image = await env.DB.prepare("SELECT * FROM certification_images WHERE id = ? AND certification_id = ?").bind(imageId, certificationId).first<ImageRow>();
  if (!image) return new Response("Not found", { status: 404 });
  const object = await env.UPLOADS.get(image.storage_key);
  if (!object) return new Response("Not found", { status: 404 });
  return new Response(object.body, {
    headers: {
      "content-type": image.content_type || object.httpMetadata?.contentType || "application/octet-stream",
      "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(image.file_name)}`,
      "cache-control": "private, max-age=300",
      etag: object.httpEtag,
    },
  });
}

async function saveFeedback(request: Request, env: Env) {
  await ensureSchema(env);
  const payload = await request.json() as Record<string, unknown>;
  const certificationId = cleanString(payload.certificationId, 120);
  const existing = await env.DB.prepare("SELECT id, created_at FROM feedbacks WHERE certification_id = ?").bind(certificationId).first<{ id: string; created_at: string }>();
  const now = new Date().toISOString();
  const id = existing?.id || cleanString(payload.id, 120) || `feedback-${crypto.randomUUID()}`;
  if (!validId(certificationId) || !validId(id)) return json({ error: "올바르지 않은 피드백 정보입니다." }, { status: 400 });
  await env.DB.prepare(`INSERT INTO feedbacks
    (id, certification_id, mentee_id, project, step, praise, priority, reason, next_action, encouragement, final_text, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(certification_id) DO UPDATE SET
      mentee_id = excluded.mentee_id, project = excluded.project, step = excluded.step,
      praise = excluded.praise, priority = excluded.priority, reason = excluded.reason,
      next_action = excluded.next_action, encouragement = excluded.encouragement,
      final_text = excluded.final_text, updated_at = excluded.updated_at`).bind(
        id, certificationId, cleanString(payload.menteeId, 120), cleanString(payload.project, 2), Number(payload.step) || 1,
        cleanString(payload.praise, 10000), cleanString(payload.priority, 10000), cleanString(payload.reason, 10000),
        cleanString(payload.action, 10000), cleanString(payload.encouragement, 5000), cleanString(payload.finalText, 30000),
        existing?.created_at || now, now,
      ).run();
  await env.DB.prepare("UPDATE certifications SET status = 'done', updated_at = ? WHERE id = ?").bind(now, certificationId).run();
  return json({ ok: true, id, updatedAt: now });
}

async function handleApi(request: Request, env: Env) {
  const url = new URL(request.url);
  if (url.pathname === "/api/my-certifications" && request.method === "GET") return listMyCertifications(request, env);
  if (url.pathname === "/api/my-certifications" && (request.method === "POST" || request.method === "PUT")) return saveMyCertification(request, env);
  const myImageMatch = url.pathname.match(/^\/api\/my-certifications\/([^/]+)\/images\/([^/]+)$/);
  if (myImageMatch && request.method === "GET") return serveMyImage(decodeURIComponent(myImageMatch[1]), decodeURIComponent(myImageMatch[2]), env);
  const myCertificationMatch = url.pathname.match(/^\/api\/my-certifications\/([^/]+)$/);
  if (myCertificationMatch && request.method === "DELETE") return deleteMyCertification(decodeURIComponent(myCertificationMatch[1]), env);
  if (url.pathname === "/api/certifications" && request.method === "GET") return listCertifications(request, env);
  if (url.pathname === "/api/certifications" && (request.method === "POST" || request.method === "PUT")) return saveCertification(request, env);
  if (url.pathname === "/api/feedbacks" && request.method === "POST") return saveFeedback(request, env);
  const imageMatch = url.pathname.match(/^\/api\/certifications\/([^/]+)\/images\/([^/]+)$/);
  if (imageMatch && request.method === "GET") return serveImage(decodeURIComponent(imageMatch[1]), decodeURIComponent(imageMatch[2]), env);
  const certificationMatch = url.pathname.match(/^\/api\/certifications\/([^/]+)$/);
  if (certificationMatch && request.method === "DELETE") return deleteCertification(decodeURIComponent(certificationMatch[1]), env);
  return json({ error: "Not found" }, { status: 404 });
}

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await handleApi(request, env);
      } catch (error) {
        const message = error instanceof Error ? error.message : "요청을 처리하지 못했습니다.";
        return json({ error: message }, { status: 500 });
      }
    }
    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(
        request,
        {
          fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
          transformImage: async (body, { width, format, quality }) => {
            const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
            return result.response();
          },
        },
        allowedWidths,
      );
    }
    return handler.fetch(request, env, ctx);
  },
};

export default worker;
