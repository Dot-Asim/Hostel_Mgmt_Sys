export type Candidate = { id: string; priority: number; submitted_at: string; preferred_hostel_id: string|null };
export type Bed = { id: string; hostel_id: string };
export type Decision = { application_id: string; bed_id: string|null; reason: string };

export function previewAllocations(applications: Candidate[], beds: Bed[]): Decision[] {
  const available = [...beds].sort((a,b) => a.id.localeCompare(b.id));
  return [...applications]
    .sort((a,b) => a.priority-b.priority || a.submitted_at.localeCompare(b.submitted_at) || a.id.localeCompare(b.id))
    .map(application => {
      const index = available.findIndex(bed => !application.preferred_hostel_id || bed.hostel_id === application.preferred_hostel_id);
      if (index === -1) return { application_id: application.id, bed_id: null, reason: 'No eligible bed is available' };
      const [bed] = available.splice(index,1);
      return { application_id: application.id, bed_id: bed.id, reason: 'Ranked by priority, submission time and preference' };
    });
}
