import { getPendingLoansWithUsers } from './getPendingLoansWithUsers';
import { updateLoan, logAction } from './firebaseService';
import { sendLoanOver8hReminder } from './messagingService';

const EIGHT_HOURS_MS = 8 * 60 * 60 * 1000;

const toDate = (value) => {
  if (!value) return null;
  if (typeof value?.toDate === 'function') return value.toDate();
  if (value instanceof Date) return value;

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return parsed;
};

export async function processOverdueEmployeeLoanReminders() {
  const grouped = await getPendingLoansWithUsers();

  for (const row of grouped) {
    const employee = row?.user;
    const loans = row?.loans || [];

    // Esta regla aplica solo para empleados con telefono.
    if (!employee || !employee.phone) {
      continue;
    }

    for (const loan of loans) {
      if (loan.status !== 'active' || loan.reminder8hSentAt) {
        continue;
      }

      const loanDate = toDate(loan.createdAt || loan.loanDate);
      if (!loanDate) {
        continue;
      }

      const elapsedMs = Date.now() - loanDate.getTime();
      if (elapsedMs < EIGHT_HOURS_MS) {
        continue;
      }

      const elapsedHours = elapsedMs / (1000 * 60 * 60);

      try {
        const result = await sendLoanOver8hReminder({
          employeeName: employee.name || loan.userName || 'Empleado',
          phone: employee.phone,
          toolName: loan.toolName || loan.toolId || 'Herramienta',
          elapsedHours,
          loanId: loan.id,
        });

        await updateLoan(loan.id, {
          reminder8hSentAt: new Date(),
          reminder8hSent: !!result.sent,
          reminder8hLastAttemptAt: new Date(),
          reminder8hChannel: 'sms',
        });

        await logAction('LOAN_OVER_8H_REMINDER', {
          user: employee.name || loan.userName || 'Empleado',
          userNomina: employee.nomina || loan.userNomina || null,
          loanId: loan.id,
          tool: loan.toolName || loan.toolId || 'Herramienta',
          elapsedHours: Number(elapsedHours.toFixed(2)),
          sent: !!result.sent,
          skipped: !!result.skipped,
          reason: result.reason || null,
        });
      } catch (error) {
        console.error('Error enviando recordatorio >8h:', error);

        await updateLoan(loan.id, {
          reminder8hLastAttemptAt: new Date(),
          reminder8hError: String(error?.message || error),
        });
      }
    }
  }
}
