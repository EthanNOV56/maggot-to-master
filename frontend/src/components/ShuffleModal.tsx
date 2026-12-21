import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Flame,
  Loader2,
  Rocket,
  Settings2,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../api';
import type {
  ExamSessionDetail,
  ModuleStats,
  ShuffleConfig,
  ShufflePreset,
  TrackInfo,
} from '../types';

const DEFAULT_PRESETS: ShufflePreset[] = [
  {
    id: 'mixed',
    title: '综合练习',
    description: '3 道单选、2 道多选和 1 道简答',
    duration_minutes: 15,
    config: {
      preset_id: 'mixed',
      title: '综合练习',
      tracks: [],
      modules: [],
      counts: { single_choice: 3, multi_choice: 2, short_answer: 1, coding: 0 },
      duration_minutes: 15,
      shuffle_options: true,
      prefer_wrong_or_unseen: true,
      wrong_only: false,
      seed: null,
    },
  },
];

interface ShuffleBuilderPanelProps {
  presets?: ShufflePreset[];
  tracks: TrackInfo[];
  modules: ModuleStats[];
  initialPresetId?: string;
  onExamStarted: (session: ExamSessionDetail) => void;
  onError?: (msg: string) => void;
  compact?: boolean;
}

export function ShuffleBuilderPanel({
  presets,
  tracks,
  modules,
  initialPresetId = 'mixed',
  onExamStarted,
  onError,
  compact = false,
}: ShuffleBuilderPanelProps) {
  const effectivePresets = presets && presets.length > 0 ? presets : DEFAULT_PRESETS;

  const findPreset = (id: string) =>
    effectivePresets.find((p) => p.id === id) || effectivePresets[0];

  const [selectedPresetId, setSelectedPresetId] = useState(initialPresetId);
  const [customExpanded, setCustomExpanded] = useState(initialPresetId === 'custom');
  const [config, setConfig] = useState<ShuffleConfig>(() => ({
    ...findPreset(initialPresetId).config,
    counts: { ...findPreset(initialPresetId).config.counts },
    tracks: [...(findPreset(initialPresetId).config.tracks || [])],
    modules: [...(findPreset(initialPresetId).config.modules || [])],
  }));
  const [seedText, setSeedText] = useState('');
  const [starting, setStarting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    const p = findPreset(initialPresetId);
    setSelectedPresetId(p.id);
    setConfig({
      ...p.config,
      preset_id: p.id,
      title: p.config.title || p.title,
      counts: { ...p.config.counts },
      tracks: [...(p.config.tracks || [])],
      modules: [...(p.config.modules || [])],
    });
    setCustomExpanded(p.id === 'custom');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPresetId, presets]);

  const applyPreset = (preset: ShufflePreset) => {
    setSelectedPresetId(preset.id);
    setLocalError(null);
    setConfig({
      ...preset.config,
      preset_id: preset.id,
      title: preset.config.title || preset.title,
      counts: { ...preset.config.counts },
      tracks: [...(preset.config.tracks || [])],
      modules: [...(preset.config.modules || [])],
    });
    if (preset.id === 'custom') {
      setCustomExpanded(true);
    }
  };

  const toggleArrayItem = (arr: string[] | undefined, id: string): string[] => {
    const list = arr || [];
    return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  };

  const totalQuestions =
    (config.counts.single_choice || 0) +
    (config.counts.multi_choice || 0) +
    (config.counts.short_answer || 0) +
    (config.counts.coding || 0);

  const handleLaunch = async (overridePreset?: ShufflePreset) => {
    if (starting) return;
    setLocalError(null);
    const activeCfg: ShuffleConfig = overridePreset
      ? {
          ...overridePreset.config,
          preset_id: overridePreset.id,
          title: overridePreset.config.title || overridePreset.title,
        }
      : {
          ...config,
          seed: seedText.trim() ? Number.parseInt(seedText.trim(), 10) || null : null,
        };

    const countSum =
      (activeCfg.counts.single_choice || 0) +
      (activeCfg.counts.multi_choice || 0) +
      (activeCfg.counts.short_answer || 0) +
      (activeCfg.counts.coding || 0);

    if (countSum <= 0) {
      setLocalError('请至少选择 1 道题目');
      return;
    }

    setStarting(true);
    try {
      const session = await api.startExam({
        source_type: 'shuffle',
        shuffle_options: activeCfg.shuffle_options,
        shuffle_config: activeCfg,
      });
      onExamStarted(session);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '生成随机试卷失败';
      setLocalError(msg);
      onError?.(msg);
    } finally {
      setStarting(false);
    }
  };

  const presetIcon = (id: string) => {
    switch (id) {
      case 'mixed':
        return <Flame className="w-4 h-4 text-emerald-400" />;
      case 'quick':
        return <Zap className="w-4 h-4 text-sky-400" />;
      case 'wrong_focus':
        return <AlertTriangle className="w-4 h-4 text-rose-400" />;
      default:
        return <SlidersHorizontal className="w-4 h-4 text-violet-400" />;
    }
  };

  return (
    <div
      className={`rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-emerald-500/[0.08] via-sky-500/[0.05] to-violet-500/[0.07] dark:from-emerald-500/[0.11] dark:via-[#111827] dark:to-violet-500/[0.08] ${
        compact ? 'p-4' : 'p-4 sm:p-6'
      } space-y-4`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/35 flex items-center justify-center text-emerald-500">
            <Shuffle className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              一键 Shuffle 智能组卷
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                实时抽题 · 选项洗牌
              </span>
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              按题型和模块组卷，可优先抽取错题或未做题
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setCustomExpanded((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/80 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-500/40 cursor-pointer"
        >
          <Settings2 className="w-3.5 h-3.5" />
          {customExpanded ? '收起高级参数' : '自定义参数'}
        </button>
      </div>

      {/* 4 Preset Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {effectivePresets.map((preset) => {
          const active = selectedPresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset)}
              className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                active
                  ? 'bg-white dark:bg-slate-900/95 border-emerald-500 ring-2 ring-emerald-500/25 shadow-md'
                  : 'bg-white/70 dark:bg-slate-900/60 border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white">
                    {presetIcon(preset.id)}
                    {preset.title}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {preset.description}
                </p>
              </div>
              <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-100 dark:border-slate-800/80">
                <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 tabular-nums">
                  <Clock className="w-3 h-3" />
                  {preset.duration_minutes} 分钟
                </span>
                {active && (
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    已选 ✓
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Expandable Custom Builder */}
      {customExpanded && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/85 p-4 space-y-4">
          {/* Paper Title + Seed */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                试卷名称
              </label>
              <input
                type="text"
                value={config.title || ''}
                onChange={(e) => setConfig({ ...config, title: e.target.value })}
                placeholder="例如：睡前 C++ & OS 突击卷"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                随机种子 Seed（可选）
              </label>
              <input
                type="number"
                value={seedText}
                onChange={(e) => setSeedText(e.target.value)}
                placeholder="留空自动随机"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
            </div>
          </div>

          {/* Track Multi-select */}
          {tracks.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                限定轨道（不选 = 全部轨道）
              </label>
              <div className="flex flex-wrap gap-1.5">
                {tracks.map((t) => {
                  const active = (config.tracks || []).includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        setConfig({ ...config, tracks: toggleArrayItem(config.tracks, t.id) })
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        active
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-semibold'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {t.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Module Multi-select */}
          {modules.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                限定模块（不选 = 全部模块）
              </label>
              <div className="flex flex-wrap gap-1.5">
                {modules.map((m) => {
                  const active = (config.modules || []).includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        setConfig({ ...config, modules: toggleArrayItem(config.modules, m.id) })
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        active
                          ? 'bg-sky-500 text-slate-950 border-sky-400 font-semibold'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {m.short_name}
                      <span className="ml-1 opacity-70 tabular-nums">({m.total_questions})</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Per-type Question Counts */}
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
              各题型题量配置（共 {totalQuestions} 题）
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {(
                [
                  { key: 'single_choice', label: '单选题', max: 50, color: 'text-sky-500' },
                  { key: 'multi_choice', label: '多选题', max: 30, color: 'text-violet-500' },
                  { key: 'short_answer', label: '工程问答', max: 15, color: 'text-amber-500' },
                  { key: 'coding', label: '算法编码', max: 10, color: 'text-emerald-500' },
                ] as const
              ).map(({ key, label, max, color }) => {
                const val = config.counts[key] ?? 0;
                return (
                  <div
                    key={key}
                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col gap-1.5"
                  >
                    <span className={`text-xs font-semibold ${color}`}>{label}</span>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setConfig({
                            ...config,
                            counts: { ...config.counts, [key]: Math.max(0, val - 1) },
                          })
                        }
                        className="w-7 h-7 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold hover:bg-slate-300 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        −
                      </button>
                      <span className="text-base font-bold tabular-nums text-slate-900 dark:text-white">
                        {val}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setConfig({
                            ...config,
                            counts: { ...config.counts, [key]: Math.min(max, val + 1) },
                          })
                        }
                        className="w-7 h-7 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold hover:bg-slate-300 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Duration Slider */}
          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="font-semibold text-slate-600 dark:text-slate-300">考试限时</span>
              <span className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {config.duration_minutes} 分钟
              </span>
            </div>
            <input
              type="range"
              min={10}
              max={150}
              step={5}
              value={config.duration_minutes}
              onChange={(e) =>
                setConfig({ ...config, duration_minutes: Number(e.target.value) })
              }
              className="w-full accent-emerald-500 cursor-pointer"
            />
          </div>

          {/* Strategy Toggles */}
          <div className="flex flex-wrap gap-2">
            {[
              {
                key: 'shuffle_options' as const,
                label: '选项洗牌 (防背 ABCD)',
              },
              {
                key: 'prefer_wrong_or_unseen' as const,
                label: '优先抽错题与未做题',
              },
              {
                key: 'wrong_only' as const,
                label: '仅抽错题本题目',
              },
            ].map((item) => {
              const checked = config[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setConfig({ ...config, [item.key]: !checked })}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                    checked
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                      : 'bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <span
                    className={`w-3.5 h-3.5 rounded-sm flex items-center justify-center border ${
                      checked
                        ? 'bg-emerald-500 border-emerald-500 text-slate-950'
                        : 'border-slate-400'
                    }`}
                  >
                    {checked && '✓'}
                  </span>
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {localError && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-600 dark:text-rose-300 text-xs font-medium">
          {localError}
        </div>
      )}

      {/* Launch Footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
            <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
            共 <strong>{totalQuestions}</strong> 题
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
            {config.counts.single_choice}单 / {config.counts.multi_choice}多 /{' '}
            {config.counts.short_answer}问 / {config.counts.coding}算
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
            {config.duration_minutes} 分钟
          </span>
        </div>

        <button
          type="button"
          disabled={starting}
          onClick={() => handleLaunch()}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl font-bold text-sm bg-emerald-500 text-slate-950 hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-50 shadow-lg shadow-emerald-500/25 transition-all cursor-pointer"
        >
          {starting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Rocket className="w-4 h-4" />
          )}
          🚀 一键 Shuffle 生成开考
        </button>
      </div>
    </div>
  );
}

interface ShuffleModalProps {
  open: boolean;
  onClose: () => void;
  presets?: ShufflePreset[];
  tracks: TrackInfo[];
  modules: ModuleStats[];
  initialPresetId?: string;
  onExamStarted: (session: ExamSessionDetail) => void;
}

export function ShuffleModal({
  open,
  onClose,
  presets,
  tracks,
  modules,
  initialPresetId = 'mixed',
  onExamStarted,
}: ShuffleModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs" onClick={onClose} />
      <div className="relative z-10 w-full sm:max-w-3xl max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#0d1424] border border-slate-200 dark:border-slate-800 shadow-2xl p-4 sm:p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between mb-3">
          <span className="text-sm font-bold text-slate-900 dark:text-white">
            快速 Shuffle 组卷
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <ShuffleBuilderPanel
          presets={presets}
          tracks={tracks}
          modules={modules}
          initialPresetId={initialPresetId}
          compact
          onExamStarted={(sess) => {
            onClose();
            onExamStarted(sess);
          }}
        />
      </div>
    </div>
  );
}
