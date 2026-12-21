import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileCode2,
  FolderSync,
  Loader2,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../api';
import type { AdminImportResponse, AdminReloadResponse } from '../types';

interface ImportModalProps {
  open: boolean;
  onClose: () => void;
  onDataReloaded: () => void;
}

const SAMPLE_BANK_YAML = `module: python
version: 1
questions:
  - id: custom_list_copy
    type: single_choice
    module: python
    tracks: [code]
    chapter: py_object_model
    title: 列表浅拷贝
    prompt: "执行 a = [[1]]、b = a.copy()、b[0].append(2) 后，a 的值是什么？"
    options:
      - {key: A, text: '[[1]]'}
      - {key: B, text: '[[1, 2]]'}
    answer: [B]
    explanation: 浅拷贝只复制了外层列表，两个列表仍然引用同一个内层列表。
    guide_refs: ["python#对象与作用域"]
`;

export function ImportModal({ open, onClose, onDataReloaded }: ImportModalProps) {
  const [tab, setTab] = useState<'import' | 'reload'>('import');
  const [kind, setKind] = useState<'bank' | 'guide' | 'exam'>('bank');
  const [filename, setFilename] = useState('custom_extra.yaml');
  const [content, setContent] = useState('');
  const [importing, setImporting] = useState(false);
  const [importRes, setImportRes] = useState<AdminImportResponse | null>(null);
  const [importErr, setImportErr] = useState<string | null>(null);

  const [reloading, setReloading] = useState(false);
  const [reloadRes, setReloadRes] = useState<AdminReloadResponse | null>(null);
  const [reloadErr, setReloadErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleKindChange = (next: 'bank' | 'guide' | 'exam') => {
    setKind(next);
    setImportErr(null);
    setImportRes(null);
    if (next === 'guide' && filename.endsWith('.yaml')) {
      setFilename('custom_notes.md');
    } else if (next !== 'guide' && filename.endsWith('.md')) {
      setFilename(next === 'bank' ? 'custom_extra.yaml' : 'custom_exam.yaml');
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFilename(file.name);
    if (file.name.endsWith('.md')) {
      setKind('guide');
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setContent(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleImportSubmit = async () => {
    if (!filename.trim() || !content.trim()) {
      setImportErr('请填写文件名并粘贴内容');
      return;
    }
    setImporting(true);
    setImportErr(null);
    setImportRes(null);
    try {
      const res = await api.importContent({
        kind,
        filename: filename.trim(),
        content,
      });
      setImportRes(res);
      onDataReloaded();
    } catch (err) {
      setImportErr(err instanceof Error ? err.message : '导入校验失败');
    } finally {
      setImporting(false);
    }
  };

  const handleReload = async () => {
    setReloading(true);
    setReloadErr(null);
    setReloadRes(null);
    try {
      const res = await api.reloadContent();
      setReloadRes(res);
      onDataReloaded();
    } catch (err) {
      setReloadErr(err instanceof Error ? err.message : '热重载失败');
    } finally {
      setReloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs" onClick={onClose} />
      <div className="relative z-10 w-full sm:max-w-2xl max-h-[90dvh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#0d1424] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-900/70">
          <div className="flex items-center gap-2">
            <FolderSync className="w-5 h-5 text-emerald-500" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              题库扩充 & 热重载管理
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 flex gap-2 border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setTab('import')}
            className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
              tab === 'import'
                ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            导入题库 / 讲义 / 试卷
          </button>
          <button
            type="button"
            onClick={() => setTab('reload')}
            className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
              tab === 'reload'
                ? 'border-sky-500 text-sky-600 dark:text-sky-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            热重载本地文件
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] space-y-4">
          {tab === 'import' ? (
            <>
              {/* Kind selector */}
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'bank', label: '题库 YAML', dir: 'content/banks/' },
                    { id: 'guide', label: '讲义 Markdown', dir: 'content/guides/' },
                    { id: 'exam', label: '试卷蓝图 YAML', dir: 'content/exams/' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleKindChange(item.id)}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      kind === item.id
                        ? 'bg-emerald-500/12 border-emerald-500/50 text-emerald-700 dark:text-emerald-300'
                        : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <div className="text-xs font-bold">{item.label}</div>
                    <div className="text-[10px] font-mono opacity-75 mt-0.5">{item.dir}</div>
                  </button>
                ))}
              </div>

              {/* Filename + Local File Picker */}
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-[200px]">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    目标文件名
                  </label>
                  <input
                    type="text"
                    value={filename}
                    onChange={(e) => setFilename(e.target.value)}
                    placeholder={kind === 'guide' ? 'my_guide.md' : 'custom_extra.yaml'}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                  />
                </div>
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer">
                  <FileCode2 className="w-3.5 h-3.5" />
                  选择本地文件
                  <input
                    type="file"
                    accept=".yaml,.yml,.md,.txt"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
                {kind === 'bank' && (
                  <button
                    type="button"
                    onClick={() => setContent(SAMPLE_BANK_YAML)}
                    className="px-3 py-2 rounded-xl text-xs font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-500/10 cursor-pointer"
                  >
                    填入示例模板
                  </button>
                )}
              </div>

              {/* Content Textarea */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  文件内容（校验通过后写入新文件，请使用未占用的文件名）
                </label>
                <textarea
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  rows={11}
                  placeholder={
                    kind === 'guide'
                      ? '粘贴带 YAML Frontmatter 的 Markdown 讲义内容...'
                      : '粘贴与 content 目录示例格式相同的 YAML 内容...'
                  }
                  className="w-full rounded-xl bg-slate-950 text-slate-100 border border-slate-700 p-3 font-mono text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
              </div>

              {importErr && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-600 dark:text-rose-300 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="whitespace-pre-wrap">{importErr}</span>
                </div>
              )}

              {importRes && (
                <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-xs flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">导入成功并已热重载！</div>
                    <div className="opacity-85 mt-0.5 font-mono">{importRes.path}</div>
                    {importRes.summary && <div className="mt-0.5">{importRes.summary}</div>}
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={importing}
                onClick={handleImportSubmit}
                className="w-full py-2.5 rounded-xl font-bold text-sm bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors cursor-pointer flex items-center justify-center gap-2"
              >
                {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                校验并写入题库
              </button>
            </>
          ) : (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                在本地编辑器直接修改 <code className="text-emerald-500">content/banks/*.yaml</code>、
                <code className="text-sky-500">content/guides/*.md</code> 或{' '}
                <code className="text-violet-500">content/exams/*.yaml</code> 后，点击下方按钮即可无需重启服务即时热重载全部内容。
              </div>

              <button
                type="button"
                disabled={reloading}
                onClick={handleReload}
                className="w-full py-3 rounded-xl font-bold text-sm bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-50 transition-colors cursor-pointer flex items-center justify-center gap-2"
              >
                {reloading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
                热重载本地文件
              </button>

              {reloadErr && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-600 dark:text-rose-300 text-xs">
                  {reloadErr}
                </div>
              )}

              {reloadRes && (
                <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-3">
                  <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-bold text-sm">
                    <CheckCircle2 className="w-4 h-4" />
                    热重载完成
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="p-2.5 rounded-lg bg-white/80 dark:bg-slate-900/80">
                      <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                        {reloadRes.questions}
                      </div>
                      <div className="text-[11px] text-slate-500">总题量</div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white/80 dark:bg-slate-900/80">
                      <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                        {reloadRes.guides}
                      </div>
                      <div className="text-[11px] text-slate-500">知识点讲义</div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white/80 dark:bg-slate-900/80">
                      <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                        {reloadRes.blueprints}
                      </div>
                      <div className="text-[11px] text-slate-500">固定模拟卷</div>
                    </div>
                  </div>
                  {reloadRes.warnings && reloadRes.warnings.length > 0 && (
                    <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs space-y-1">
                      <div className="font-bold">加载警告 ({reloadRes.warnings.length})：</div>
                      {reloadRes.warnings.map((w, i) => (
                        <div key={i} className="font-mono text-[11px]">
                          • {w}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
