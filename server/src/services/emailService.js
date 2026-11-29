import nodemailer from "nodemailer";
import {
  generateBookingConfirmedEmail,
  generateBookingPendingEmail,
  generateAppointmentCancelledEmail,
  generateAppointmentRescheduledEmail,
  generateAppointmentApprovedEmail,
  generateAppointmentRejectedEmail,
  generateDoctorNewAppointmentEmail,
  generateDoctorRescheduleEmail,
  generateDoctorCancellationEmail,
  generateDoctorApprovalEmail,
  generateAdminPendingBookingEmail,
  generateAdminRescheduleEmail,
  generateAdminCancellationEmail,
} from "./emailTemplates.js";

/**
 * Creates a robust, reusable email service for MEDISLOT transactional notifications.
 *
 * @param {object} options
 * @param {object} [options.env] - Environment configuration object with SMTP settings
 * @param {object} [options.transport] - Optional pre-configured nodemailer transport (for tests)
 */
export function createEmailService({ env = {}, transport = null } = {}) {
  const isConfigured = Boolean(
    transport || (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS),
  );

  const senderName = env.SMTP_FROM_NAME || env.smtpFromName || "Medislot";
  const senderEmail = env.SMTP_FROM || env.smtpFrom || "akashprabhu0302@gmail.com";
  const defaultFrom = `"${senderName}" <${senderEmail}>`;

  let mailer = transport;
  if (!mailer && isConfigured) {
    const port = Number(env.SMTP_PORT) || 587;
    mailer = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
    });
  }

  /**
   * Internal helper to dispatch mail safely without throwing.
   */
  async function dispatch({ to, subject, html, text, reference }) {
    if (!isConfigured || !mailer) {
      console.log(
        `[EmailService] SMTP not configured; skipping email delivery for #${reference || "unknown"}`,
      );
      return { sent: false, skipped: true, reason: "SMTP_NOT_CONFIGURED" };
    }

    if (!to || typeof to !== "string" || !to.includes("@")) {
      console.warn(
        `[EmailService] Invalid or missing recipient email for #${reference || "unknown"}; skipping.`,
      );
      return { sent: false, skipped: true, reason: "INVALID_RECIPIENT" };
    }

    try {
      const info = await mailer.sendMail({
        from: defaultFrom,
        to: to.trim().toLowerCase(),
        subject,
        html,
        text,
      });

      console.log(
        `[EmailService] Email successfully sent for #${reference || "unknown"} to ${to} (id: ${info.messageId || "ok"})`,
      );
      return { sent: true, messageId: info.messageId };
    } catch (error) {
      // Log sanitized error message without credentials or sensitive payload
      console.error(
        `[EmailService] Delivery failure for #${reference || "unknown"}: ${error.message || error}`,
      );
      return { sent: false, error: error.message || "DELIVERY_ERROR" };
    }
  }

  return {
    isConfigured,

    /**
     * Send booking confirmation (or pending approval receipt) to patient.
     */
    async sendBookingConfirmation(payload) {
      const isPending = payload.status === "pending";
      const template = isPending
        ? generateBookingPendingEmail(payload)
        : generateBookingConfirmedEmail(payload);

      return dispatch({
        to: payload.recipientEmail,
        subject: template.subject,
        html: template.html,
        text: template.text,
        reference: payload.bookingReference,
      });
    },

    /**
     * Send appointment cancellation notice to patient.
     */
    async sendCancellationNotification(payload) {
      const template = generateAppointmentCancelledEmail(payload);
      return dispatch({
        to: payload.recipientEmail,
        subject: template.subject,
        html: template.html,
        text: template.text,
        reference: payload.bookingReference,
      });
    },

    /**
     * Send appointment rescheduling notice to patient.
     */
    async sendRescheduleNotification(payload) {
      const template = generateAppointmentRescheduledEmail(payload);
      return dispatch({
        to: payload.recipientEmail,
        subject: template.subject,
        html: template.html,
        text: template.text,
        reference: payload.bookingReference,
      });
    },

    /**
     * Send appointment approval confirmation to patient.
     */
    async sendApprovalNotification(payload) {
      const template = generateAppointmentApprovedEmail(payload);
      return dispatch({
        to: payload.recipientEmail,
        subject: template.subject,
        html: template.html,
        text: template.text,
        reference: payload.bookingReference,
      });
    },

    /**
     * Send appointment rejection notice to patient.
     */
    async sendRejectionNotification(payload) {
      const template = generateAppointmentRejectedEmail(payload);
      return dispatch({
        to: payload.recipientEmail,
        subject: template.subject,
        html: template.html,
        text: template.text,
        reference: payload.bookingReference,
      });
    },

    /**
     * Send new appointment notification to assigned doctor.
     */
    async sendDoctorNewAppointmentNotification(payload) {
      const template = generateDoctorNewAppointmentEmail(payload);
      return dispatch({
        to: payload.recipientEmail,
        subject: template.subject,
        html: template.html,
        text: template.text,
        reference: payload.bookingReference,
      });
    },

    /**
     * Send schedule update notice to assigned doctor.
     */
    async sendDoctorRescheduleNotification(payload) {
      const template = generateDoctorRescheduleEmail(payload);
      return dispatch({
        to: payload.recipientEmail,
        subject: template.subject,
        html: template.html,
        text: template.text,
        reference: payload.bookingReference,
      });
    },

    /**
     * Send appointment cancellation notice to assigned doctor.
     */
    async sendDoctorCancellationNotification(payload) {
      const template = generateDoctorCancellationEmail(payload);
      return dispatch({
        to: payload.recipientEmail,
        subject: template.subject,
        html: template.html,
        text: template.text,
        reference: payload.bookingReference,
      });
    },

    /**
     * Send appointment confirmation notice to assigned doctor.
     */
    async sendDoctorApprovalNotification(payload) {
      const template = generateDoctorApprovalEmail(payload);
      return dispatch({
        to: payload.recipientEmail,
        subject: template.subject,
        html: template.html,
        text: template.text,
        reference: payload.bookingReference,
      });
    },

    /**
     * Send action-required pending booking alert to clinic administrator(s).
     */
    async sendAdminPendingBookingNotification(payload) {
      const template = generateAdminPendingBookingEmail(payload);
      return dispatch({
        to: payload.recipientEmail,
        subject: template.subject,
        html: template.html,
        text: template.text,
        reference: payload.bookingReference,
      });
    },

    /**
     * Send schedule update notice to clinic administrator(s).
     */
    async sendAdminRescheduleNotification(payload) {
      const template = generateAdminRescheduleEmail(payload);
      return dispatch({
        to: payload.recipientEmail,
        subject: template.subject,
        html: template.html,
        text: template.text,
        reference: payload.bookingReference,
      });
    },

    /**
     * Send cancellation notice to clinic administrator(s).
     */
    async sendAdminCancellationNotification(payload) {
      const template = generateAdminCancellationEmail(payload);
      return dispatch({
        to: payload.recipientEmail,
        subject: template.subject,
        html: template.html,
        text: template.text,
        reference: payload.bookingReference,
      });
    },
  };
}
