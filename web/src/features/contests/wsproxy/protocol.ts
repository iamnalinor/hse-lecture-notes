import { z } from "zod";

const HeaderEntrySchema = z.tuple([z.string(), z.string()]);
const ArrayBufferSchema = z.instanceof(ArrayBuffer);
const LogFieldsSchema = z.record(z.string(), z.union([z.boolean(), z.number(), z.string()]));

export const MainToWorkerMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("init"),
    assetsBaseUrl: z.string().min(1),
    sessionMaxAgeMs: z.number().int().positive(),
  }),
  z.object({
    type: z.literal("send"),
    id: z.number().int().positive(),
    wsUrl: z.string().min(1),
    isReadOnly: z.boolean().optional(),
    method: z.enum(["GET", "POST"]),
    url: z.string().min(1),
    headers: z.array(HeaderEntrySchema),
    body: ArrayBufferSchema.nullable(),
    timeoutMs: z.number().int().positive().nullable(),
  }),
  z.object({
    type: z.literal("cancel"),
    id: z.number().int().positive(),
    reason: z.enum(["abort", "timeout"]),
  }),
  z.object({
    type: z.literal("recycle"),
    id: z.number().int().positive(),
    origin: z.string().nullable(),
    clearCookies: z.boolean(),
  }),
  z.object({
    type: z.literal("dispose"),
  }),
]);

export type MainToWorkerMessage = z.infer<typeof MainToWorkerMessageSchema>;

export const WorkerToMainMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("ready"),
  }),
  z.object({
    type: z.literal("initError"),
    reason: z.string().min(1),
    diagnostic: z.string().optional(),
  }),
  z.object({
    type: z.literal("response"),
    id: z.number().int().positive(),
    status: z.number().int().min(100).max(599),
    url: z.string().min(1),
    headers: z.array(HeaderEntrySchema),
    body: ArrayBufferSchema,
  }),
  z.object({
    type: z.literal("error"),
    id: z.number().int().positive(),
    errorKind: z.enum(["abort", "offline", "protocol", "timeout"]),
    retryable: z.boolean(),
    curlCode: z.number().int().positive().nullable(),
    reason: z.string().min(1),
    diagnostic: z.string().optional(),
  }),
  z.object({
    type: z.literal("recycled"),
    id: z.number().int().positive(),
  }),
  z.object({
    type: z.literal("log"),
    level: z.enum(["debug", "error", "warn"]),
    message: z.string().min(1),
    fields: LogFieldsSchema.optional(),
  }),
]);

export type WorkerToMainMessage = z.infer<typeof WorkerToMainMessageSchema>;
export type WorkerResponseMessage = Extract<WorkerToMainMessage, { readonly type: "response" }>;
export type SendWorkerMessage = Extract<MainToWorkerMessage, { readonly type: "send" }>;
