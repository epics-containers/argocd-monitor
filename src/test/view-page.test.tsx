import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/hooks/use-applications", () => ({ useApplications: vi.fn() }));
vi.mock("@/hooks/use-beamline-namespace", () => ({ useBeamlineNamespace: vi.fn() }));
vi.mock("@/hooks/use-views-config", () => ({ useViewsConfig: vi.fn() }));
vi.mock("@/hooks/use-groups-config", () => ({ useGroupsConfig: vi.fn() }));
vi.mock("@/api/view-poll", () => ({ pollTarget: vi.fn() }));

import { useApplications } from "@/hooks/use-applications";
import { useBeamlineNamespace } from "@/hooks/use-beamline-namespace";
import { useViewsConfig } from "@/hooks/use-views-config";
import { useGroupsConfig } from "@/hooks/use-groups-config";
import { pollTarget } from "@/api/view-poll";
import { validateViews } from "@/api/views-config";
import { ViewRoute } from "@/pages/view";
import type { Application } from "@/types/application";
import { BLUEAPI_VIEW } from "./fixtures/blueapi-view";

const app = (bl: string): Application => ({
  metadata: { name: `${bl}-blueapi`, namespace: `${bl.split("-")[0]}-beamline` },
  spec: { project: "p", destination: { namespace: `${bl.split("-")[0]}-beamline` } },
  status: {
    health: { status: "Healthy" },
    sync: { status: "Synced" },
    resources: [{ kind: "StatefulSet", name: `${bl}-blueapi`, version: "v1" }],
  },
});

function mockViews(raw: unknown[]) {
  vi.mocked(useViewsConfig).mockReturnValue({
    data: validateViews(raw),
    isLoading: false,
    error: null,
  } as unknown as ReturnType<typeof useViewsConfig>);
}

function LocationProbe() {
  return <div data-testid="search">{useLocation().search}</div>;
}

// Choose an option in one of the filter dropdowns.
async function choose(dropdown: string, option: string) {
  fireEvent.click(screen.getByRole("combobox", { name: dropdown }));
  const item = await screen.findByRole("option", { name: option });
  // Base UI only selects the highlighted option, and highlights on hover.
  fireEvent.mouseMove(item);
  fireEvent.click(item);
}

