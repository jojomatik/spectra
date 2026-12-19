export interface SessionUser {
  id: string;
  username: string;
  role: "admin" | "user";
}

export interface Project {
  id: string;
  name: string;
  createdAt: string;
}

export interface Build {
  id: string;
  projectId: string;
  repository: string;
  commit: string;
  branch: string;
  baseBranch: string;
  defaultBranch: string;
  pullRequest: string | number | null;
  status: "changed" | "unchanged" | "approved" | "rejected";
  changeStatus: "changed" | "unchanged";
  createdAt: string;
}

export interface Screenshot {
  id: string;
  name: string;
  status: "added" | "changed" | "unchanged" | "removed";
  reviewStatus: "pending" | "approved" | "rejected";
  diffPixels: number;
  diffPercentage: number;
  width: number;
  height: number;
}
