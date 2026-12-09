import { useQuery } from "@tanstack/react-query";
import { getViewsConfig } from "@/api/views-config";

export function useViewsConfig() {
  return useQuery({
    queryKey: ["views-config"],
    queryFn: getViewsConfig,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
  });
}
