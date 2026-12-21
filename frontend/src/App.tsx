import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  ClipboardCheck,
  Flame,
  FolderSync,
  Moon,
  Sun,
  Target,
} from 'lucide-react';
import { api } from './api';
import type {
  BlueprintsResponse,
  DrillFilterParams,
  ExamSessionDetail,
  OverviewResponse,
  TabKey,
} from './types';
import { GuideDrawer } from './components/GuideDrawer';
import { ImportModal } from './components/ImportModal';
import { ShuffleModal } from './components/ShuffleModal';
import { ToastStack, type ToastItem } from './components/Toast';
import { DashboardView } from './views/DashboardView';
import { DrillView } from './views/DrillView';
import { GuidesView } from './views/GuidesView';
import { MockExamView } from './views/MockExamView';
import { WrongBookView } from './views/WrongBookView';

const THEME_STORAGE_KEY = 'practice_theme';

function getInitialTheme(): 'dark' | 'light' {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light') return 'light';
  } catch {
    // ignore
  }
  return 'dark';
}

export function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(getInitialTheme);
  const [activeTab, setActiveTab] = useState<TabKey>('dashboard');

  // Shared overview & blueprints metadata
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [blueprints, setBlueprints] = useState<BlueprintsResponse | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  // Drill navigation state
  const [drillFilters, setDrillFilters] = useState<DrillFilterParams>({});
  const [drillFilterVersion, setDrillFilterVersion] = useState(0);

  // Guides navigation state
  const [guideInitialModule, setGuideInitialModule] = useState<string>('');
  const [guideInitialId, setGuideInitialId] = useState<string | null>(null);
  const [guideNavVersion, setGuideNavVersion] = useState(0);

  // Active exam session state (shared so Dashboard/WrongBook can jump straight into exam)
  const [activeExamSession, setActiveExamSession] = useState<ExamSessionDetail | null>(null);

  // Overlays: GuideDrawer, ShuffleModal, ImportModal
  const [drawerGuide, setDrawerGuide] = useState<{
    id: string;
    anchor?: string | null;
  } | null>(null);
  const [shuffleModal, setShuffleModal] = useState<{
    open: boolean;
    presetId?: string;
  }>({ open: false });
  const [importModalOpen, setImportModalOpen] = useState(false);

  // Toast queue
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdRef = useRef(1);

  const pushToast = useCallback(
    (
      message: string,
      tone: 'success' | 'info' | 'error' = 'info',
      action?: { label: string; onClick: () => void }
    ) => {
      const id = toastIdRef.current++;
      setToasts((prev) => [
        ...prev.slice(-2),
        {
          id,
          message,
          tone,
          actionLabel: action?.label,
          onAction: action?.onClick,
        },
      ]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, action ? 5500 : 3200);
    },
    []
  );

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Apply Dark/Light theme cleanly to <html> + theme-color meta
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#090d16' : '#f8fafc');
    }
  }, [theme]);

  const fetchOverview = useCallback(async () => {
    try {
      const data = await api.getOverview();
      setOverview(data);
    } catch {
      // keep existing overview if transient
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  const fetchBlueprints = useCallback(async () => {
    try {
      const bp = await api.getExamBlueprints();
      setBlueprints(bp);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void fetchOverview();
    void fetchBlueprints();
  }, [fetchOverview, fetchBlueprints, reloadTick]);

  // Refresh overview KPIs when returning to dashboard
  useEffect(() => {
    if (activeTab === 'dashboard') {
      void fetchOverview();
    }
  }, [activeTab, fetchOverview]);

  // Cross-view navigation handlers
  const handleStartDrill = useCallback((filters: DrillFilterParams) => {
    setDrillFilters(filters);
    setDrillFilterVersion((v) => v + 1);
    setActiveTab('drill');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleOpenGuides = useCallback((moduleId: string, guideId?: string | null) => {
    setGuideInitialModule(moduleId);
    setGuideInitialId(guideId ?? null);
    setGuideNavVersion((v) => v + 1);
    setActiveTab('guides');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleExamStarted = useCallback((session: ExamSessionDetail) => {
    setActiveExamSession(session);
    setActiveTab('exams');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleResumeExam = useCallback(
    async (sessionId: string) => {
      try {
        const detail = await api.getExamSession(sessionId);
        setActiveExamSession(detail);
        setActiveTab('exams');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '恢复模拟考失败', 'error');
      }
    },
    [pushToast]
  );

  const handleDataReloaded = useCallback(() => {
    setReloadTick((t) => t + 1);
    setDrillFilterVersion((v) => v + 1);
    setGuideNavVersion((v) => v + 1);
  }, []);

  const wrongCount = overview?.stats.wrong_book_count ?? 0;
  const hasRunningExam =
    activeExamSession?.status === 'in_progress' ||
    (overview?.active_sessions?.length ?? 0) > 0;

  const navItems: {
    key: TabKey;
    label: string;
    shortLabel: string;
    icon: typeof Flame;
    badge?: number;
    pulse?: boolean;
  }[] = [
    { key: 'dashboard', label: '学习总览', shortLabel: '总览', icon: Flame },
    { key: 'drill', label: '专项刷题', shortLabel: '刷题', icon: Target },
    { key: 'exams', label: '模拟考场', shortLabel: '模考', icon: ClipboardCheck, pulse: hasRunningExam },
    { key: 'wrong', label: '错题本', shortLabel: '错题', icon: AlertCircle, badge: wrongCount },
    { key: 'guides', label: '主题讲义', shortLabel: '讲义', icon: BookOpen },
  ];

  const tracks = overview?.tracks ?? [];
  const modules = overview?.modules ?? [];

  return (
    <div className="min-h-dvh bg-slate-50 dark:bg-[#090d16] text-slate-900 dark:text-slate-100 flex flex-col md:flex-row">
      {/* Desktop Left Sidebar (>= 768px) */}
      <aside className="hidden md:flex md:flex-col md:w-60 lg:w-64 md:fixed md:inset-y-0 md:left-0 z-30 border-r border-slate-200 dark:border-slate-800/90 bg-white/95 dark:bg-[#0c1220]/95 backdrop-blur-xl">
        {/* Brand */}
        <div className="px-5 py-5 border-b border-slate-200/80 dark:border-slate-800/80">
          <div className="flex items-center gap-3">
            <img
              src="/icon.svg"
              alt=""
              className="w-9 h-9 rounded-xl shadow-md shadow-emerald-500/15"
            />
            <div className="min-w-0">
              <div className="font-extrabold text-sm tracking-tight text-slate-900 dark:text-white truncate">
                Maggot to Master
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                {modules.length} 个模块 · {overview?.stats.total_questions ?? 0} 道题
              </div>
            </div>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setActiveTab(item.key);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="flex-1 text-left">{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-500 text-white tabular-nums">
                    {item.badge}
                  </span>
                )}
                {item.pulse && (
                  <span
                    className="w-2 h-2 rounded-full bg-amber-400 animate-pulse"
                    title="有进行中的模拟考"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Utility Actions */}
        <div className="p-3 border-t border-slate-200/80 dark:border-slate-800/80 space-y-1.5">
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
          >
            <FolderSync className="w-4 h-4 text-sky-500" />
            <span>题库导入 & 热重载</span>
          </button>

          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-4 h-4 text-amber-400" />
                <span>切换亮色主题</span>
              </>
            ) : (
              <>
                <Moon className="w-4 h-4 text-violet-500" />
                <span>切换暗黑主题</span>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Mobile Compact Header (< 768px) */}
      <header className="md:hidden sticky top-0 z-30 px-4 py-2.5 pt-[calc(0.625rem+env(safe-area-inset-top))] bg-white/90 dark:bg-[#090d16]/90 backdrop-blur-xl border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <img src="/icon.svg" alt="" className="w-7 h-7 rounded-lg" />
          <span className="font-extrabold text-sm tracking-tight text-slate-900 dark:text-white">
            Maggot to Master
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="题库导入与热重载"
          >
            <FolderSync className="w-4 h-4 text-sky-500" />
          </button>
          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="切换明暗主题"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-violet-500" />
            )}
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 md:pl-60 lg:pl-64 min-w-0">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-5 lg:px-7 py-4 sm:py-6 pb-24 md:pb-10">
          {activeTab === 'dashboard' && (
            <DashboardView
              overview={overview}
              loading={overviewLoading}
              onStartDrill={handleStartDrill}
              onOpenGuidesModule={(modId) => handleOpenGuides(modId, null)}
              onOpenWrongBook={() => setActiveTab('wrong')}
              onOpenShuffleModal={(presetId) => setShuffleModal({ open: true, presetId })}
              onResumeExam={handleResumeExam}
            />
          )}

          {activeTab === 'drill' && (
            <DrillView
              initialFilters={drillFilters}
              filterVersion={drillFilterVersion}
              tracks={tracks}
              modules={modules}
              theme={theme}
              onOpenGuide={(id, anchor) => setDrawerGuide({ id, anchor })}
              onToast={(msg, tone) => pushToast(msg, tone)}
              onStatsMutated={fetchOverview}
            />
          )}

          {activeTab === 'exams' && (
            <MockExamView
              activeSession={activeExamSession}
              onSessionChange={setActiveExamSession}
              tracks={tracks}
              modules={modules}
              theme={theme}
              onOpenGuide={(id, anchor) => setDrawerGuide({ id, anchor })}
              onOpenWrongBook={() => {
                setActiveExamSession(null);
                setActiveTab('wrong');
              }}
              onDrillWrongIds={(ids, title) => {
                setActiveExamSession(null);
                handleStartDrill({ ids, playlist_label: title });
              }}
              onToast={(msg, tone) => pushToast(msg, tone)}
              onStatsMutated={fetchOverview}
            />
          )}

          {activeTab === 'wrong' && (
            <WrongBookView
              tracks={tracks}
              modules={modules}
              theme={theme}
              onStartWrongDrill={handleStartDrill}
              onExamStarted={handleExamStarted}
              onOpenGuide={(id, anchor) => setDrawerGuide({ id, anchor })}
              onToast={pushToast}
              onStatsMutated={fetchOverview}
            />
          )}

          {activeTab === 'guides' && (
            <GuidesView
              initialModule={guideInitialModule}
              initialGuideId={guideInitialId}
              filterVersion={guideNavVersion}
              tracks={tracks}
              modules={modules}
              onPracticeGuide={handleStartDrill}
              onToast={(msg, tone) => pushToast(msg, tone)}
              onStatsMutated={fetchOverview}
            />
          )}
        </div>
      </main>

      {/* Mobile Bottom 5-Tab Navigation Bar (< 768px) with Safe-Area Padding */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/92 dark:bg-[#0b1120]/92 backdrop-blur-xl border-t border-slate-200 dark:border-slate-800/90 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_30px_rgba(0,0,0,0.2)]">
        <div className="grid grid-cols-5 h-15">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setActiveTab(item.key);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`relative flex flex-col items-center justify-center gap-0.5 px-0.5 transition-colors cursor-pointer active:scale-95 ${
                  active
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {active && (
                  <span className="absolute top-0 w-6 h-0.5 rounded-full bg-emerald-500" />
                )}
                <div className="relative">
                  <Icon className="w-[18px] h-[18px]" />
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="absolute -top-1.5 -right-2 min-w-[15px] h-3.5 px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  )}
                  {item.pulse && !item.badge && (
                    <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                  )}
                </div>
                <span className="text-[9.5px] leading-tight font-semibold whitespace-nowrap">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Global Slide-Over Study Guide Drawer */}
      <GuideDrawer
        guideId={drawerGuide?.id ?? null}
        anchor={drawerGuide?.anchor}
        onClose={() => setDrawerGuide(null)}
        onOpenFullGuide={(id) => handleOpenGuides('', id)}
        onPracticeGuide={(id, title) => handleStartDrill({ guide_id: id, guide_title: title })}
        onProgressChanged={fetchOverview}
      />

      {/* Global One-Click Shuffle Modal */}
      <ShuffleModal
        open={shuffleModal.open}
        onClose={() => setShuffleModal({ open: false })}
        presets={blueprints?.shuffle_presets}
        tracks={tracks}
        modules={modules}
        initialPresetId={shuffleModal.presetId}
        onExamStarted={handleExamStarted}
      />

      {/* Global Admin Import & Hot-Reload Modal */}
      <ImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onDataReloaded={handleDataReloaded}
      />

      {/* Global Toast Notifications */}
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
