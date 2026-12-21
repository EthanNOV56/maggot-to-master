import { languageLabel } from '../utils/format';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  Terminal,
  XCircle,
} from 'lucide-react';
import { api } from '../api';
import type { JudgeRunResponse, LspDiagnostic, QuestionWithState } from '../types';
import {
  ensureMonacoProvidersRegistered,
  monaco,
  setGlobalLspCompletionEnabled,
} from '../utils/monacoSetup';

interface MonacoCodeIDEProps {
  question: QuestionWithState;
  theme: 'dark' | 'light';
  isExamActive?: boolean;
  initialCode?: string;
  initialLanguage?: 'python' | 'cpp' | 'rust';
  onCodeChange?: (language: 'python' | 'cpp' | 'rust', code: string) => void;
  onJudgeResult?: (res: JudgeRunResponse, language: 'python' | 'cpp' | 'rust', code: string, isSubmit: boolean) => void;
  heightClass?: string;
}

const LSP_STORAGE_KEY = 'practice_lsp_enabled';
const FONT_STORAGE_KEY = 'practice_editor_font_size';

function getInitialLspSetting(isExamActive?: boolean): boolean {
  if (isExamActive) return false; // Authentic closed-book default in Mock Exam
  try {
    const saved = localStorage.getItem(LSP_STORAGE_KEY);
    if (saved === 'false') return false;
    if (saved === 'true') return true;
  } catch {
    // ignore
  }
  return true;
}

function getInitialFontSize(): number {
  try {
    const n = Number(localStorage.getItem(FONT_STORAGE_KEY));
    if (n >= 12 && n <= 20) return n;
  } catch {
    // ignore
  }
  return 14;
}

