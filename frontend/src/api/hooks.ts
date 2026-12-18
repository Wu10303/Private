import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ID } from '../types';
import { ApiError } from './http';
import { api } from './index';

export const qk = {
  health: ['health'] as const,
  topics: ['topics'] as const,
  scripts: ['scripts'] as const,
  script: (id: ID) => ['scripts', 'detail', String(id)] as const,
  schedules: ['schedules'] as const,
  tasks: ['tasks'] as const,
  publishes: ['publishes'] as const,
  publish: (id: ID) => ['publishes', 'detail', String(id)] as const,
  backups: ['backups'] as const,
  dashboard: (key: string) => ['dashboard', key] as const,
};

export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError) {
    if (error.status === 0) return failureCount < 1;
    if (error.status >= 400 && error.status < 500) return false;
  }
  return failureCount < 1;
}

export function useTopics() {
  return useQuery({ queryKey: qk.topics, queryFn: api.listTopics });
}

export function useScripts() {
  return useQuery({ queryKey: qk.scripts, queryFn: api.listScripts });
}

export function useScript(id: ID | undefined) {
  return useQuery({
    queryKey: qk.script(id ?? ''),
    queryFn: () => api.getScript(id as ID),
    enabled: Boolean(id),
  });
}

export function useSchedules() {
  return useQuery({ queryKey: qk.schedules, queryFn: api.listSchedules });
}

export function useTasks() {
  return useQuery({ queryKey: qk.tasks, queryFn: api.listTasks });
}

export function usePublishes() {
  return useQuery({ queryKey: qk.publishes, queryFn: api.listPublishes });
}

export function usePublish(id: ID | undefined) {
  return useQuery({
    queryKey: qk.publish(id ?? ''),
    queryFn: () => api.getPublish(id as ID),
    enabled: Boolean(id),
  });
}

export function useHealth() {
  return useQuery({ queryKey: qk.health, queryFn: api.getHealth });
}

export function useBackups() {
  return useQuery({ queryKey: qk.backups, queryFn: api.listBackups });
}

export function useInvalidateAll() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
}

export function useDeleteMutation<TArgs>(fn: (args: TArgs) => Promise<unknown>) {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      invalidate();
    },
  });
}
