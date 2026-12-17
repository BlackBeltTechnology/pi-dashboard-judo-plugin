import { describe, expect, it } from "vitest";
import { compareJudoVersion, compareSemver, judoTimestamp } from "../src/version.ts";

describe("E8 compareJudoVersion (BVA around the JNG-6380 cut)", () => {
  it.each([
    ["1.0.0.20261103_151216_x_develop", "lower"],
    ["1.0.0.20261103_151217_x_develop", "equal"],
    ["1.0.0.20261103_151218_x_develop", "higher"],
    ["1.0.4-SNAPSHOT", "unknown"],
  ])("%s vs 20261103_151217 → %s", (v, expected) => {
    expect(compareJudoVersion(v, "20261103_151217")).toBe(expected);
  });

  it("extracts the timestamp and treats a missing version as unknown", () => {
    expect(judoTimestamp("1.1.0.20261209_050755_9febb77c_develop")).toBe("20261209_050755");
    expect(compareJudoVersion(undefined, "20261103_151217")).toBe("unknown");
  });

  it("compares plain semver", () => {
    expect(compareSemver("0.2.0", "0.3.0")).toBe(-1);
    expect(compareSemver("0.3.0", "0.3.0")).toBe(0);
    expect(compareSemver("1.0.0", "0.9.9")).toBe(1);
  });
});
