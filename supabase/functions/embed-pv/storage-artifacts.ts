export type TemporaryArtifactKind = "staging" | "backup";

export interface ParsedTemporaryArtifact {
  filename: string;
  kind: TemporaryArtifactKind;
}

/** Parse only UUIDv4 staging/backup names; reject unsafe or malformed paths. */
export function parseTemporaryArtifactName(
  itemName: string,
  prefix = "",
): ParsedTemporaryArtifact | null {
  const match = /^\.(.+)\.(upload|backup)-([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.exec(itemName);
  if (!match) return null;

  const basename = match[1];
  const segments = basename.split("/");
  if (
    basename.length === 0 ||
    basename.length > 500 ||
    segments.some((segment) => !segment || segment === "." || segment === "..") ||
    !/^[A-Za-z0-9._/-]+$/.test(basename)
  ) return null;

  const filename = prefix ? `${prefix}/${basename}` : basename;
  const filenameSegments = filename.split("/");
  if (
    filename.length > 500 ||
    filenameSegments.some((segment) => !segment || segment === "." || segment === "..") ||
    !/^[A-Za-z0-9._/-]+$/.test(filename)
  ) return null;

  return {
    filename,
    kind: match[2].toLowerCase() === "upload" ? "staging" : "backup",
  };
}
