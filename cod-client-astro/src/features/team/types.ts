export type TeamRole = "admin" | "staff";
export type TeamStatus = "active" | "inactive";

/** A team member as returned by the users API (apiKey is stripped server-side). */
export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: TeamRole;
  status: TeamStatus;
  /** The URL of their photo. */
  image?: string | null;
  createdAt: string;
  updatedAt: string;
  /** Admins carry the wildcard scope only; staff carry their grants. */
  scopes: string[];
}

/** Form values for the invite dialog. */
export interface TeamMemberFormValues {
  name: string;
  email: string;
  role: TeamRole;
  scopes: string[];
  language: "ar" | "en";
}

export interface CreateTeamMemberResult {
  user: TeamMember;
  apiKey: string;
  tempPassword: string;
  /** Whether the invite email was handed to Sendili. */
  emailSent: boolean;
  /** Stable failure code (out_of_credits | invalid_key | forbidden | rate_limited | validation | transient). Null = sent or not configured. */
  emailError: string | null;
}
