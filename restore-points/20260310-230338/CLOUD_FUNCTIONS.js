// Firebase Cloud Functions para SIGE
// Copiar este archivo a Firebase Functions

const functions = require('firebase-functions');
const admin = require('firebase-admin');

admin.initializeApp();

const db = admin.firestore();
const messaging = admin.messaging();

/**
 * FUNCIÓN 1: Notificación de préstamos vencidos (>24h)
 * Se ejecuta diariamente a las 8 PM
 */
exports.checkOverdueLoans = functions.pubsub
  .schedule('0 20 * * *')
  .timeZone('America/Bogota')
  .onRun(async (context) => {
    try {
      const now = new Date();
      const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

      // Buscar préstamos activos vencidos
      const overdueLoans = await db
        .collection('prestamos')
        .where('status', '==', 'active')
        .where('createdAt', '<', oneDayAgo)
        .get();

      if (overdueLoans.empty) {
        console.log('✅ No hay préstamos vencidos');
        return null;
      }

      // Procesar cada préstamo vencido
      const updates = [];
      const notifications = [];

      overdueLoans.forEach((doc) => {
        const loan = doc.data();

        // Actualizar estado a "overdue"
        updates.push(
          db.collection('prestamos').doc(doc.id).update({
            status: 'overdue',
            notificationSentAt: new Date(),
          })
        );

        // Registrar en logs
        updates.push(
          db.collection('logs').add({
            action: 'LOAN_OVERDUE_NOTIFICATION',
            loanId: doc.id,
            userId: loan.userId,
            toolName: loan.toolName,
            timestamp: new Date(),
          })
        );

        // Preparar notificación (WhatsApp o Email)
        notifications.push({
          userId: loan.userId,
          userName: loan.userName,
          toolName: loan.toolName,
          loanDate: loan.createdAt,
          hoursOverdue: Math.floor((now - loan.createdAt.toDate()) / (60 * 60 * 1000)),
        });
      });

      // Ejecutar todas las actualizaciones
      await Promise.all(updates);

      // Aquí iría la integración con servicio de WhatsApp/Email
      // por ejemplo: await sendNotifications(notifications);

      console.log(`✅ Notificadas ${notifications.length} personas sobre préstamos vencidos`);
      return null;
    } catch (error) {
      console.error('❌ Error en checkOverdueLoans:', error);
      throw error;
    }
  });

/**
 * FUNCIÓN 2: Bloqueo automático por mora (>48h sin devolver)
 * Se ejecuta cada hora
 */
exports.blockUserByMora = functions.pubsub
  .schedule('0 * * * *')
  .timeZone('America/Bogota')
  .onRun(async (context) => {
    try {
      const now = new Date();
      const twoDaysAgo = new Date(now.getTime() - 48 * 60 * 60 * 1000);

      // Buscar préstamos activos con más de 48h sin devolver
      const moraLoans = await db
        .collection('prestamos')
        .where('status', '==', 'overdue')
        .where('createdAt', '<', twoDaysAgo)
        .get();

      if (moraLoans.empty) {
        console.log('✅ No hay usuarios en mora por >48h');
        return null;
      }

      // Obtener IDs únicos de usuarios en mora
      const userIds = new Set();
      moraLoans.forEach((doc) => {
        userIds.add(doc.data().userId);
      });

      // Bloquear usuarios
      const updates = [];
      userIds.forEach((userId) => {
        updates.push(
          db.collection('usuarios').doc(userId).update({
            blockedUntil: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000), // 7 días
            blockedReason: 'Mora por más de 48 horas',
            lastBlocked: new Date(),
          })
        );

        // Registrar en logs
        updates.push(
          db.collection('logs').add({
            action: 'USER_BLOCKED_BY_MORA',
            userId: userId,
            blockedUntil: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
            timestamp: new Date(),
          })
        );
      });

      await Promise.all(updates);

      console.log(`✅ ${userIds.size} usuarios bloqueados por mora`);
      return null;
    } catch (error) {
      console.error('❌ Error en blockUserByMora:', error);
      throw error;
    }
  });

/**
 * FUNCIÓN 3: Activar permisos al devolver herramienta limpia
 * Se ejecuta cuando se actualiza un préstamo (trigger)
 */
