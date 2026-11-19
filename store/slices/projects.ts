import { router } from 'expo-router';
import { AppDispatch, store } from '@/store';
import type { Project } from '@/types';
import { Fetch } from '@/utils/api';
import { startAsyncAction, endAsyncAction } from '@/store/reducers/asyncActions';
import { showFeedback } from '@/store/reducers/feedback';
import {
  setProjects,
  setProject,
  setProjectModel,
  resetProjectModel,
} from '@/store/reducers/project';

const finishAsyncAction = (payload: any) => (dispatch: AppDispatch) => {
  if (payload.feedbackType) {
    const type = payload.success ? 'success' : 'error';
    dispatch(showFeedback({ ...payload, type }));
  }
  dispatch(endAsyncAction(payload));
};

export const fetchProjects = () => async (dispatch: AppDispatch) => {
  dispatch(startAsyncAction('fetchProjects'));
  const { success, message, data } = await Fetch({ path: '/projects/list' });
  dispatch(finishAsyncAction({ target: 'fetchProjects', success, message }) as any);
  if (success) dispatch(setProjects(data ?? []));
};

export const fetchProject = (projectId: string) => async (dispatch: AppDispatch) => {
  dispatch(startAsyncAction('fetchProject'));
  const { success, message, data } = await Fetch({ path: `/projects/${projectId}` });
  dispatch(finishAsyncAction({ target: 'fetchProject', success, message }) as any);
  if (success) dispatch(setProject(data));
  return success;
};

export const createProject = () => async (dispatch: AppDispatch) => {
  const { model } = store.getState().project;
  dispatch(startAsyncAction('createProject'));

  const { success, message, data } = await Fetch({
    path: '/projects/create',
    method: 'POST',
    body: model as any,
  });

  dispatch(finishAsyncAction({
    feedbackType: 'notification',
    target: 'createProject',
    success,
    message,
  }) as any);

  if (success && data) {
    dispatch(resetProjectModel());
    router.replace(`/(app)/projects/${data.id}`);
  }

  return success;
};

export const updateProject = (projectId: string) => async (dispatch: AppDispatch) => {
  const { model } = store.getState().project;
  dispatch(startAsyncAction('updateProject'));

  const { success, message, data } = await Fetch({
    path: `/projects/${projectId}`,
    method: 'PATCH',
    body: model as any,
  });

  dispatch(finishAsyncAction({
    feedbackType: 'notification',
    target: 'updateProject',
    success,
    message,
  }) as any);

  if (success && data) {
    // The PATCH response has no `permissions`/`user_role`/`is_owner` (it is serialized without the
    // request), so keep the ones we already have rather than hiding the project's buttons.
    const current = store.getState().project.project;
    dispatch(setProject(
      current && current.id === data.id
        ? { ...data, permissions: current.permissions, user_role: current.user_role, is_owner: current.is_owner }
        : data
    ));
  }

  return success;
};

export const deleteProject = (projectId: string) => async (dispatch: AppDispatch) => {
  dispatch(startAsyncAction('deleteProject'));

  const { success, message } = await Fetch({
    path: `/projects/${projectId}`,
    method: 'DELETE',
  });

  dispatch(finishAsyncAction({
    feedbackType: 'notification',
    target: 'deleteProject',
    success,
    message,
  }) as any);

  if (success) {
    await dispatch(fetchProjects() as any);
    router.replace('/(app)/projects');
  }

  return success;
};

// ─── Subtask toggle ───────────────────────────────────────
interface UpdateProjectSubtask {
  milestoneId: string;
  subtask: import('@/types').Subtask;
}

const roundNumber = (n: number) => Math.round(n * 100) / 100;

// Mark a subtask pending/completed. Updates the screen at once, then saves. Resolves true if saved;
// on failure the screen goes back to how it was and the reason is shown.
//
// Two things differ from the web on purpose:
//  - only `milestones`, `progress` and `status` are sent. PATCH /projects/<id> is partial, and
//    re-sending members or files would make the server process them again.
//  - the PATCH response has no `permissions`/`user_role` (it is serialized without the request), so
//    it is merged into the project instead of replacing it; replacing it hides the toggles.
export const updateProjectSubtask = (props: UpdateProjectSubtask) => async (dispatch: AppDispatch): Promise<boolean> => {
  const { project } = store.getState().project;
  const { milestoneId, subtask } = props;
  if (!project) return false;

  let completedProjectSubtasks = 0;
  let totalProjectSubtasks = 0;

  const milestones = project.milestones.map((milestone) => {
    const next = { ...milestone };
    if (milestone.id === milestoneId) {
      next.subtasks = milestone.subtasks.map((task) => (task.id === subtask.id ? { ...task, ...subtask } : task));
    }

    const total = next.subtasks.length;
    const completed = next.subtasks.filter((t) => t.status === 'completed').length;

    if (total > 0) {
      const progress = roundNumber((completed / total) * 100);
      const wasCompleted = milestone.is_completed;
      next.progress = progress;
      next.is_completed = progress === 100;
      if (next.is_completed && !wasCompleted) next.completed_at = new Date().toISOString();
      if (!next.is_completed) delete next.completed_at;
    }

    completedProjectSubtasks += completed;
    totalProjectSubtasks += total;
    return next;
  });

  const progress = totalProjectSubtasks ? roundNumber((completedProjectSubtasks / totalProjectSubtasks) * 100) : project.progress;
  const status: Project['status'] =
    progress === 100 ? 'completed' : project.status === 'completed' ? 'incomplete' : project.status;

  dispatch(setProject({ ...project, milestones, progress, status }));
  dispatch(startAsyncAction('updateProject'));

  const { success, message, data } = await Fetch({
    path: `/projects/${project.id}`,
    method: 'PATCH',
    body: { milestones, progress, status } as any,
  });

  dispatch(finishAsyncAction({
    feedbackType: success ? undefined : 'notification',
    target: 'updateProject',
    success,
    message,
  }) as any);

  const current = store.getState().project.project;
  if (!success || !current) {
    if (!success) dispatch(setProject(project)); // put the screen back how it was
    return false;
  }

  // Keep what the server did not send back (permissions, role, owner flag)
  dispatch(setProject({
    ...current,
    ...(data ?? {}),
    permissions: current.permissions,
    user_role: current.user_role,
    is_owner: current.is_owner,
  }));
  return true;
};
