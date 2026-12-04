import { Cloud, Download, Link2, type LucideIcon } from 'lucide-react';
import type { PanAccount, Provider, Settings, TaskView } from '../types';
import ParsePage from './Parse';
import PanPage from './Pan';
import DownloadsPage from './Downloads';

export type WorkTab = 'parse' | 'pan' | 'downloads';

const TABS: { key: WorkTab; name: string; icon: LucideIcon }[] = [
  { key: 'parse', name: '解析', icon: Link2 },
  { key: 'pan', name: '网盘', icon: Cloud },
  { key: 'downloads', name: '下载', icon: Download },
];

export default function WorkPage({
  tab,
  onTab,
  settings,
  providers,
  accounts,
  tasks,
  toast,
  onTasksRefresh,
  onAccountsChanged,
  parseSeed,
  onSeedConsumed,
}: {
  tab: WorkTab;
  onTab: (t: WorkTab) => void;
  settings: Settings;
  providers: Provider[];
  accounts: Record<string, PanAccount>;
  tasks: TaskView[];
  toast: (t: string, k?: 'ok' | 'bad') => void;
  onTasksRefresh: (list: TaskView[]) => void;
  onAccountsChanged: () => Promise<void>;
  parseSeed?: { url: string; code: string } | null;
  onSeedConsumed?: () => void;
}) {
  const activeTasks = tasks.filter((t) => t.status === 'downloading' || t.status === 'queued').length;

  return (
    <>
      <div className="subtabs">
        {TABS.map((t) => {
          const Icon = t.icon;
          const badge = t.key === 'downloads' && activeTasks ? String(activeTasks) : '';
          return (
            <button
              key={t.key}
              className={`subtab${tab === t.key ? ' on' : ''}`}
              onClick={() => onTab(t.key)}
            >
              <Icon size={15} strokeWidth={1.9} />
              {t.name}
              {badge && <span className="subtab-badge">{badge}</span>}
            </button>
          );
        })}
      </div>

      {tab === 'parse' && (
        <ParsePage
          settings={settings}
          providers={providers}
          accounts={accounts}
          toast={toast}
          onGoDownloads={() => onTab('downloads')}
          onGoPan={() => onTab('pan')}
          onTasksRefresh={async () => onTasksRefresh(await window.beatrice.dl.list())}
          seedUrl={parseSeed?.url ?? null}
          seedCode={parseSeed?.code ?? null}
          onSeedConsumed={onSeedConsumed}
        />
      )}

      {tab === 'pan' && (
        <PanPage
          providers={providers}
          accounts={accounts}
          toast={toast}
          onChanged={onAccountsChanged}
        />
      )}

      {tab === 'downloads' && (
        <DownloadsPage tasks={tasks} settings={settings} toast={toast} onRefresh={onTasksRefresh} />
      )}
    </>
  );
}
