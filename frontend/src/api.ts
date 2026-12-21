import type {
  AdminImportRequest,
  AdminImportResponse,
  AdminReloadResponse,
  AttemptRequest,
  AttemptResponse,
  BlueprintsResponse,
  DrillFilterParams,
  ExamAnswerEntry,
  ExamSessionDetail,
  ExamSessionSummary,
  GuideDetail,
  GuideProgress,
  GuidesListResponse,
  JudgeRunResponse,
  LspDiagnosticsResponse,
  OverviewResponse,
  QuestionState,
  QuestionsListResponse,
  QuestionWithState,
  StartExamRequest,
  StatePatchRequest,
  WrongBookResponse,
} from './types';

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail || `HTTP ${status}`);
    this.status = status;
    this.detail = detail;
  }
}

function buildQuery(params: Record<string, unknown>): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '' || value === false) {
      continue;
    }
    qs.set(key, String(value));
  }
  const str = qs.toString();
  return str ? `?${str}` : '';
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (init?.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(path, {
    ...init,
    headers,
  });

  if (!res.ok) {
    let detail = `请求失败 (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data?.detail === 'string') {
        detail = data.detail;
      } else if (Array.isArray(data?.detail)) {
        detail = data.detail
          .map((d: { msg?: string; loc?: string[] }) =>
            d.loc ? `${d.loc.join('.')}: ${d.msg}` : d.msg || JSON.stringify(d)
          )
          .join('; ');
      } else if (data?.message) {
        detail = data.message;
      }
    } catch {
      const txt = await res.text().catch(() => '');
      if (txt) detail = txt.slice(0, 300);
    }
    throw new ApiError(res.status, detail);
  }

  return res.json() as Promise<T>;
}

export const api = {
  getOverview: () => request<OverviewResponse>('/api/overview'),

  getQuestions: (params: DrillFilterParams = {}) => {
    const query = buildQuery({
      module: params.module,
      chapter: params.chapter,
      track: params.track,
      type: params.type,
      tag: params.tag,
      difficulty: params.difficulty,
      wrong_only: params.wrong_only ? 'true' : undefined,
      bookmarked_only: params.bookmarked_only ? 'true' : undefined,
      weak_sort: params.weak_sort ? 'true' : undefined,
      guide_id: params.guide_id,
      ids: params.ids && params.ids.length > 0 ? params.ids.join(',') : undefined,
      search: params.search?.trim() || undefined,
      shuffle: params.shuffle ? 'true' : undefined,
      limit: params.limit,
    });
    return request<QuestionsListResponse>(`/api/questions${query}`);
  },

  getQuestion: (id: string) =>
    request<QuestionWithState>(`/api/questions/${encodeURIComponent(id)}`),

  submitAttempt: (questionId: string, body: AttemptRequest) =>
    request<AttemptResponse>(`/api/questions/${encodeURIComponent(questionId)}/attempt`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  patchQuestionState: (questionId: string, body: StatePatchRequest) =>
    request<QuestionState>(`/api/questions/${encodeURIComponent(questionId)}/state`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  getWrongBook: (params: {
    module?: string;
    type?: string;
    track?: string;
    search?: string;
  } = {}) => {
    const query = buildQuery({
      module: params.module,
      type: params.type,
      track: params.track,
      search: params.search?.trim() || undefined,
    });
    return request<WrongBookResponse>(`/api/wrong-book${query}`);
  },

  getGuides: (params: {
    module?: string;
    track?: string;
    priority?: string;
    search?: string;
  } = {}) => {
    const query = buildQuery({
      module: params.module,
      track: params.track,
      priority: params.priority,
      search: params.search?.trim() || undefined,
    });
    return request<GuidesListResponse>(`/api/guides${query}`);
  },

  getGuide: (guideId: string) =>
    request<GuideDetail>(`/api/guides/${encodeURIComponent(guideId)}`),

  patchGuideProgress: (
    guideId: string,
    body: { read_done?: boolean; recall_done?: boolean; note?: string }
  ) =>
    request<GuideProgress>(`/api/guides/${encodeURIComponent(guideId)}/progress`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  getExamBlueprints: () => request<BlueprintsResponse>('/api/exams/blueprints'),

  startExam: (body: StartExamRequest) =>
    request<ExamSessionDetail>('/api/exams/start', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getExamSessions: () => request<{ items: ExamSessionSummary[] }>('/api/exams/sessions'),

  getExamSession: (sessionId: string) =>
    request<ExamSessionDetail>(`/api/exams/sessions/${encodeURIComponent(sessionId)}`),

  saveExamSession: (
    sessionId: string,
    body: { answers: Record<string, ExamAnswerEntry>; elapsed_sec: number }
  ) =>
    request<{ ok: boolean; elapsed_sec: number }>(
      `/api/exams/sessions/${encodeURIComponent(sessionId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      }
    ),

  submitExamSession: (
    sessionId: string,
    body?: { answers: Record<string, ExamAnswerEntry>; elapsed_sec: number }
  ) =>
    request<ExamSessionDetail>(
      `/api/exams/sessions/${encodeURIComponent(sessionId)}/submit`,
      {
        method: 'POST',
        body: body ? JSON.stringify(body) : JSON.stringify({}),
      }
    ),

  deleteExamSession: (sessionId: string) =>
    request<{ ok: boolean }>(`/api/exams/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    }),

  runJudge: (body: {
    question_id?: string | null;
    language: 'python' | 'cpp' | 'rust';
    code: string;
    include_hidden?: boolean;
    custom_input?: string | null;
  }) =>
    request<JudgeRunResponse>('/api/judge/run', {
      method: 'POST',
      body: JSON.stringify({ include_hidden: true, ...body }),
    }),

  getLspDiagnostics: (body: { language: 'python' | 'cpp' | 'rust'; code: string }) =>
    request<LspDiagnosticsResponse>('/api/lsp/diagnostics', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  reloadContent: () =>
    request<AdminReloadResponse>('/api/admin/reload', {
      method: 'POST',
    }),

  importContent: (body: AdminImportRequest) =>
    request<AdminImportResponse>('/api/admin/import', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};
