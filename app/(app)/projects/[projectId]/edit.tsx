import { useLocalSearchParams } from 'expo-router';
import { EditProject } from '@/components/projects/EditProject';

export default function EditProjectScreen() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  return <EditProject projectId={projectId} />;
}