function renderAt(path: string) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path=":viewPath"
            element={
              <>
                <ViewRoute />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("view page", () => {
  beforeEach(() => {
    vi.mocked(useApplications).mockReturnValue({
      data: [app("i15-1"), app("p47")],
      isLoading: false,
      error: null,
    } as unknown as ReturnType<typeof useApplications>);
    vi.mocked(useBeamlineNamespace).mockReturnValue({ data: "" } as ReturnType<typeof useBeamlineNamespace>);
    vi.mocked(useGroupsConfig).mockReturnValue({ data: [] } as unknown as ReturnType<typeof useGroupsConfig>);
    vi.mocked(pollTarget).mockReset();
    vi.mocked(pollTarget).mockResolvedValue({ sources: {}, updatedAt: 0 });
  });

  it("renders nothing at a path no view uses, as before views", () => {
    mockViews([]);
    renderAt("/blueapi");
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows an invalid view's errors in a banner", () => {
    mockViews([{ ...BLUEAPI_VIEW, sources: [{ name: "repos", type: "ssh" }] }]);
    renderAt("/blueapi");
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("This view's configuration is invalid");
    expect(alert).toHaveTextContent('type must be http or exec, got "ssh"');
  });

  it("lists matching workloads and shows each repo as a sub-row", async () => {
    mockViews([BLUEAPI_VIEW]);
    vi.mocked(pollTarget).mockImplementation((_view, target) =>
      Promise.resolve(
        target.workload.name === "p47-blueapi"
          ? {
              pod: "p47-blueapi-0",
              argocd: { status: "Running", health: "Healthy", restarts: 2, image: "b:1.4", "image.tag": "1.4", node: "n", age: undefined },
              sources: {
                repos: {
                  records: [
                    { name: "dodal", branch: "main", commit: "b012bbb9d29d", state: "clean", untracked: [], remote: "https://github.com/x/dodal.git" },
                    { name: "htss", branch: "dev", commit: "e45ee73395c4", state: "dirty", untracked: ["a"] },
                  ],
                },
              },
              updatedAt: 0,
            }
          : { sources: { repos: { error: "your ArgoCD role does not allow exec into this application" } }, updatedAt: 0 },
      ),
    );
    renderAt("/blueapi");
    expect(screen.getByRole("heading", { name: "blueapi" })).toBeInTheDocument();
    // No IntersectionObserver in jsdom: every row counts as visible.
    await waitFor(() => expect(pollTarget).toHaveBeenCalledTimes(2));

    const p47 = await screen.findByTestId("view-row-p47-blueapi");
    await waitFor(() => expect(within(p47).getByText("dodal")).toBeInTheDocument());
    expect(within(p47).getByText("1.4")).toBeInTheDocument();
    expect(within(p47).getByText("b012bbb")).toBeInTheDocument();
    expect(screen.getByText("htss")).toBeInTheDocument();
    expect(screen.getByText("dirty")).toBeInTheDocument();
    // A row whose sources failed shows no error text: its cells stay empty.
    expect(screen.queryByText(/unavailable|does not allow exec/)).not.toBeInTheDocument();

    fireEvent.click(within(p47).getByRole("button", { name: "Expand" }));
    expect(screen.getByText("https://github.com/x/dodal.git")).toBeInTheDocument();
  });

  it("refuses a second manual refresh within 30 s", async () => {
    mockViews([BLUEAPI_VIEW]);
    vi.mocked(pollTarget).mockResolvedValue({ sources: {}, updatedAt: 0 });
    renderAt("/blueapi?ns=p47-beamline");
    await waitFor(() => expect(pollTarget).toHaveBeenCalledTimes(1));
    const button = await screen.findByRole("button", { name: "Refresh p47-blueapi" });
    await waitFor(() => expect(button).not.toBeDisabled());
    fireEvent.click(button);
    expect(pollTarget).toHaveBeenCalledTimes(1);
    expect(button).toHaveAttribute("title", expect.stringMatching(/^Refreshed recently: try again in \d+ s$/));
  });

  it("keeps polling a pod while any of its sub-rows is on screen", async () => {
    let report: (entries: { target: Element; isIntersecting: boolean }[]) => void = () => {};
    const observed: Element[] = [];
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(cb: typeof report) {
          report = cb;
        }
        observe(el: Element) {
          observed.push(el);
        }
        unobserve() {}
        disconnect() {}
      },
    );
    vi.useFakeTimers();
    const flush = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
    try {
      mockViews([BLUEAPI_VIEW]);
      vi.mocked(pollTarget).mockResolvedValue({
        sources: { repos: { records: [{ name: "a" }, { name: "b" }, { name: "c" }] } },
        updatedAt: 0,
      });
      renderAt("/blueapi?ns=p47-beamline");
      await flush();
      // Nothing is on screen yet, so nothing is polled.
      expect(pollTarget).not.toHaveBeenCalled();
      // The pod's only row comes on screen: polled, and it grows sub-rows.
      act(() => report([{ target: observed[0], isIntersecting: true }]));
      await flush();
      expect(pollTarget).toHaveBeenCalledTimes(1);
      expect(screen.getByText("c")).toBeInTheDocument();
      expect(observed).toHaveLength(3);
      // Scrolled so only the last sub-row shows. The entry saying the first
      // row left comes last in the batch, so "last entry wins" would fail.
      act(() =>
        report([
          { target: observed[2], isIntersecting: true },
          { target: observed[0], isIntersecting: false },
        ]),
      );
      await flush(5 * 60_000);
      expect(pollTarget).toHaveBeenCalledTimes(2);
      // Every row off screen: no more polls.
      act(() => report([{ target: observed[2], isIntersecting: false }]));
      await flush(20 * 60_000);
      expect(pollTarget).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  // The filter behaviour itself (unknown groups, hidden menus, reset rules)
  // is shared with the applications list and tested in
  // data-table-groups.test.tsx; these check the view page is wired to it.
  describe("namespace and group filters", () => {
    const shown = () =>
      ["i15-1-blueapi", "p47-blueapi"].filter((w) => screen.queryByTestId(`view-row-${w}`));

    beforeEach(() => {
      mockViews([BLUEAPI_VIEW]);
      vi.mocked(useGroupsConfig).mockReturnValue({
        data: [
          { name: "Macromolecular Crystallography", namespaces: ["i15-beamline"] },
          { name: "Soft Condensed Matter", namespaces: ["p47-beamline"] },
        ],
      } as unknown as ReturnType<typeof useGroupsConfig>);
    });

    it("shows only workloads in the ?group= namespaces", () => {
      renderAt("/blueapi?group=Soft+Condensed+Matter");
      expect(shown()).toEqual(["p47-blueapi"]);
      expect(screen.getByText("1 workload(s)")).toBeInTheDocument();
      expect(screen.getByRole("combobox", { name: "Group" })).toHaveTextContent("Soft Condensed Matter");
    });

    it("choosing a namespace clears ?group=, and choosing a group clears ?ns=", async () => {
      renderAt("/blueapi?group=Soft+Condensed+Matter");
      await choose("Namespace", "i15-beamline");
      await waitFor(() => expect(screen.getByTestId("search").textContent).toBe("?ns=i15-beamline"));
      expect(shown()).toEqual(["i15-1-blueapi"]);
      await choose("Group", "Soft Condensed Matter");
      await waitFor(() =>
        expect(screen.getByTestId("search").textContent).toBe("?group=Soft+Condensed+Matter"),
      );
      expect(shown()).toEqual(["p47-blueapi"]);
    });

    it("keeps a filtered namespace with no workloads in the menu, so it can be cleared", async () => {
      renderAt("/blueapi?ns=x99-beamline");
      expect(shown()).toEqual([]);
      expect(screen.getByRole("combobox", { name: "Namespace" })).toHaveTextContent("x99-beamline");
      await choose("Namespace", "All namespaces");
      await waitFor(() => expect(screen.getByTestId("search").textContent).toBe(""));
      expect(shown()).toEqual(["i15-1-blueapi", "p47-blueapi"]);
    });
  });
});
