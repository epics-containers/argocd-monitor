import { Outlet } from "react-router";
import { Header } from "./header";

export function Layout() {
  return (
    <div className="min-h-screen bg-background">
      <Header />
      <main className="mx-auto w-fit min-w-[min(100%,80rem)] max-w-full px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}
