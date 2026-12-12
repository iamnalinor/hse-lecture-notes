import {
  ContestsSkeleton,
  RunPageSkeleton,
  RunsSkeleton,
  StandingsSkeleton,
  StatementSkeleton,
} from "@iamnalinor/better-judge/ui";
import { useLocation } from "react-router";

import { contestInstance } from "./instance.ts";
import { createSavedAccount } from "./saved-sessions.ts";
import "./contests.css";

const bar = "rounded-md bg-wash motion-safe:animate-pulse";

const WorkspaceShell = ({ children }: { readonly children?: React.ReactNode }) => (
  <div className="grid flex-1 gap-2 bg-wash p-2 lg:grid-cols-[24%_32%_1fr]">
    <div className="hidden rounded-xl border border-rule bg-card p-5 lg:block">
      {[65, 87, 72, 81, 69, 92, 75, 66].map((width) => (
        <div className={`mb-6 h-4 ${bar}`} key={width} style={{ width: `${width}%` }} />
      ))}
    </div>
    <div className="min-w-0 rounded-xl border border-rule bg-card">
      {children ?? <div className={`m-5 h-5 w-2/3 ${bar}`} />}
    </div>
    <div className="hidden grid-rows-[60%_1fr] gap-2 lg:grid">
      <div className="rounded-xl border border-rule bg-card p-5">
        <div className={`h-5 w-24 ${bar}`} />
      </div>
      <div className="rounded-xl border border-rule bg-card" />
    </div>
  </div>
);

const LoginSkeleton = () => (
  <div
    aria-busy="true"
    aria-label="Загрузка формы входа"
    className="m-auto w-full max-w-[412px] space-y-5 px-4"
    role="status"
  >
    <div className={`h-8 w-40 ${bar}`} />
    <div className={`h-11 ${bar}`} />
    <div className={`h-11 ${bar}`} />
    <div className={`h-11 ${bar}`} />
  </div>
);
export const ScreenSkeleton = ({ pathname }: { readonly pathname?: string }) => {
  const location = useLocation();
  const [, id, screen, detail] = (pathname ?? location.pathname).split("/").filter(Boolean);
  if (createSavedAccount(contestInstance()).load() === undefined) {
    return <LoginSkeleton />;
  }
  if (id === undefined || id === "login") {
    return <ContestsSkeleton />;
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