exports.unlockUserOnCleanReturn = functions.firestore
  .document('prestamos/{loanId}')
  .onUpdate(async (change, context) => {
    try {
      const newLoan = change.after.data();
      const oldLoan = change.before.data();

      // Si el préstamo fue completado y la herramienta está limpia
      if (
        oldLoan.status === 'active' &&
        newLoan.status === 'returned' &&
        newLoan.isClean === true
      ) {
        const userId = newLoan.userId;

        // Actualizar usuario a "buen usuario"
        await db.collection('usuarios').doc(userId).update({
          goodUser: true,
          lastCleanReturn: new Date(),
          blockedUntil: null,
        });

        // Registrar en logs
        await db.collection('logs').add({
          action: 'USER_UNLOCKED_CLEAN_RETURN',
          userId: userId,
          loanId: context.params.loanId,
          toolName: newLoan.toolName,
          timestamp: new Date(),
        });

        console.log(`✅ Usuario ${userId} desbloqueado por devolución limpia`);
      }

      // Si la herramienta tiene daño
      if (
        oldLoan.status === 'active' &&
        newLoan.status === 'returned' &&
        newLoan.isClean === false
      ) {
        const toolId = newLoan.toolId;

        // Marcar herramienta como dañada
        await db.collection('herramientas').doc(toolId).update({
          status: 'damaged',
          damageNotes: newLoan.notes,
          damagedAt: new Date(),
          damagedBy: newLoan.returnedBy,
        });

        // Registrar en logs
        await db.collection('logs').add({
          action: 'TOOL_MARKED_DAMAGED',
          toolId: toolId,
          userId: newLoan.userId,
          damageNotes: newLoan.notes,
          timestamp: new Date(),
        });

        console.log(`⚠️ Herramienta ${toolId} marcada como dañada`);
      }

      return null;
    } catch (error) {
      console.error('❌ Error en unlockUserOnCleanReturn:', error);
      throw error;
    }
  });

/**
 * FUNCIÓN 4: Generar reportes diarios
 * Se ejecuta a las 11 PM
 */
exports.generateDailyReport = functions.pubsub
  .schedule('0 23 * * *')
  .timeZone('America/Bogota')
  .onRun(async (context) => {
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      // Contar transacciones del día
      const todaySalidas = await db
        .collection('prestamos')
        .where('createdAt', '>=', today)
        .where('status', '==', 'active')
        .get();

      const todayDevoluciones = await db
        .collection('prestamos')
        .where('returnedAt', '>=', today)
        .where('status', '==', 'returned')
        .get();

      const report = {
        date: today,
        salidas: todaySalidas.size,
        devoluciones: todayDevoluciones.size,
        atrasadas: await db
          .collection('prestamos')
          .where('status', '==', 'overdue')
          .get()
          .then((q) => q.size),
        dañadas: await db
          .collection('herramientas')
          .where('status', '==', 'damaged')
          .get()
          .then((q) => q.size),
      };

      // Guardar reporte
      await db.collection('reports').doc(today.toISOString().split('T')[0]).set(report);

      console.log('✅ Reporte diario generado:', report);
      return null;
    } catch (error) {
      console.error('❌ Error en generateDailyReport:', error);
      throw error;
    }
  });

/**
 * FUNCIÓN 5: Limpiar datos antiguos (>90 días)
 * Se ejecuta cada mes
 */
exports.cleanupOldData = functions.pubsub
  .schedule('0 0 1 * *')
  .timeZone('America/Bogota')
  .onRun(async (context) => {
    try {
      const threemonthsAgo = new Date();
      threemonthsAgo.setDate(threemonthsAgo.getDate() - 90);

      // Archivar log antiguos
      const oldLogs = await db
        .collection('logs')
        .where('timestamp', '<', threemonthsAgo)
        .get();

      if (!oldLogs.empty) {
        // Aquí iría guardar en archivo o base de datos de archivo
        const batch = db.batch();
        oldLogs.forEach((doc) => {
          batch.delete(doc.ref);
        });
        await batch.commit();

        console.log(`✅ ${oldLogs.size} logs antiguos limpiados`);
      }

      return null;
    } catch (error) {
      console.error('❌ Error en cleanupOldData:', error);
      throw error;
    }
  });

/**
 * FUNCIÓN 6: Integración con WhatsApp (Twilio)
 * Se llama cuando se necesita enviar notificación
 */
async function sendWhatsAppNotification(phoneNumber, message) {
  const twilio = require('twilio');
  const client = twilio(
    functions.config().twilio.account_sid,
    functions.config().twilio.auth_token
  );

  try {
    await client.messages.create({
      from: 'whatsapp:' + functions.config().twilio.whatsapp_from,
      to: 'whatsapp:' + phoneNumber,
      body: message,
    });

    console.log(`✅ WhatsApp enviado a ${phoneNumber}`);
  } catch (error) {
    console.error('❌ Error enviando WhatsApp:', error);
  }
}

/**
 * FUNCIÓN 7: Integración con Email (SendGrid)
 * Se llama cuando se necesita enviar email
 */
async function sendEmailNotification(email, subject, message) {
  const sgMail = require('@sendgrid/mail');
  sgMail.setApiKey(functions.config().sendgrid.api_key);

  try {
    await sgMail.send({
      to: email,
      from: functions.config().sendgrid.from_email,
      subject: subject,
      html: message,
    });

    console.log(`✅ Email enviado a ${email}`);
  } catch (error) {
    console.error('❌ Error enviando email:', error);
  }
}

module.exports = {
  checkOverdueLoans: exports.checkOverdueLoans,
  blockUserByMora: exports.blockUserByMora,
  unlockUserOnCleanReturn: exports.unlockUserOnCleanReturn,
  generateDailyReport: exports.generateDailyReport,
  cleanupOldData: exports.cleanupOldData,
};
