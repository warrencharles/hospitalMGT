export const LAB_FLOW = ['Requested', 'Specimen Collected', 'Processing', 'Results Entered', 'Verified', 'Completed'];
export const RAD_FLOW = ['Requested', 'Scheduled', 'Exam Completed', 'Verified', 'Completed'];

const DOCTOR_LABEL = {
  Requested: 'Ordered', 'Specimen Collected': 'Specimen collected', Processing: 'In the lab', 'Results Entered': 'Result being verified',
  Verified: 'Ready for your review', Completed: 'Reviewed', 'Repeat Requested': 'Repeat requested', Rejected: 'Specimen rejected', Cancelled: 'Cancelled',
  Scheduled: 'Scheduled', 'Exam Completed': 'Scan done, report pending',
};
const LAB_LABEL = {
  Requested: 'New request', 'Specimen Collected': 'Specimen collected', Processing: 'Processing', 'Results Entered': 'Awaiting verification',
  Verified: 'Sent to doctor, awaiting review', Completed: 'Reviewed by doctor', 'Repeat Requested': 'Doctor asked for a repeat', Rejected: 'Specimen rejected',
};

export const statusFor = (status, audience = 'doctor') => (audience === 'lab' ? LAB_LABEL[status] : DOCTOR_LABEL[status]) || status;

export function statusTone(status) {
  if (['Completed'].includes(status)) return 'badge-success';
  if (['Verified'].includes(status)) return 'badge-info';
  if (['Repeat Requested', 'Rejected', 'Cancelled'].includes(status)) return 'badge-danger';
  return 'badge-warning';
}

/** Small progress strip: done steps green, current step highlighted. */
export function Pipeline({ flow, status }) {
  const at = flow.indexOf(status);
  const special = at === -1;
  return (
    <div className="pipeline">
      {flow.map((s, i) => (
        <span key={s} className={`step ${!special && i < at ? 'done' : ''} ${!special && i === at ? 'now' : ''}`}>{s}</span>
      ))}
      {special && <span className="step now">{status}</span>}
    </div>
  );
}
