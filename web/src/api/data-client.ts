import type { z } from "zod";

import { readData } from "#web/api/read-data.ts";

const DATA_ROOT = `${import.meta.env.BASE_URL}data/`;

export const dataUrl = (path: string): string => `${DATA_ROOT}${path}`;

export class DataHttpError extends Error {
  readonly status: number;

  constructor(path: string, status: number) {
    super(`Failed to load ${path}: HTTP ${String(status)}`);
    this.status = status;
  }
}

const get = async (path: string): Promise<Response> => {
  const response = await readData(dataUrl(path));
  if (!response.ok) {
    throw new DataHttpError(path, response.status);
  }
  return response;
};

export const fetchJson = async <T>(path: string, schema: z.ZodType<T>): Promise<T> => {
  const response = await get(path);
  return schema.parse(await response.json());
};

export const fetchText = async (path: string): Promise<string> => {
  const response = await get(path);
  return await response.text();
};
