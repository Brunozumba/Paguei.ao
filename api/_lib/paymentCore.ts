/**
 * Shared request/response types for the thin payment route handlers.
 * Processor credentials and upstream URLs are intentionally not stored in Paguei.
 */
export interface ApiRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: Record<string, unknown>;
  query?: Record<string, unknown>;
  url?: string;
  rawBody?: Buffer | string;
}

export interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (data: unknown) => void;
  setHeader?: (name: string, value: string) => void;
}
