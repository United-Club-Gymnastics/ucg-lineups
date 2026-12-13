// Admin tab "Session assignments" (spec §9a): the screen for one meet. The key={meetId} in AdminLanding remounts it per meet.
import SessionAssignmentsTab from '../components/session-assignments/SessionAssignmentsTab';

export default function AdminSessionAssignments({ meetId }: { meetId: string }) {
  return <SessionAssignmentsTab meetId={meetId} />;
}
