export { VersionHistoryModal } from './VersionHistoryModal';
export {
  computeSnapshotDiff,
  createPageSnapshot,
  MAX_SNAPSHOTS_PER_PAGE,
  shouldAutoSnapshot,
  trimSnapshots,
  type PageSnapshot,
  type SnapshotDiff,
} from './versionLogic';
export {
  deleteSnapshot,
  listSnapshotsForPage,
  savePageSnapshot,
} from './versionStore';
