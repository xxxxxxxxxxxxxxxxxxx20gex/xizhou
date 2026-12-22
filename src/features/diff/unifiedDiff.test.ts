import { describe, expect, it } from "vitest";
import { countDiffLines } from "./unifiedDiff";

describe("countDiffLines", () => {
  it("counts additions and deletions across patches without counting their headers", () => {
    const diff = [
      "diff --git a/src/a.ts b/src/a.ts",
      "--- a/src/a.ts", "+++ b/src/a.ts",
      "@@ -1,2 +1,2 @@",
      "-const oldValue = 1;", "+const newValue = 2;", " keep();",
      "diff --git a/src/b.ts b/src/b.ts",
      "--- a/src/b.ts", "+++ b/src/b.ts", "+export {};",
    ].join("\r\n");
    expect(countDiffLines(diff)).toEqual({ additions: 2, deletions: 1 });
  });

  it("ignores add, delete, rename and binary headers and counts header-like content in hunks", () => {
    const diff = [
      "diff --git a/new.ts b/new.ts", "new file mode 100644", "--- /dev/null", "+++ b/new.ts",
      "@@ -0,0 +1 @@", "+++ text",
      "diff --git a/old.ts b/old.ts", "deleted file mode 100644", "--- a/old.ts", "+++ /dev/null",
      "@@ -1 +0,0 @@", "--- text",
      "diff --git a/before.ts b/after.ts", "similarity index 100%", "rename from before.ts", "rename to after.ts",
      "Binary files a/a.png and b/a.png differ",
    ].join("\n");
    expect(countDiffLines(diff)).toEqual({ additions: 1, deletions: 1 });
  });

  it("handles partial and empty patches and a final line without a newline", () => {
    expect(countDiffLines("")).toEqual({ additions: 0, deletions: 0 });
    expect(countDiffLines("-a\n+b\n+")).toEqual({ additions: 2, deletions: 1 });
    expect(countDiffLines("@@ -1 +1 @@\n-old\n+new\n\\ No newline at end of file")).toEqual({ additions: 1, deletions: 1 });
  });
});
