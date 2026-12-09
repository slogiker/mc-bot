export interface BackupResult {
  success: boolean;
  filename: string;
  filepath: string;
  sizeBeforeBytes?: number;
  sizeAfterBytes?: number;
  nasTransferSuccess?: boolean;
  nasTransferError?: string;
  error?: string;
}

export interface BackupFileInfo {
  filename: string;
  filepath: string;
  type: "auto" | "custom";
  sizeBytes: number;
  createdAt: Date;
}

export interface NasConfig {
  user: string;
  host: string;
  destDir: string;
  sshKeyPath: string;
  retentionDays: number;
}
