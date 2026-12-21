// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { useComposerDraft } from "./useComposerDraft";

it("preserves a late attachment on the initially empty source and guards a newer queue edit", () => {
  const { result, rerender } = renderHook((id: string) => useComposerDraft("home", id), { initialProps: "a" });
  const a = result.current;
  rerender("b");
  act(() => a.setImages([{ name: "a", path: "a.png" }]));
  expect(result.current.images).toEqual([]);
  rerender("a");
  expect(result.current.images[0].name).toBe("a");
  const edit = { id: "a", text: "one", mentions: [], skills: [], collaborationMode: "default" as const };
  act(() => {
    a.setQueuedEdit(edit);
    a.setQueuedEdit({ ...edit, text: "two" });
    a.setQueuedEdit(null, edit);
  });
  expect(result.current.queuedEdit?.text).toBe("two");
});

it("adopts a first draft and binds late changes to its owner", () => {
  const { result, rerender } = renderHook(({ id, created }) => useComposerDraft("home", id, created), {
    initialProps: { id: "", created: "" },
  });
  act(() => result.current.setDraft("first"));
  const clear = result.current.clearSubmitted;
  rerender({ id: "a", created: "a" });
  expect(result.current.draft).toBe("first");
  act(() => result.current.setDraft("other"));
  rerender({ id: "b", created: "a" });
  act(() => { result.current.setDraft("first"); clear(); });
  expect(result.current.draft).toBe("first");
  rerender({ id: "a", created: "a" });
  expect(result.current.draft).toBe("other");
});
