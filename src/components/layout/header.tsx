import { useSyncExternalStore } from "react";
import { NavLink, useNavigate } from "react-router";
import { Moon, Sun, Activity, LogOut } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { useClientIp } from "@/hooks/use-client-ip";
import { useTheme } from "@/hooks/use-theme";
import { useViewsConfig } from "@/hooks/use-views-config";
import { PATH_RE } from "@/api/views-config";
import { cn } from "@/lib/utils";
import { clearStoredToken, subscribeAuthMode, getAuthModeSnapshot } from "@/lib/auth-token";

export function Header() {
  const { user } = useAuth();
  const { ip } = useClientIp();
  const { theme, toggleTheme } = useTheme();
  const views = useViewsConfig().data?.filter((v) => PATH_RE.test(v.path));
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const authMode = useSyncExternalStore(subscribeAuthMode, getAuthModeSnapshot);

  function handleLogout() {
    if (authMode === "oauth2-proxy") {
      window.location.href = "/oauth2/sign_out";
      return;
    }
    clearStoredToken();
    void queryClient.invalidateQueries({ queryKey: ["auth"] });
  }

  return (
    <header className="sticky top-0 left-0 z-50 w-[100cqw] border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="flex h-14 items-center gap-4 px-4">
        <button
          type="button"
          onClick={() => {
            const filters = sessionStorage.getItem("tableFilters");
            void navigate(filters ? `/?${filters}` : "/");
          }}
          className="flex items-center gap-2 hover:opacity-80"
        >
          <Activity className="h-5 w-5 text-primary" />
          <h1 className="whitespace-nowrap text-lg font-semibold">
            ArgoCD Monitor{" "}
            <span className="hidden text-sm font-normal text-muted-foreground sm:inline">
              {(import.meta.env.VITE_APP_VERSION as string) || "dev"}
            </span>
          </h1>
        </button>
        {views && views.length > 0 && (
          <nav className="flex items-center gap-1">
            {views.map((v) => (
              <NavLink
                key={v.path}
                to={v.path}
                className={({ isActive }) =>
                  cn(
                    "rounded-md px-3 py-1.5 text-sm hover:bg-muted",
                    isActive ? "font-medium text-foreground" : "text-muted-foreground",
                  )
                }
              >
                {v.title}
              </NavLink>
            ))}
          </nav>
        )}
        <div className="ml-auto flex items-center gap-3">
          {(user?.email || user?.username) && (
            <span className="hidden text-sm text-muted-foreground lg:inline">
              {user.email ? (user.username ? `${user.email} (${user.username})` : user.email) : user.username}
            </span>
          )}
          {ip && (
            <span className="hidden text-sm text-muted-foreground sm:inline" title="Client IP">
              {ip}
            </span>
          )}
          {(user?.email || user?.username) && (
            <Button variant="ghost" size="icon-sm" onClick={handleLogout}>
              <LogOut className="h-4 w-4" />
            </Button>
          )}
          <Button variant="ghost" size="icon" onClick={toggleTheme}>
            {theme === "dark" ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </Button>
        </div>
      </div>
    </header>
  );
}
