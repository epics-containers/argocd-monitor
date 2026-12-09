import { useSyncExternalStore } from "react";
import { useNavigate } from "react-router";
import { Moon, Sun, Activity, LogOut } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { useClientIp } from "@/hooks/use-client-ip";
import { useTheme } from "@/hooks/use-theme";
import { clearStoredToken, subscribeAuthMode, getAuthModeSnapshot } from "@/lib/auth-token";

export function Header() {
  const { user } = useAuth();
  const { ip } = useClientIp();
  const { theme, toggleTheme } = useTheme();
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
    <header className="sticky top-0 z-50 col-span-full grid grid-cols-subgrid border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="col-start-2 flex h-14 min-w-0 items-center justify-between px-4">
        <button
          type="button"
          onClick={() => {
            const filters = sessionStorage.getItem("tableFilters");
            void navigate(filters ? `/?${filters}` : "/");
          }}
          className="flex items-center gap-2 hover:opacity-80"
        >
          <Activity className="h-5 w-5 text-primary" />
          <h1 className="text-lg font-semibold">
            ArgoCD Monitor{" "}
            <span className="text-sm font-normal text-muted-foreground">
              {(import.meta.env.VITE_APP_VERSION as string) || "dev"}
            </span>
          </h1>
        </button>
        <div className="flex items-center gap-3">
          {(user?.email || user?.username) && (
            <span className="text-sm text-muted-foreground">
              {user.email ? (user.username ? `${user.email} (${user.username})` : user.email) : user.username}
            </span>
          )}
          {ip && (
            <span className="text-sm text-muted-foreground" title="Client IP">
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
