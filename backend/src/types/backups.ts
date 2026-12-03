export interface BackupJob {
  id: string
  state: 'running' | 'completed' | 'failed' | 'unknown'
  stage: number
  started_at: string
  finished_at?: string
  archive_available?: boolean
  archive?: string
  sha256?: string
  error?: string
}
export interface BackupArchive { id: string; name: string; size: number; created_at: string }
export interface BackupStatus { jobs: BackupJob[]; archives: BackupArchive[]; count: number; busy: boolean }
