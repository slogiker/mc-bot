export type AppState = "starting" | "running" | "stopping" | "stopped";

export interface AppLifecycle {
  start(): Promise<void>;
  stop(): Promise<void>;
  getState(): AppState;
}

export type Result<T, E = Error> =
  | { success: true; data: T }
  | { success: false; error: E };

export const Ok = <T>(data: T): Result<T, never> => ({ success: true, data });
export const Err = <E>(error: E): Result<never, E> => ({ success: false, error });
