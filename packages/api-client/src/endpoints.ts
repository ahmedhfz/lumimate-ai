export const apiEndpoints = {
  dashboardToday: {
    method: "GET",
    path: "/api/dashboard/today",
  },
  createTask: {
    method: "POST",
    path: "/api/tasks",
  },
  completeTask: {
    method: "PATCH",
    path: "/api/tasks/:id/complete",
  },
  uncompleteTask: {
    method: "PATCH",
    path: "/api/tasks/:id/uncomplete",
  },
  deleteTask: {
    method: "DELETE",
    path: "/api/tasks/:id",
  },
  aiChat: {
    method: "POST",
    path: "/api/ai/chat",
  },
  aiUsage: {
    method: "GET",
    path: "/api/ai/usage",
  },
} as const;

export type ApiEndpointKey = keyof typeof apiEndpoints;
export type ApiEndpoint = (typeof apiEndpoints)[ApiEndpointKey];
