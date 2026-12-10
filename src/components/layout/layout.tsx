import { Outlet } from "react-router";
import { Header } from "./header";

export function Layout() {
  return (
    // Grows with a table too wide for the window, so the page scrolls
    // sideways (keeping main's right padding); the header stays pinned.
    <div className="min-h-screen min-w-fit bg-background">
      <Header />
      {/* pin-left in index.css assumes this px-4 padding. */}
      <main className="px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}
