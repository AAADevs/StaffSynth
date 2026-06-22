// src/services/email.service.ts
import nodemailer from 'nodemailer';

export const sendInviteEmail = async (newUser:any, invite:any) => {
  const transporter = nodemailer.createTransport({
    service: 'gmail', // or use host/port for SMTP
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASSWORD }
  });

   const mailOptions = {
    from: `"StaffSynth" <${process.env.EMAIL_USER}>`,
    to: newUser.email,
    subject: "You've been invited to StaffSynth",
    html: `
      <h1>Welcome, ${newUser.firstName}!</h1>
      <p>You have been added to your company workspace. Click the link below to set your password and get started:</p>
      <a href="${invite.setupUrl}" style="padding: 10px 20px; background-color: #7c3aed; color: white; text-decoration: none; border-radius: 5px;">
        Accept Invitation
      </a>
      <br />
      <p>This link expires in 48 hours.</p>
    `,
  };

 await transporter.sendMail(mailOptions);
};
