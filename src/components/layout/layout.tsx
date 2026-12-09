import { Outlet } from "react-router";
import { Header } from "./header";

// One grid column holds both the header's content and <main>, so they share a
// width: at least 80rem (or the viewport, if narrower), growing to fit a wide
// table up to the viewport. The side columns take what is left, centring it;
// the header bar spans all three so its border and background stay full-bleed.
export function Layout() {
  return (
    <div className="grid min-h-screen grid-cols-[1fr_minmax(min(100%,80rem),auto)_1fr] content-start bg-background">
      <Header />
      <main className="col-start-2 min-w-0 px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}
