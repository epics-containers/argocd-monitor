import { Outlet } from "react-router";
import { Header } from "./header";

export function Layout() {
  return (
    <div className="min-h-screen bg-background">
      <Header />
      <main className="px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}
