import { z } from "zod";

export const clientBuildId = (): string =>
  document.querySelector<HTMLMetaElement>('meta[name="build-id"]')?.content ?? "dev";

const VersionSchema = z.object({ id: z.string().min(1), builtAt: z.iso.datetime().optional() });

export const fetchBuildManifest = async (): Promise<null | z.infer<typeof VersionSchema>> => {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}version.json`, {
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) {
      return null;
    }
    const parsed = VersionSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};
