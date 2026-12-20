// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PetPlayer } from "./PetPlayer";
import { defaultRules, type Clip } from "./petRules";
import { sequence, start, type Plan } from "./workshop/graph";
import type { Run } from "./workshop/Performance";
import { templates } from "./workshop/templates";

let plan: Plan;
vi.mock("./workshop/plans", () => ({ watchPlan: (load: (plan: Plan) => void) => load(plan) }));
vi.mock("./workshop/Performance", async () => {
  const { useLayoutEffect } = await import("react");
  return { Performance: ({ run, ready }: { run: Run; ready: () => void }) => {
    useLayoutEffect(() => { ready(); }, [run, ready]);
    return <output>{start(run.flow).event}</output>;
  } };
});
vi.mock("./PetImage", () => ({ PetImage: ({ clip }: { clip: Clip }) => <span>{clip.name}</span> }));

const clips = [{name:"sleep"}, {name:"special"}, {name:"turn on"}];
const props = { clips, rules: defaultRules(clips) };
const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const click = () => fireEvent.click(screen.getByRole("button"));
beforeEach(() => {
  vi.useFakeTimers();
  plan = templates();
  plan.flows = plan.flows.filter(f => start(f).event !== "click");
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it("resumes working after an unbound tap finishes", () => {
  render(<PetPlayer {...props} phase="working" />);
  tick(520);
  expect(screen.getByText("working")).toBeTruthy();
  click();
  tick(1000);
  expect(screen.queryByText("working")).toBeNull();
  tick(4000);
  tick(520);
  expect(screen.getByText("working")).toBeTruthy();
});

it("does not let an unbound click cancel a failure workflow", () => {
  render(<PetPlayer {...props} reaction={{kind:"turnFailed"}} />);
  expect(screen.getByText("turnFailed")).toBeTruthy();
  click();
  expect(screen.getByText("turnFailed")).toBeTruthy();
});

it("keeps workflows independent of the ordinary GIF rotation switch", () => {
  render(<PetPlayer {...props} phase="working" rules={{ ...props.rules, automatic: false }} />);
  tick(520);
  click();
  tick(520);
  expect(screen.getByText("working")).toBeTruthy();
});

it("waits for ordinary failure feedback before starting a custom idle workflow", () => {
  plan.flows = [sequence("待机", "idle", ["sprite:0"])];
  const view = render(<PetPlayer {...props} reaction={{kind:"turnFailed"}} />);
  tick(520);
  expect(screen.queryByText("idle")).toBeNull();
  view.rerender(<PetPlayer {...props} />);
  tick(520);
  expect(screen.getByText("idle")).toBeTruthy();
});