export function MonacoCodeIDE({
  question,
  theme,
  isExamActive = false,
  initialCode,
  initialLanguage,
  onCodeChange,
  onJudgeResult,
  heightClass = 'h-[620px]',
}: MonacoCodeIDEProps) {
  const coding = question.coding;
  const availableLangs = useMemo<('python' | 'cpp' | 'rust')[]>(() => {
    if (coding?.languages && coding.languages.length > 0) {
      return Array.from(new Set(coding.languages));
    }
    return ['python', 'cpp', 'rust'];
  }, [coding]);

  const [language, setLanguage] = useState<'python' | 'cpp' | 'rust'>(() => {
    if (initialLanguage && availableLangs.includes(initialLanguage)) return initialLanguage;
    return availableLangs[0] || 'python';
  });

  const [codeByLang, setCodeByLang] = useState<Record<string, string>>(() => ({
    python:
      (initialLanguage === 'python' && initialCode) ||
      coding?.starter?.python ||
      'import sys\n\ndef solve():\n    data = sys.stdin.read().strip()\n    # Write your solution here\n    pass\n\nif __name__ == "__main__":\n    solve()\n',
    rust: (initialLanguage === 'rust' && initialCode) || coding?.starter?.rust || 'fn main() {\n    \n}\n',
    cpp:
      (initialLanguage === 'cpp' && initialCode) ||
      coding?.starter?.cpp ||
      '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    // Write your solution here\n    return 0;\n}\n',
  }));

  const [lspEnabled, setLspEnabled] = useState<boolean>(() => getInitialLspSetting(isExamActive));
  const [fontSize, setFontSize] = useState<number>(getInitialFontSize);
  // Optional 25-min closed-book timed drill (for desktop practice outside full mock exam)
  const [sprintTimerSec, setSprintTimerSec] = useState<number | null>(null);
  const [sprintTimerRunning, setSprintTimerRunning] = useState(false);
  const [diagnostics, setDiagnostics] = useState<LspDiagnostic[]>([]);
  const [checkingLsp, setCheckingLsp] = useState(false);

  const [runningMode, setRunningMode] = useState<'sample' | 'submit' | 'custom' | null>(null);
  const [judgeRes, setJudgeRes] = useState<JudgeRunResponse | null>(null);
  const [judgeError, setJudgeError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showSolution, setShowSolution] = useState(false);

  // Bottom console state
  const [consoleOpen, setConsoleOpen] = useState(true);
  const [consoleTab, setConsoleTab] = useState<'cases' | 'result'>('cases');
  const [consoleHeight, setConsoleHeight] = useState(210);
  const [selectedCaseIdx, setSelectedCaseIdx] = useState<number>(0); // -1 means custom stdin
  const [selectedResultIdx, setSelectedResultIdx] = useState<number>(0);
  const [customInput, setCustomInput] = useState<string>(() => {
    const firstPublic = coding?.test_cases?.find((t) => !t.hidden) || coding?.test_cases?.[0];
    return firstPublic?.input ?? '';
  });

  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const submitFnRef = useRef<() => void>(() => {});
  const dragStateRef = useRef<{ startY: number; startH: number } | null>(null);

  // Tick optional 25-min closed-book sprint timer
  useEffect(() => {
    if (!sprintTimerRunning) return;
    const id = window.setInterval(() => {
      setSprintTimerSec((prev) => (prev === null ? null : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [sprintTimerRunning]);

  // Freeze timer on AC celebration
  useEffect(() => {
    if (judgeRes?.status === 'AC' && sprintTimerRunning) {
      setSprintTimerRunning(false);
    }
  }, [judgeRes, sprintTimerRunning]);

  const toggleClosedBookSprint = () => {
    if (sprintTimerSec === null) {
      setLspEnabled(false);
      setSprintTimerSec(25 * 60);
      setSprintTimerRunning(true);
    } else if (sprintTimerRunning) {
      setSprintTimerRunning(false);
    } else {
      setSprintTimerSec(null);
    }
  };

  const formatSprintTimer = (sec: number): string => {
    const neg = sec < 0;
    const abs = Math.abs(sec);
    const m = Math.floor(abs / 60);
    const s = abs % 60;
    return `${neg ? '-' : ''}${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const currentCode = codeByLang[language] ?? '';

  const publicCases = useMemo(() => {
    const all = coding?.test_cases ?? [];
    const pub = all.filter((tc) => !tc.hidden);
    return pub.length > 0 ? pub : all.slice(0, 2);
  }, [coding]);

  // Reset editor contents when question changes
  useEffect(() => {
    const nextLang =
      initialLanguage && availableLangs.includes(initialLanguage)
        ? initialLanguage
        : availableLangs[0] || 'python';
    setLanguage(nextLang);
    setCodeByLang({
      python:
        (initialLanguage === 'python' && initialCode) ||
        coding?.starter?.python ||
        'import sys\n\ndef solve():\n    pass\n\nif __name__ == "__main__":\n    solve()\n',
      rust: (initialLanguage === 'rust' && initialCode) || coding?.starter?.rust || 'fn main() {\n    \n}\n',
      cpp:
        (initialLanguage === 'cpp' && initialCode) ||
        coding?.starter?.cpp ||
        '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    return 0;\n}\n',
    });
    setJudgeRes(null);
    setJudgeError(null);
    setDiagnostics([]);
    setShowSolution(false);
    setSprintTimerSec(null);
    setSprintTimerRunning(false);
    setConsoleTab('cases');
    setSelectedCaseIdx(0);
    setSelectedResultIdx(0);
    const firstPub = coding?.test_cases?.find((t) => !t.hidden) || coding?.test_cases?.[0];
    setCustomInput(firstPub?.input ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question.id]);

  // Keep global LSP completion flag synced
  useEffect(() => {
    ensureMonacoProvidersRegistered();
    setGlobalLspCompletionEnabled(lspEnabled);
    if (!isExamActive) {
      try {
        localStorage.setItem(LSP_STORAGE_KEY, String(lspEnabled));
      } catch {
        // ignore
      }
    }
  }, [lspEnabled, isExamActive]);

  // Apply Monaco markers whenever diagnostics or LSP toggle changes
  const applyMarkers = useCallback((diags: LspDiagnostic[], enabled: boolean) => {
    const ed = editorRef.current;
    const model = ed?.getModel();
    if (!model) return;
    if (!enabled || diags.length === 0) {
      monaco.editor.setModelMarkers(model, 'practice-lsp', []);
      return;
    }
    const lineCount = model.getLineCount();
    const markers: monaco.editor.IMarkerData[] = diags.map((d) => {
      const startLine = Math.max(1, Math.min(d.line || 1, lineCount));
      const endLine = Math.max(startLine, Math.min(d.end_line || startLine, lineCount));
      const maxStartCol = model.getLineMaxColumn(startLine);
      const maxEndCol = model.getLineMaxColumn(endLine);
      const startCol = Math.max(1, Math.min(d.column || 1, maxStartCol));
      const endCol = Math.max(startCol + 1, Math.min(d.end_column || startCol + 1, maxEndCol));
      return {
        startLineNumber: startLine,
        startColumn: startCol,
        endLineNumber: endLine,
        endColumn: endCol,
        severity:
          d.severity === 'warning'
            ? monaco.MarkerSeverity.Warning
            : monaco.MarkerSeverity.Error,
        message: d.message,
        source: d.source || 'LSP',
      };
    });
    monaco.editor.setModelMarkers(model, 'practice-lsp', markers);
  }, []);

  // Debounced LSP diagnostics check when LSP is ON
  useEffect(() => {
    if (!lspEnabled) {
      setDiagnostics([]);
      setCheckingLsp(false);
      applyMarkers([], false);
      return;
    }
    if (!currentCode.trim()) {
      setDiagnostics([]);
      applyMarkers([], true);
      return;
    }

    let cancelled = false;
    setCheckingLsp(true);
    const timer = setTimeout(() => {
      api
        .getLspDiagnostics({ language, code: currentCode })
        .then((res) => {
          if (cancelled) return;
          const list = res.diagnostics ?? [];
          setDiagnostics(list);
          applyMarkers(list, true);
        })
        .catch(() => {
          if (!cancelled) {
            setDiagnostics([]);
            applyMarkers([], true);
          }
        })
        .finally(() => {
          if (!cancelled) setCheckingLsp(false);
        });
    }, 480);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [lspEnabled, language, currentCode, applyMarkers]);

  const activeSource = useRef({ id: question.id, language, currentCode });
  activeSource.current = { id: question.id, language, currentCode };
  const runCode = useCallback(
    async (mode: 'sample' | 'submit' | 'custom') => {
      if (runningMode) return;
      setRunningMode(mode);
      setJudgeError(null);
      setConsoleOpen(true);
      setConsoleTab('result');

      try {
        const res = await api.runJudge({
          question_id: question.id,
          language,
          code: currentCode,
          include_hidden: mode === 'submit',
          custom_input: mode === 'custom' ? customInput : undefined,
        });
        const active = activeSource.current;
        if (active.id !== question.id || active.language !== language || active.currentCode !== currentCode) return;
        setJudgeRes(res);
        // Select first failed testcase automatically if any, else index 0
        const firstFail = res.results.findIndex((r) => !r.passed);
        setSelectedResultIdx(firstFail >= 0 ? firstFail : 0);
        if (mode !== 'custom') {
          onJudgeResult?.(res, language, currentCode, mode === 'submit');
        }
      } catch (err) {
        setJudgeError(err instanceof Error ? err.message : '判题服务调用失败');
      } finally {
        setRunningMode(null);
      }
    },
    [runningMode, question.id, language, currentCode, customInput, onJudgeResult]
  );

  // Keep Ctrl+Enter ref fresh
  useEffect(() => {
    submitFnRef.current = () => {
      void runCode('submit');
    };
  }, [runCode]);

  const handleEditorMount: OnMount = (editor) => {
    editorRef.current = editor;
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      submitFnRef.current();
    });
    if (lspEnabled && diagnostics.length > 0) {
      applyMarkers(diagnostics, true);
    }
  };

  const handleCodeUpdate = (val: string | undefined) => {
    const next = val ?? '';
    setCodeByLang((prev) => ({ ...prev, [language]: next }));
    onCodeChange?.(language, next);
  };

  const handleLanguageSwitch = (nextLang: 'python' | 'cpp' | 'rust') => {
    setLanguage(nextLang);
    onCodeChange?.(nextLang, codeByLang[nextLang] ?? '');
  };

  const handleReset = () => {
    const starter = coding?.starter?.[language] ?? '';
    setCodeByLang((prev) => ({ ...prev, [language]: starter }));
    onCodeChange?.(language, starter);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  const adjustFontSize = (delta: number) => {
    setFontSize((prev) => {
      const next = Math.max(12, Math.min(20, prev + delta));
      try {
        localStorage.setItem(FONT_STORAGE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const jumpToFirstDiagnostic = () => {
    if (!diagnostics.length || !editorRef.current) return;
    const d = diagnostics[0];
    editorRef.current.revealLineInCenter(d.line);
    editorRef.current.setPosition({ lineNumber: d.line, column: d.column });
    editorRef.current.focus();
  };

  // Drag-resize bottom console
  const startConsoleResize = (e: React.MouseEvent) => {
    e.preventDefault();
    dragStateRef.current = { startY: e.clientY, startH: consoleHeight };
    const onMove = (ev: MouseEvent) => {
      if (!dragStateRef.current) return;
      const dy = dragStateRef.current.startY - ev.clientY;
      setConsoleHeight(Math.max(120, Math.min(420, dragStateRef.current.startH + dy)));
    };
    const onUp = () => {
      dragStateRef.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warnCount = diagnostics.filter((d) => d.severity === 'warning').length;

  const editorOptions = useMemo<monaco.editor.IStandaloneEditorConstructionOptions>(
    () => ({
      fontSize,
      fontFamily: "'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, monospace",
      fontLigatures: true,
      tabSize: 4,
      insertSpaces: true,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      automaticLayout: true,
      padding: { top: 12, bottom: 12 },
      lineNumbersMinChars: 3,
      renderLineHighlight: 'all',
      bracketPairColorization: { enabled: true },
      smoothScrolling: true,
      cursorBlinking: 'smooth',
      // LSP Toggle behavior!
      quickSuggestions: lspEnabled ? { other: true, comments: false, strings: true } : false,
      suggestOnTriggerCharacters: lspEnabled,
      parameterHints: { enabled: lspEnabled },
      hover: { enabled: lspEnabled ? 'on' : 'off' },
      wordBasedSuggestions: lspEnabled ? 'currentDocument' : 'off',
      snippetSuggestions: lspEnabled ? 'inline' : 'none',
      acceptSuggestionOnEnter: lspEnabled ? 'on' : 'off',
      inlineSuggest: { enabled: lspEnabled },
    }),
    [fontSize, lspEnabled]
  );

  const verdictColor = (status?: string) => {
    switch (status) {
      case 'AC':
        return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35';
      case 'WA':
        return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35';
      case 'RE':
        return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35';
      case 'TLE':
        return 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/35';
      case 'CE':
        return 'bg-rose-500/20 text-rose-700 dark:text-rose-200 border-rose-500/45';
      default:
        return 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30';
    }
  };

  const activeResult = judgeRes?.results?.[selectedResultIdx];

  return (
    <div
      className={`flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d1424] overflow-hidden shadow-sm ${heightClass}`}
    >
      {/* Top IDE Toolbar */}
      <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/80 flex flex-wrap items-center gap-2 shrink-0">
        {/* Language Switcher */}
        <div className="inline-flex rounded-lg bg-slate-200/70 dark:bg-slate-800 p-0.5">
          {availableLangs.map((lang) => (
            <button
              key={lang}
              type="button"
              onClick={() => handleLanguageSwitch(lang)}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                language === lang
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {languageLabel[lang]}
            </button>
          ))}
        </div>

        {/* LSP ON/OFF Toggle */}
        <button
          type="button"
          onClick={() => setLspEnabled((v) => !v)}
          title={
            lspEnabled
              ? 'LSP 已开启：实时语法/静态检查 + 代码补全（点击切换闭卷模式）'
              : '闭卷模式：已关闭补全与红线提示（模拟真实机考环境）'
          }
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
            lspEnabled
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/20'
              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35 hover:bg-amber-500/20'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              lspEnabled ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]' : 'bg-amber-400'
            }`}
          />
          {lspEnabled ? 'LSP: ON' : 'LSP: OFF (闭卷)'}
        </button>

        {/* Closed-Book 25-Min Coding Sprint Timer (Practice Mode Only) */}
        {!isExamActive && (
          <button
            type="button"
            onClick={toggleClosedBookSprint}
            title={
              sprintTimerSec === null
                ? '关闭 LSP 并启动 25 分钟闭卷练习'
                : sprintTimerRunning
                  ? '点击暂停计时'
                  : '点击清除计时器'
            }
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer tabular-nums ${
              sprintTimerSec === null
                ? 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-amber-500/40'
                : sprintTimerSec < 0
                  ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/40 animate-pulse'
                  : sprintTimerSec < 300
                    ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/40'
                    : judgeRes?.status === 'AC'
                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                      : 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/35'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            {sprintTimerSec === null
              ? '闭卷 25:00'
              : judgeRes?.status === 'AC'
                ? `AC · 剩 ${formatSprintTimer(sprintTimerSec)}`
                : `${sprintTimerRunning ? '计时中' : '已暂停'} ${formatSprintTimer(sprintTimerSec)}`}
          </button>
        )}

        {/* Live Diagnostics Badge when LSP is ON */}
        {lspEnabled && (
          <button
            type="button"
            onClick={jumpToFirstDiagnostic}
            disabled={diagnostics.length === 0}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
              diagnostics.length > 0
                ? 'cursor-pointer hover:brightness-110 ' +
                  (errorCount > 0
                    ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/30'
                    : 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30')
                : 'text-slate-500 dark:text-slate-400'
            }`}
            title={
              diagnostics.length > 0
                ? diagnostics.map((d) => `L${d.line}: ${d.message}`).join('\n')
                : '语法与静态检查通过'
            }
          >
            {checkingLsp ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin text-sky-400" />
                <span>检查中</span>
              </>
            ) : errorCount > 0 ? (
              <>
                <AlertCircle className="w-3.5 h-3.5" />
                <span>
                  {errorCount} 错误{warnCount > 0 ? ` · ${warnCount} 警告` : ''}
                </span>
              </>
            ) : warnCount > 0 ? (
              <>
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>{warnCount} 警告</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                <span className="hidden sm:inline">0 错误</span>
              </>
            )}
          </button>
        )}

        {/* Right Controls */}
        <div className="ml-auto flex items-center gap-1.5">
          {/* Font size controls */}
          <div className="hidden sm:inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden text-[11px]">
            <button
              type="button"
              onClick={() => adjustFontSize(-1)}
              className="px-1.5 py-1 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              title="缩小字体"
            >
              A-
            </button>
            <span className="px-1.5 py-1 text-slate-600 dark:text-slate-300 tabular-nums border-x border-slate-200 dark:border-slate-700">
              {fontSize}
            </span>
            <button
              type="button"
              onClick={() => adjustFontSize(1)}
              className="px-1.5 py-1 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              title="放大字体"
            >
              A+
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
            title="复制代码"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={handleReset}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
            title="重置为模板代码"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          {!isExamActive && coding?.solution?.[language] && (
            <button
              type="button"
              onClick={() => setShowSolution((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                showSolution
                  ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/35'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
              }`}
              title="查看参考题解代码"
            >
              {showSolution ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">题解</span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Reference Solution Overlay Bar */}
      {showSolution && coding?.solution?.[language] && !isExamActive && (
        <div className="border-b border-violet-500/30 bg-slate-950 text-slate-100 max-h-56 overflow-y-auto shrink-0">
          <div className="px-3 py-1.5 bg-violet-950/60 border-b border-violet-500/20 flex items-center justify-between text-xs">
            <span className="font-semibold text-violet-300">
              参考答案（{languageLabel[language]}）
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  handleCodeUpdate(coding.solution[language]);
                  setShowSolution(false);
                }}
                className="px-2 py-0.5 rounded bg-violet-500/25 text-violet-200 hover:bg-violet-500/40 cursor-pointer"
              >
                填入编辑器
              </button>
              <button
                type="button"
                onClick={() => setShowSolution(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                收起
              </button>
            </div>
          </div>
          <pre className="p-3 text-xs font-mono leading-relaxed overflow-x-auto">
            <code>{coding.solution[language]}</code>
          </pre>
        </div>
      )}

      {/* Middle Monaco Editor */}
      <div className="flex-1 min-h-[220px] relative">
        <Editor
          language={language}
          theme={theme === 'dark' ? 'vs-dark' : 'vs'}
          value={currentCode}
          onChange={handleCodeUpdate}
          onMount={handleEditorMount}
          options={editorOptions}
          loading={
            <div className="h-full flex items-center justify-center gap-2 text-slate-400 text-sm">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
              <span>初始化代码编辑器...</span>
            </div>
          }
        />
      </div>

      {/* Console Action Bar + Resize Handle */}
      <div
        onMouseDown={consoleOpen ? startConsoleResize : undefined}
        className={`h-1.5 bg-slate-100 dark:bg-slate-800/90 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-center shrink-0 ${
          consoleOpen ? 'cursor-row-resize hover:bg-emerald-500/30' : ''
        }`}
      >
        {consoleOpen && <div className="w-8 h-0.5 rounded-full bg-slate-400/50" />}
      </div>

      {/* Console Header & Run/Submit Buttons */}
      <div className="px-3 py-2 border-t border-slate-200/60 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/90 flex flex-wrap items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setConsoleOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
        >
          <Terminal className="w-3.5 h-3.5 text-emerald-500" />
          控制台
          {consoleOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </button>

        {consoleOpen && (
          <div className="inline-flex rounded-lg bg-slate-200/70 dark:bg-slate-800 p-0.5">
            <button
              type="button"
              onClick={() => setConsoleTab('cases')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                consoleTab === 'cases'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              测试用例
            </button>
            <button
              type="button"
              onClick={() => setConsoleTab('result')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${
                consoleTab === 'result'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              运行结果
              {judgeRes && (
                <span
                  className={`px-1.5 py-0 rounded text-[10px] font-bold ${
                    judgeRes.status === 'AC'
                      ? 'bg-emerald-500/20 text-emerald-500'
                      : 'bg-rose-500/20 text-rose-400'
                  }`}
                >
                  {judgeRes.status}
                </span>
              )}
            </button>
          </div>
        )}

        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            disabled={runningMode !== null}
            onClick={() => runCode('sample')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-200/90 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-300/80 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {runningMode === 'sample' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5 text-sky-500" />
            )}
            运行样例
          </button>

          <button
            type="button"
            disabled={runningMode !== null}
            onClick={() => runCode('submit')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-50 shadow-sm shadow-emerald-500/20 transition-all cursor-pointer"
            title="快捷键 Ctrl+Enter / Cmd+Enter"
          >
            {runningMode === 'submit' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            提交判题
            <span className="hidden xl:inline text-[10px] opacity-75 font-mono">⌘↵</span>
          </button>
        </div>
      </div>

      {/* Collapsible Console Body */}
      {consoleOpen && (
        <div
          style={{ height: `${consoleHeight}px` }}
          className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1120] overflow-y-auto p-3 text-xs shrink-0"
        >
          {consoleTab === 'cases' ? (
            <div className="space-y-3">
              {/* Case Selector Pills */}
              <div className="flex flex-wrap items-center gap-1.5">
                {publicCases.map((tc, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setSelectedCaseIdx(i)}
                    className={`px-2.5 py-1 rounded-lg font-medium border transition-colors cursor-pointer ${
                      selectedCaseIdx === i
                        ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/40'
                        : 'bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    样例 {i + 1}
                    {tc.note ? ` · ${tc.note}` : ''}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setSelectedCaseIdx(-1)}
                  className={`px-2.5 py-1 rounded-lg font-medium border transition-colors cursor-pointer ${
                    selectedCaseIdx === -1
                      ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/40'
                      : 'bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  自定义输入
                </button>
              </div>

              {selectedCaseIdx === -1 ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400 font-medium">
                      自定义 Stdin 输入
                    </span>
                    <button
                      type="button"
                      disabled={runningMode !== null}
                      onClick={() => runCode('custom')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-500/35 hover:bg-violet-500/25 font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {runningMode === 'custom' ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Play className="w-3 h-3" />
                      )}
                      运行自定义输入
                    </button>
                  </div>
                  <textarea
                    value={customInput}
                    onChange={(e) => setCustomInput(e.target.value)}
                    rows={4}
                    placeholder="输入自定义标准输入 (stdin)..."
                    className="w-full rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-2.5 font-mono text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-500/40"
                  />
                </div>
              ) : publicCases[selectedCaseIdx] ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      标准输入 (stdin)
                    </div>
                    <pre className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-all">
                      {publicCases[selectedCaseIdx].input || '(空)'}
                    </pre>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      预期输出 (stdout)
                    </div>
                    <pre className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-emerald-700 dark:text-emerald-300 whitespace-pre-wrap break-all">
                      {publicCases[selectedCaseIdx].expected || '(空)'}
                    </pre>
                  </div>
                </div>
              ) : (
                <div className="text-slate-400">暂无公开样例</div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {runningMode && (
                <div className="py-8 flex items-center justify-center gap-2.5 text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
                  <span>
                    {runningMode === 'submit'
                      ? '正在编译并执行全部测试用例...'
                      : '正在运行样例测试...'}
                  </span>
                </div>
              )}

              {!runningMode && judgeError && (
                <div className="p-3 rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-600 dark:text-rose-300 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{judgeError}</span>
                </div>
              )}

              {!runningMode && !judgeError && !judgeRes && (
                <div className="py-8 text-center text-slate-400">
                  点击「运行样例」或按 <kbd className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono text-[11px]">Ctrl+Enter</kbd> 提交判题查看结果
                </div>
              )}

              {!runningMode && judgeRes && (
                <>
                  {/* Overall Verdict Strip */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-bold border ${verdictColor(
                        judgeRes.status
                      )}`}
                    >
                      {judgeRes.status === 'AC' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5" />
                      )}
                      {judgeRes.status}
                    </span>
                    <span className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                      通过 {judgeRes.passed_count} / {judgeRes.total_count}
                    </span>
                    <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 tabular-nums">
                      <Clock className="w-3 h-3" />
                      {judgeRes.total_runtime_ms} ms
                    </span>
                    {judgeRes.status === 'AC' && !isExamActive && (
                      <span className="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 text-[11px] font-medium">
                        <Sparkles className="w-3 h-3" />
                        全部通过
                      </span>
                    )}
                  </div>

                  {/* Compile Error Details */}
                  {judgeRes.compile_error && (
                    <div className="p-3 rounded-xl bg-rose-950/80 border border-rose-500/40 text-rose-200 font-mono whitespace-pre-wrap break-all">
                      {judgeRes.compile_error}
                    </div>
                  )}

                  {/* Per-Case Tabs */}
                  {judgeRes.results.length > 0 && (
                    <>
                      <div className="flex flex-wrap gap-1.5">
                        {judgeRes.results.map((r, idx) => (
                          <button
                            key={r.index}
                            type="button"
                            onClick={() => setSelectedResultIdx(idx)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium border transition-colors cursor-pointer ${
                              selectedResultIdx === idx
                                ? 'ring-2 ring-sky-500/40 ' + verdictColor(r.status)
                                : 'bg-slate-100 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                r.passed ? 'bg-emerald-400' : 'bg-rose-400'
                              }`}
                            />
                            {r.hidden ? `隐藏 ${r.index + 1}` : r.note || `Case ${r.index + 1}`}
                            <span className="opacity-70 text-[10px] tabular-nums">
                              {r.runtime_ms}ms
                            </span>
                          </button>
                        ))}
                      </div>

                      {activeResult && (
                        <div className="space-y-2">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <div>
                              <div className="text-[11px] font-semibold text-slate-500 mb-1">
                                输入 (stdin)
                              </div>
                              <pre className="p-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono whitespace-pre-wrap break-all max-h-28 overflow-y-auto">
                                {activeResult.input || '(空)'}
                              </pre>
                            </div>
                            <div>
                              <div className="text-[11px] font-semibold text-slate-500 mb-1">
                                预期输出
                              </div>
                              <pre className="p-2 rounded-lg bg-emerald-500/[0.06] border border-emerald-500/25 font-mono text-emerald-700 dark:text-emerald-300 whitespace-pre-wrap break-all max-h-28 overflow-y-auto">
                                {activeResult.expected || '(自定义运行无预期)'}
                              </pre>
                            </div>
                            <div>
                              <div className="text-[11px] font-semibold text-slate-500 mb-1">
                                实际输出
                              </div>
                              <pre
                                className={`p-2 rounded-lg font-mono whitespace-pre-wrap break-all max-h-28 overflow-y-auto border ${
                                  activeResult.passed
                                    ? 'bg-emerald-500/[0.06] border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-rose-500/[0.08] border-rose-500/35 text-rose-700 dark:text-rose-300'
                                }`}
                              >
                                {activeResult.actual || '(无输出)'}
                              </pre>
                            </div>
                          </div>

                          {activeResult.stderr && (
                            <div>
                              <div className="text-[11px] font-semibold text-amber-500 mb-1">
                                stderr 输出
                              </div>
                              <pre className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 font-mono whitespace-pre-wrap break-all max-h-24 overflow-y-auto">
                                {activeResult.stderr}
                              </pre>
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
