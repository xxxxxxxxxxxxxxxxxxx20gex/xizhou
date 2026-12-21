// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { useComposerDraft } from "./useComposerDraft";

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
