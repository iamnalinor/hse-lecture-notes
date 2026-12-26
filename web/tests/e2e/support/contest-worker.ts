import { env } from "node:process";

export const CONTEST_WORKER_URL =
  /(?:\/wsproxy\/worker\.ts|\/assets\/(?:bj\/)?worker-[^/]+\.js)(?:\?|$)/u;

export type ContestWorkerOptions = {
  readonly hasVariant?: boolean;
  readonly hasResubmission?: boolean;
  readonly shouldHoldCatalog?: boolean;
  readonly shouldHoldEntry?: boolean;
  readonly shouldHoldStatement?: boolean;
  readonly title?: string;
};

/** Source of a transport worker that answers as eJudge with one contest and never uses the network. */
export const contestWorker = ({
  hasVariant = false,
  hasResubmission = false,
  shouldHoldCatalog = false,
  shouldHoldEntry = false,
  shouldHoldStatement = false,
  title = "BJ Minimal",
}: ContestWorkerOptions = {}): string => `
  const name = ${JSON.stringify(title)};
  const id = 2;
  const login = ${hasVariant} ? "hse2611" : "test-account";
  const problem = { id: 1, short_name: "01-7", long_name: "Fixture task" };
  const previous = { run_id: 1, prob_id: 1, run_time: 100, status: 5 };
  const current = { run_id: 2, prob_id: 1, run_time: 200, status: 96 };
  const replies = {
    "user-contests-json": { contests: [{ id, name }] },
    "enter-contest-json": { contest_id: id, SID: "cccccccccccccccc", EJSID: "dddddddddddddddd", user_id: 1, user_login: login, ...(${hasVariant} && { user_name: "Test Account" }) },
    "contest-status-json": {
      contest: { id, name, is_started: true },
      problems: ${hasVariant} ? [problem] : [],
      compilers: ${env["FRONTEND_UPDATE_FIXTURE"] === "1"} ? [{ id: 1, short_name: "gcc", long_name: "GNU C", src_sfx: ".c" }] : [],
    },
    ...(${hasVariant} && {
      "problem-status-json": { problem, problem_status: { is_viewable: true, is_submittable: true, ...(${hasResubmission} && { best_run: 1, best_score: 0 }) } },
      "list-runs-json": { runs: ${hasResubmission} ? [current, previous] : [] },
      "run-status-json": { run: { ...current, status: 8 } },
    }),
  };
  self.onmessage = async ({ data }) => {
    if (data.type === "init") self.postMessage({ type: "ready" });
    if (data.type !== "send") return;
    const url = new URL(data.url);
    const action = new URLSearchParams(data.body === null ? "" : new TextDecoder().decode(data.body)).get("action");
    if (${shouldHoldEntry} && action === "enter-contest-json") await fetch("/__fixture/contest-entry");
    if (${shouldHoldStatement} && action === "problem-statement-json") await fetch("/__fixture/contest-statement");
    if (${hasVariant} && url.pathname.startsWith("/hse/") && url.pathname !== "/hse/") {
      await fetch("/__fixture/contest-variant");
    }
    if (${shouldHoldCatalog} && url.pathname === "/hse/") await fetch("/__fixture/public-catalog");
    const result = replies[action];
    const text = action === "problem-statement-json"
      ? "<p>Fixture statement</p>"
      : result
      ? JSON.stringify({ ok: true, result })
      : url.pathname === "/hse/"
        ? '<a href="/cgi-bin/new-client?contest_id=2">' + (${shouldHoldCatalog} ? 'Published contest' : name) + '</a>'
        : '<div class="main_phrase">Test Account [BJ Minimal]: Contest status</div>';
    const headers = [["content-type", result ? "application/json" : "text/html"]];
    self.postMessage({ type: "response", id: data.id, status: 200, url: data.url, headers, body: new TextEncoder().encode(text).buffer });
  };
`;
