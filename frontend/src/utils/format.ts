import type { QuestionType } from '../types';

export function slugifyHeading(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[`*_~()[\]{}.,:;!?/\\|"'<>@#$%^&+=]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function extractTextFromNode(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractTextFromNode).join('');
  }
  if (node && typeof node === 'object' && 'props' in node) {
    const props = (node as { props?: { children?: unknown } }).props;
    return extractTextFromNode(props?.children);
  }
  return '';
}

export const QUESTION_TYPE_META: Record<
  QuestionType,
  { label: string; short: string; badgeClass: string }
> = {
  single_choice: {
    label: '单选题',
    short: '单选',
    badgeClass:
      'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25',
  },
  multi_choice: {
    label: '多选题',
    short: '多选',
    badgeClass:
      'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/25',
  },
  short_answer: {
    label: '工程问答',
    short: '问答',
    badgeClass:
      'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25',
  },
  coding: {
    label: '算法编码',
    short: '算法',
    badgeClass:
      'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  },
};

export function getDifficultyMeta(difficulty: number): {
  label: string;
  stars: string;
  badgeClass: string;
} {
  if (difficulty <= 1) {
    return {
      label: '基础',
      stars: '★',
      badgeClass:
        'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
    };
  }
  if (difficulty === 2) {
    return {
      label: '中等',
      stars: '★★',
      badgeClass:
        'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
    };
  }
  return {
    label: '进阶',
    stars: '★★★',
    badgeClass:
      'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25',
  };
}

export function getMasteryMeta(mastery: number): {
  label: string;
  dotClass: string;
  badgeClass: string;
} {
  if (mastery >= 3) {
    return {
      label: '已掌握',
      dotClass: 'bg-emerald-400',
      badgeClass:
        'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    };
  }
  if (mastery === 2) {
    return {
      label: '较熟悉',
      dotClass: 'bg-sky-400',
      badgeClass:
        'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
    };
  }
  if (mastery === 1) {
    return {
      label: '模糊',
      dotClass: 'bg-amber-400',
      badgeClass:
        'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
    };
  }
  return {
    label: '未掌握',
    dotClass: 'bg-slate-400 dark:bg-slate-500',
    badgeClass:
      'bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/25',
  };
}

export function getPriorityBadgeClass(priority: string): string {
  switch (priority) {
    case 'P0':
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30';
    case 'P0/P1':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
    case 'P1':
      return 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30';
    default:
      return 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30';
  }
}

export function getTrackAccent(color?: string): {
  pillActive: string;
  dot: string;
  soft: string;
} {
  switch (color) {
    case 'emerald':
      return {
        pillActive: 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-sm shadow-emerald-500/25',
        dot: 'bg-emerald-400',
        soft: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
      };
    case 'sky':
      return {
        pillActive: 'bg-sky-500 text-slate-950 border-sky-400 shadow-sm shadow-sky-500/25',
        dot: 'bg-sky-400',
        soft: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25',
      };
    case 'amber':
      return {
        pillActive: 'bg-amber-500 text-slate-950 border-amber-400 shadow-sm shadow-amber-500/25',
        dot: 'bg-amber-400',
        soft: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25',
      };
    case 'rose':
      return {
        pillActive: 'bg-rose-500 text-white border-rose-400 shadow-sm shadow-rose-500/25',
        dot: 'bg-rose-400',
        soft: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/25',
      };
    case 'violet':
      return {
        pillActive: 'bg-violet-500 text-white border-violet-400 shadow-sm shadow-violet-500/25',
        dot: 'bg-violet-400',
        soft: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/25',
      };
    case 'cyan':
      return {
        pillActive: 'bg-cyan-500 text-slate-950 border-cyan-400 shadow-sm shadow-cyan-500/25',
        dot: 'bg-cyan-400',
        soft: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/25',
      };
    default:
      return {
        pillActive: 'bg-emerald-500 text-slate-950 border-emerald-400',
        dot: 'bg-slate-400',
        soft: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/25',
      };
  }
}

export function formatDurationClock(totalSeconds: number): string {
  const negative = totalSeconds < 0;
  const abs = Math.abs(Math.floor(totalSeconds));
  const hrs = Math.floor(abs / 3600);
  const mins = Math.floor((abs % 3600) / 60);
  const secs = abs % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  const body = hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
  return negative ? `-${body}` : body;
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

export function formatAnswerPreview(val: unknown): string {
  if (val === null || val === undefined) return '未作答';
  if (Array.isArray(val)) {
    return val.length > 0 ? val.join(', ') : '未作答';
  }
  if (typeof val === 'string') {
    return val.trim() || '未作答';
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (Array.isArray(obj.checked_rubric)) {
      return `要点勾选 ${obj.checked_rubric.length} 项${obj.draft ? '（含草稿）' : ''}`;
    }
    if (typeof obj.code === 'string') {
      return `${obj.language || 'code'} 代码${obj.passed_all ? ' · AC' : ''}`;
    }
    if (obj.cloze && typeof obj.cloze === 'object') {
      return '闪卡代码填空';
    }
  }
  return String(val);
}

export const MODULE_SHORT_LABELS: Record<string, string> = {
  python: 'Python',
  numpy: 'NumPy',
  general: '总览路线',
};

export const languageLabel = {
  python: 'Python 3.14',
  cpp: 'C++23',
  rust: 'Rust 2024 (1.95)',
} as const;
