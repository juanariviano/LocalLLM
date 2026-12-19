import { WorkspacePage } from '../workspace-ui';
import { HistorySearch } from './history-search';

export function HistoryWorkspace() {
  return (
    <WorkspacePage title="Cari riwayat chat">
      <HistorySearch />
    </WorkspacePage>
  );
}
