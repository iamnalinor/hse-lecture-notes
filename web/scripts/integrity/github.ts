import { httpFailure, retryNetwork, timeout, transportFailure } from "./retry.ts";
import { boundedRead, cancelBody, networkReason } from "./site-fetch.ts";

export async function github<T>(path: string): Promise<T> {
  const url = `https://api.github.com${path}`;
  const resource = url.split("?", 1)[0];
  const headers = new Headers({
    Accept: "application/vnd.github+json",
    "Cache-Control": "no-cache",
  });
  const token = [process.env["GH_TOKEN"], process.env["GITHUB_TOKEN"]].find(
    (value) => value !== undefined && value !== "",
  );
  if (typeof token === "string") {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return await retryNetwork(async () => await githubResponse<T>(url, headers, resource));
}
async function githubResponse<T>(url: string, headers: Headers, resource: string | undefined) {
  let response: Response;
  try {
    response = await fetch(url, {
      headers,
      redirect: "manual",
      signal: timeout(15_000),
    });
  } catch (error) {
    throw transportFailure(`GitHub API ${resource} — ${networkReason(error)}`, error);
  }
  if (!response.ok) {
    await cancelBody(response.body);
    throw httpFailure(response, `GitHub API ${resource} — HTTP ${response.status}`, true);
  }
  try {
    const result = await boundedRead(response, 4 * 1024 ** 2, true);
    return JSON.parse(result.bytes.toString("utf8")) as T;
  } catch (error) {
    throw transportFailure(
      `GitHub API ${resource} — HTTP ${response.status}, ${githubReason(error)}`,
      error,
    );
  }
}

function githubReason(error: unknown) {
  if (error instanceof SyntaxError) {
    return "invalid JSON";
  }
  return error instanceof RangeError ? error.message : networkReason(error);
}
