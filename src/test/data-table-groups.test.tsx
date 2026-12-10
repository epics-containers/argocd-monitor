import { describe, it, expect } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/app-table/data-table";
import type { NamespaceGroup } from "@/api/groups-config";

interface Row {
  name: string;
  namespace: string;
}

const columns: ColumnDef<Row, unknown>[] = [
  { accessorFn: (r) => r.name, id: "name", header: "Name" },
  {
    accessorFn: (r) => r.namespace,
    id: "namespace",
    header: "Namespace",
    filterFn: (row, id, value: string) => row.getValue<string>(id) === value,
  },
];

const data: Row[] = [
  { name: "app-i06", namespace: "i06-beamline" },
  { name: "app-i10", namespace: "i10-beamline" },
  { name: "app-i03", namespace: "i03-beamline" },
  { name: "app-p99", namespace: "p99-beamline" },
];

const groups: NamespaceGroup[] = [
  { name: "Magnetic Materials", namespaces: ["i06-beamline", "i10-beamline"] },
  { name: "Macromolecular Crystallography", namespaces: ["i03-beamline"] },
];

function LocationProbe() {
  return <div data-testid="search">{useLocation().search}</div>;
}

function renderAt(url: string, withGroups: NamespaceGroup[] | null = groups) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route
          path="/"
          element={
            <>
              <DataTable
                columns={columns}
                data={data}
                groups={withGroups ?? undefined}
              />
              <LocationProbe />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

const shown = () =>
  data.map((r) => r.name).filter((n) => screen.queryByText(n) !== null);

const search = () => screen.getByTestId("search").textContent;

async function tick(option: string) {
  const item = await screen.findByRole("option", { name: option });
  // Base UI only selects the highlighted option, and highlights on hover.
  fireEvent.mouseMove(item);
  fireEvent.click(item);
}

async function choose(dropdown: string, option: string) {
  fireEvent.click(screen.getByRole("combobox", { name: dropdown }));
  await tick(option);
}

const MM = "group=Magnetic+Materials";
const MX = "group=Macromolecular+Crystallography";

describe("DataTable group filter", () => {
  it("hides the Group dropdown when no groups are configured", () => {
    renderAt("/", []);
    expect(screen.queryByRole("combobox", { name: "Group" })).toBeNull();
    expect(screen.getByRole("combobox", { name: "Namespace" })).toBeInTheDocument();
    expect(shown()).toHaveLength(4);
  });

  it("hides the Group dropdown while the config is unavailable", () => {
    renderAt("/", null);
    expect(screen.queryByRole("combobox", { name: "Group" })).toBeNull();
  });

  it("shows only applications in the ?group= namespaces", () => {
    renderAt("/?group=Magnetic+Materials");
    expect(shown()).toEqual(["app-i06", "app-i10"]);
    expect(screen.getByText("2 application(s)")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Group" })).toHaveTextContent(
      "Magnetic Materials",
    );
  });

  it("shows a namespace listed in several groups under each of them", () => {
    const shared: NamespaceGroup[] = [
      { name: "One", namespaces: ["i06-beamline", "i10-beamline"] },
      { name: "Two", namespaces: ["i10-beamline", "i03-beamline"] },
    ];
    renderAt("/?group=One", shared);
    expect(shown()).toEqual(["app-i06", "app-i10"]);
    cleanup();
    renderAt("/?group=Two", shared);
    expect(shown()).toEqual(["app-i10", "app-i03"]);
  });

  it("ignores a ?group= that is not configured", () => {
    renderAt("/?group=Nope");
    expect(shown()).toHaveLength(4);
  });

  it("choosing a group clears ?ns=", async () => {
    renderAt("/?ns=p99-beamline&q=app");
    expect(shown()).toEqual(["app-p99"]);
    await choose("Group", "Macromolecular Crystallography");
    await waitFor(() =>
      expect(search()).toBe("?q=app&group=Macromolecular+Crystallography"),
    );
    expect(shown()).toEqual(["app-i03"]);
  });

  it("choosing a namespace clears ?group=", async () => {
    renderAt("/?group=Magnetic+Materials");
    await choose("Namespace", "p99-beamline");
    await waitFor(() => expect(search()).toBe("?ns=p99-beamline"));
    expect(shown()).toEqual(["app-p99"]);
  });

  it("choosing All groups removes ?group=", async () => {
    renderAt("/?group=Magnetic+Materials");
    await choose("Group", "All groups");
    await waitFor(() => expect(search()).toBe(""));
    expect(shown()).toHaveLength(4);
  });

  it("shows the union of repeated ?group= params", () => {
    renderAt(`/?${MM}&${MX}`);
    expect(shown()).toEqual(["app-i06", "app-i10", "app-i03"]);
    const trigger = screen.getByRole("combobox", { name: "Group" });
    expect(trigger).toHaveTextContent("2 groups");
    expect(trigger).toHaveAttribute(
      "title",
      "Magnetic Materials, Macromolecular Crystallography",
    );
  });

  it("shows a namespace in two ticked groups once", () => {
    const shared: NamespaceGroup[] = [
      { name: "One", namespaces: ["i06-beamline", "i10-beamline"] },
      { name: "Two", namespaces: ["i10-beamline", "i03-beamline"] },
    ];
    // shown() throws if a name appears twice.
    renderAt("/?group=One&group=Two", shared);
    expect(shown()).toEqual(["app-i06", "app-i10", "app-i03"]);
  });

  it("ignores unknown names among several ?group= params", () => {
    renderAt(`/?group=Nope&${MM}`);
    expect(shown()).toEqual(["app-i06", "app-i10"]);
    expect(screen.getByRole("combobox", { name: "Group" })).toHaveTextContent(
      "Magnetic Materials",
    );
  });

  it("ticks and unticks several groups with the menu open", async () => {
    renderAt("/?ns=p99-beamline");
    await choose("Group", "Magnetic Materials");
    await waitFor(() => expect(search()).toBe(`?${MM}`));
    await tick("Macromolecular Crystallography");
    await waitFor(() => expect(search()).toBe(`?${MM}&${MX}`));
    expect(shown()).toEqual(["app-i06", "app-i10", "app-i03"]);
    await tick("Magnetic Materials");
    await waitFor(() => expect(search()).toBe(`?${MX}`));
    expect(shown()).toEqual(["app-i03"]);
  });

  it("All groups clears every tick, and a namespace clears them too", async () => {
    renderAt(`/?${MM}&${MX}`);
    await choose("Group", "All groups");
    await waitFor(() => expect(search()).toBe(""));
    expect(shown()).toHaveLength(4);
    cleanup();
    renderAt(`/?${MM}&${MX}`);
    await choose("Namespace", "p99-beamline");
    await waitFor(() => expect(search()).toBe("?ns=p99-beamline"));
    expect(shown()).toEqual(["app-p99"]);
  });
});
