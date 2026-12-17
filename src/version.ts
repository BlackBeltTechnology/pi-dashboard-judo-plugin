/**
 * JUDO build-timestamp versions and plain semver comparison.
 *
 * JUDO template / judo-cli versions look like `1.0.0.20261103_151217_01a340ec_develop`;
 * only the `YYYYMMDD_HHMMSS` field is compared. A version without it is "unknown".
 */

export type VersionComparison = "lower" | "equal" | "higher" | "unknown";

const TIMESTAMP = /(?:^|[^0-9])(\d{8}_\d{6})(?![0-9])/;

/** The `YYYYMMDD_HHMMSS` build timestamp of a JUDO version, or `null`. */
export function judoTimestamp(version: string | undefined | null): string | null {
  if (!version) return null;
  const m = TIMESTAMP.exec(version.trim());
  return m ? m[1] : null;
}

/** Compare `version` against a minimum (a version or a bare timestamp) by build timestamp. */
export function compareJudoVersion(version: string | undefined | null, minimum: string): VersionComparison {
  const a = judoTimestamp(version);
  const b = judoTimestamp(minimum);
  if (a === null || b === null) return "unknown";
  if (a < b) return "lower";
  if (a > b) return "higher";
  return "equal";
}

/** Compare two plain `x.y.z` semver strings (pre-release tags ignored). */
export function compareSemver(a: string, b: string): number {
  const parse = (v: string): number[] =>
    v
      .replace(/^v/, "")
      .split(/[-+]/)[0]
      .split(".")
      .map((p) => Number.parseInt(p, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}
