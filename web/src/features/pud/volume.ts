export type VolumePart = { readonly hours: number; readonly name: string };

/** «304 часа: 68 — лекции, 168 — самостоятельная работа» → the total as written and the hours of each part. */
export const parseVolume = (
  volume: string | undefined,
): { readonly parts: readonly VolumePart[]; readonly total: string | undefined } => {
  const [total, split = ""] = volume?.split(": ", 2) ?? [];
  const parts = (split === "" ? [] : split.split(", ")).map((part) => {
    const [hours = "", name = ""] = part.split(" — ", 2);
    return { hours: Number(hours), name };
  });
  return { parts, total };
};
