import { readStoredAuth } from "./storage.ts";

const attemptStop = async (
  url: string,
  readHeaders: () => Headers | null,
): Promise<"accepted" | "rejected" | "transient"> => {
  try {
    const headers = readHeaders();
    if (headers === null) {
      return "rejected";
    }
    const response = await fetch(url, {
      method: "POST",
      headers,
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok) {
      return "accepted";
    }
    return response.status >= 500 || response.status === 408 || response.status === 429
      ? "transient"
      : "rejected";
  } catch {
    return "transient";
  }
};

const isStopAccepted = async (url: string, readHeaders: () => Headers | null): Promise<boolean> => {
  const first = await attemptStop(url, readHeaders);
  if (first !== "transient") {
    return first === "accepted";
  }
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 250);
  });
  const second = await attemptStop(url, readHeaders);
  return second === "accepted";
};

export const createStopController = (
  apiUrl: string,
  browserToken: string,
  onStopError: (message: null | string) => void,
) => {
  const owner = readStoredAuth();
  const readHeaders = (): Headers | null => {
    const current = readStoredAuth();
    if (current.user?.id !== owner.user?.id || current.browserToken !== owner.browserToken) {
      return null;
    }
    const headers = new Headers({ "X-Browser-Token": browserToken });
    if (current.sessionToken !== null) {
      headers.set("X-Session-Token", current.sessionToken);
    }
    return headers;
  };
  let runId: null | string = null;
  let state: "accepted" | "failed" | "idle" | "requested" | "sending" = "idle";
  const sendIfReady = async (): Promise<void> => {
    if (state !== "requested" || runId === null) {
      return;
    }
    state = "sending";
    const isAccepted = await isStopAccepted(
      `${apiUrl}/v1/runs/${encodeURIComponent(runId)}/stop`,
      readHeaders,
    );
    state = isAccepted ? "accepted" : "failed";
    onStopError(isAccepted ? null : "Не удалось остановить ответ. Нажми «Остановить» еще раз.");
  };
  return {
    stop: () => {
      if (!(state === "idle" || state === "failed")) {
        return;
      }

      state = "requested";
      void sendIfReady();
    },
    setRun: (id: string) => {
      runId = id;
      void sendIfReady();
    },
    isWaitingForMeta: () => state === "requested" && runId === null,
  };
};
