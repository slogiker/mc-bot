export interface ServerOperationResult {
  success: boolean;
  message: string;
}

export interface IServerManager {
  isRunning(): Promise<boolean>;
  isIntentionallyStopped(): Promise<boolean>;
  start(): Promise<ServerOperationResult>;
  stop(): Promise<ServerOperationResult>;
  emergencyStop(): Promise<ServerOperationResult>;
  restart(): Promise<ServerOperationResult>;
  sendCommand(command: string): Promise<void>;
  getStartTime(): number | null;
}
