import { useQuery } from "@tanstack/react-query";
import { getGroupsConfig } from "@/api/groups-config";

export function useGroupsConfig() {
  return useQuery({
    queryKey: ["groups-config"],
    queryFn: getGroupsConfig,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
  });
}
