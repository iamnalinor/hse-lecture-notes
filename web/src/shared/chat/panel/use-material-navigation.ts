import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router";

import { DataHttpError } from "#web/api/data-client.ts";
import { labelIndexQuery } from "#web/api/queries.ts";
import { paths } from "#web/domain/paths.ts";
import { useStableCallback } from "#web/shared/ui/use-stable-callback.ts";

import { isMaterialLink } from "../messages/markdown-parse.ts";

export const useMaterialNavigation = (course: string) => {
  const client = useQueryClient();
  const navigate = useNavigate();
  const { key } = useLocation();
  const currentKey = useStableCallback(() => key);
  const readIndex = useStableCallback(async (origin: string) => {
    try {
      return await client.query(labelIndexQuery);
    } catch (error) {
      if (currentKey() !== origin) {
        return;
      }
      throw error;
    }
  });
  return useCallback(
    async (anchor: string): Promise<"cancelled" | "missing" | "opened"> => {
      if (isMaterialLink(anchor)) {
        await navigate(anchor);
        return "opened";
      }
      const origin = currentKey();
      const index = await readIndex(origin);
      if (index === undefined || currentKey() !== origin) {
        return "cancelled";
      }
      const label = index[course]?.[anchor];
      if (label === undefined) {
        return "missing";
      }

      await navigate(paths.lecture(course, label.weekId, anchor));
      return "opened";
    },
    [readIndex, course, navigate, currentKey],
  );
};

// A failed request may include a URL or credentials in its exception message.
export const sourceFailure = (error: unknown): string => {
  if (error instanceof DataHttpError) {
    return `HTTP ${String(error.status)}`;
  }
  if (error instanceof Error) {
    switch (error.name) {
      case "TimeoutError": {
        return "истекло время ожидания";
      }
      case "AbortError": {
        return "запрос прерван";
      }
      case "TypeError": {
        return "ошибка сети";
      }
      case "SyntaxError":
      case "ZodError": {
        return "данные в неизвестном формате";
      }
      default: {
        return "ошибка перехода к источнику";
      }
    }
  }
  return "ошибка перехода к источнику";
};
