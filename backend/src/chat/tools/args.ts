import type { ToolArgs, ToolExecutionContext } from "./types";

import { isNonEmpty } from "../../text";

/** Normalizes the course/scope names a model uses (matan, linalg, docs, ...) to the site's codes. */
function courseCode(value: string): string {
  const name = value.toLowerCase().trim();
  if (/^(?:матан[а-я]*|математическ[а-я]* анализ[а-я]*)$/u.test(name)) {
    return "calculus";
  }
  if (name === "linalg") {
    return "algebra";
  }
  if (/^(?:legal|docs|hse|документ[а-я]*|доки|попаткус|вшэ|норматив[а-я]*)$/u.test(name)) {
    return "legal";
  }
  if (/^(?:programs?|syllab(?:us|i)|пуды?|план[а-я]* учебн[а-я]* дисциплин[а-я]*)$/u.test(name)) {
    return "programs";
  }
  return name;
}

/** The `course` argument when given and non-blank, else the page's course. */
export function courseArg(
  args: ToolArgs,
  ctx: Pick<ToolExecutionContext, "currentCourse">,
): string {
  return typeof args.course === "string" && isNonEmpty(args.course.trim())
    ? courseCode(args.course)
    : ctx.currentCourse;
}

/** A trimmed non-empty string argument, else null. */
export function optionalStringArg(args: ToolArgs, name: string): null | string {
  const value = args[name];
  return typeof value === "string" && isNonEmpty(value.trim()) ? value.trim() : null;
}

/** A model argument that should be a string. `String` also recovers `["algebra"]` as `algebra`. */
export function textArg(args: ToolArgs, key: string): string {
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- an object is not a usable value anyway
  return String(args[key] ?? "");
}
