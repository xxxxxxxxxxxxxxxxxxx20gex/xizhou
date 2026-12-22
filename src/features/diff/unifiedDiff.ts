// File paths and change kinds come from Core. Count only the patch body and
// avoid allocating an array of lines (or a display object per line).
export function countDiffLines(diff: string) {
  let additions = 0;
  let deletions = 0;
  let inHunk = false;
  for (let start = 0; start < diff.length;) {
    const first = diff[start];
    if (first === "+" && (inHunk || !diff.startsWith("+++", start))) additions++;
    else if (first === "-" && (inHunk || !diff.startsWith("---", start))) deletions++;
    else if (diff.startsWith("@@", start)) inHunk = true;
    else if (diff.startsWith("diff --git ", start)) inHunk = false;
    const end = diff.indexOf("\n", start);
    if (end === -1) break;
    start = end + 1;
  }
  return { additions, deletions };
}
