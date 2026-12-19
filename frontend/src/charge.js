export const awaitingPayment = (r) =>
  Number(r.charge_balance) > 0.01 && !r.charge_authorized && r.visit_category === 'Cash' && r.visit_kind !== 'Emergency';
