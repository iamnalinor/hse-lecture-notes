import {
  RunPageSkeleton,
  RunsSkeleton,
  StandingsSkeleton,
  StatementSkeleton,
} from "@iamnalinor/better-judge/ui";
import { type CSSProperties, type ReactNode, useState } from "react";
import { useLocation } from "react-router";

import { ContestEntrySkeleton } from "./entry-loading.tsx";
import { hasSavedAccount } from "./saved-sessions.ts";
import "./contests.css";

const bar = "rounded-md bg-wash motion-safe:animate-pulse";

export const TaskStripSkeleton = () => (
  <div
    aria-hidden="true"
    className="flex items-center gap-1 rounded-lg border border-rule bg-card px-3 min-[1024px]:hidden"
    data-contest-task-strip-placeholder=""
  >
    <div className="grid h-8 w-full grid-cols-[repeat(auto-fill,minmax(40px,1fr))] gap-x-1 overflow-hidden">
      {Array.from({ length: 24 }, (_, index) => (
        <div className={`h-8 ${bar}`} key={index} />
      ))}
    </div>
  </div>
);

type WorkspaceSplitStyle = CSSProperties & {
  readonly "--split-bottom"?: string | undefined;
  readonly "--split-list"?: string | undefined;
  readonly "--split-statement"?: string | undefined;
};

const splitLength = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? `${value}px` : undefined;

// Match the workspace's persisted split sizes in Better Judge 0.0.7, before it mounts.
const readWorkspaceSplit = (): WorkspaceSplitStyle => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem("bj:workspace-split") ?? "null");
    if (typeof saved === "object" && saved !== null) {
      const { bottomH, listW, stmtW } = saved as Record<string, unknown>;
      return {
        "--split-bottom": splitLength(bottomH),
        "--split-list": splitLength(listW),
        "--split-statement": splitLength(stmtW),
      };
    }
  } catch {
    // The workspace also falls back to default sizes when storage is unavailable or malformed.
  }
  return {};
};

const WorkspaceShell = ({ children }: { readonly children: ReactNode }) => {
  const [split] = useState(readWorkspaceSplit);
  return (
    <div className="grid flex-1 gap-2 bg-wash p-2" data-contest-workspace-skeleton="" style={split}>
      <TaskStripSkeleton />
      <div className="hidden rounded-xl border border-rule bg-card min-[1024px]:block min-[1280px]:p-5">
        {[65, 87, 72, 81, 69, 92, 75, 66].map((width) => (
          <div
            className={`mb-6 hidden h-4 min-[1280px]:block ${bar}`}
            key={width}
            style={{ width: `${width}%` }}
          />
        ))}
      </div>
      <div className="min-w-0 overflow-hidden rounded-xl border border-rule bg-card min-[1024px]:col-start-3">
        <div aria-hidden="true" className="h-11 border-b border-rule" />
        {children}
      </div>
      <div
        className="col-start-5 hidden min-[1024px]:grid"
        data-contest-workspace-skeleton-editor=""
      >
        <div className="rounded-xl border border-rule bg-card p-5">
          <div className={`h-5 w-24 ${bar}`} />
        </div>
        <div className="row-start-3 rounded-xl border border-rule bg-card" />
      </div>
    </div>
  );
};

export const ScreenSkeleton = ({ pathname }: { readonly pathname?: string }) => {
  const location = useLocation();
  const [, id, screen, detail] = (pathname ?? location.pathname).split("/").filter(Boolean);
  const hasAccount = hasSavedAccount();
  if (!hasAccount || id === undefined || id === "login") {
    return <ContestEntrySkeleton hasAccount={hasAccount} />;
  }
  if (screen === "standings") {
    return <StandingsSkeleton />;
  }
  if (screen === "runs") {
    return detail === undefined ? <RunsSkeleton /> : <RunPageSkeleton />;
  }
  return (
    <WorkspaceShell>
      <StatementSkeleton />
    </WorkspaceShell>
  );
};
