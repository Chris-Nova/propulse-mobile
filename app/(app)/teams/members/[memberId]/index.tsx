import { useLocalSearchParams } from 'expo-router';
import { MemberDetail } from '@/components/teams/MemberDetail';

export default function MemberDetailScreen() {
  // projectId is set when the member was opened from a project page by someone who does not own it
  const { memberId, projectId } = useLocalSearchParams<{ memberId: string; projectId?: string }>();
  return <MemberDetail memberId={memberId} projectId={projectId} />;
}
