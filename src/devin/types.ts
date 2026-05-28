export type DevinSessionStatus =
  | 'working'
  | 'blocked'
  | 'expired'
  | 'finished'
  | 'suspend_requested'
  | 'suspend_requested_frontend'
  | 'resume_requested'
  | 'resume_requested_frontend'
  | 'resumed';

export interface DevinSessionMessage {
  type: string;
  event_id: string;
  message: string;
  timestamp: string;
  origin?: string | null;
  user_id?: string | null;
  username?: string | null;
}

export interface DevinPullRequest {
  url: string;
}

export interface DevinSession {
  session_id: string;
  status: string;
  status_enum?: DevinSessionStatus | null;
  created_at: string;
  updated_at: string;
  title?: string | null;
  tags?: string[] | null;
  messages: DevinSessionMessage[];
  pull_request?: DevinPullRequest | null;
  structured_output?: unknown;
}

export interface CreateSessionParams {
  prompt: string;
  idempotent?: boolean;
  playbook_id?: string;
  title?: string;
  tags?: string[];
  unlisted?: boolean;
  max_acu_limit?: number;
}

export interface CreateSessionResponse {
  session_id: string;
  url: string;
  is_new_session?: boolean | null;
}

export interface SessionSummary {
  session_id: string;
  status: string;
  created_at: string;
  updated_at: string;
  title?: string | null;
  tags?: string[] | null;
}

export interface ListSessionsResponse {
  sessions: SessionSummary[];
}
