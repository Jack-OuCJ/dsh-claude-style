import type { HostUiWorkspaceService, HostWorkspaceListSnapshot, HostWorkspaceViewSnapshot } from './services'

/** Native sidebar sections in DSH 0.3.0-rc.2; older hosts publish no classifier (D3). */
export interface HostSectionService extends HostUiWorkspaceService {
  sectionForWorkspace?(workspace: { title: string }): 'projects' | 'tasks'
}

export type SectionWorkspace = HostWorkspaceListSnapshot['items'][number] & { createdAt?: string }

export interface HostSectionView extends HostWorkspaceViewSnapshot {
  tasks?: HostWorkspaceViewSnapshot
  archivedEmptyTasks?: readonly string[]
}
