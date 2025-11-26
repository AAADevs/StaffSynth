# StaffSynth

## Overview
StaffSynth is a professional HR and Accounting Data Application designed for comprehensive Time and Attendance Management. It integrates with biometric devices (such as ZKTeco terminals) for automatic attendance capture and Bitrix24 CRM for employee data synchronization, providing a complete solution for HR and payroll needs. The project aims to streamline attendance tracking, payroll processing, and employee management within organizations.

## User Preferences
- Enterprise-focused design with data clarity priority
- Professional color palette suitable for HR applications
- Comprehensive data tables with filtering and search
- Real-time status indicators for integrations
- Detailed sync logs for audit trails

## System Architecture
The application uses a modern tech stack with a clear separation of concerns.

### Tech Stack
- **Frontend**: React + TypeScript, Wouter (routing), TanStack Query (data fetching)
- **Backend**: Express.js, Node.js
- **Database**: PostgreSQL with Drizzle ORM
- **UI Framework**: Tailwind CSS + Shadcn UI components
- **Charts**: Recharts for data visualization

### UI/UX Decisions
The design system follows enterprise productivity patterns, featuring:
- A professional color scheme (blue primary, clean grays)
- Inter font family for readability and JetBrains Mono for code/data
- Consistent spacing (4, 6, 8, 12, 16px units)
- Dark mode support
- Accessible contrast ratios
- Responsive layouts for all screen sizes

### Core Features
- **Authentication**: Secure login via Crossway Consulting Auth (Google, GitHub, email/password) with role-based access.
- **Subscription System**: 3-day free trial with $5/month paid plan. Trial automatically created on signup. Login blocked after trial expiry with clear error messages. Simple upgrade flow without external payment processing.
- **Dashboard**: Real-time attendance overview, statistics, and subscription status with days remaining counter.
- **Employee Management**: CRUD operations for employee records, including payroll and shift assignments.
- **Attendance Tracking**: Records via biometric devices, manual entry, and bulk calendar management. Supports multi-currency and detailed payroll components.
- **Shift Management**: Configuration of work schedules and employee shift assignments.
- **Payroll Management**: Hours-based salary calculation, overtime tracking, and progressive tax calculations, supporting multiple currencies (USD, PKR, AED, EUR) and salary components (basic, medical, transportation allowances).
- **Reports & Analytics**: Comprehensive charts and real-time data visualization.
- **Confirmation System**: All critical database mutations require explicit user confirmation via a reusable `ConfirmDialog` component.

### System Design Choices
- **Database Schema**: Structured around `users`, `employees`, `departments`, `shifts`, `attendance_records`, `payroll_records`, `sync_logs`, `device_status`, and `subscriptions` tables.
- **Authentication Flow**: Utilizes Crossway Consulting Auth for secure sign-in and session management, linking application users to employee records.
- **Subscription Management**: 
  - Trial subscriptions automatically created on user signup (3-day duration)
  - Subscription status checked during signin to block access after expiry
  - Simple upgrade flow from trial to paid plan ($5/month, 30-day renewal)
  - Subscription status displayed in dashboard with real-time countdown
  - No external payment processing - manual upgrade system for simplicity
- **Project Structure**: Organized into `client/` (frontend), `server/` (backend), and `shared/` (schemas and types) for maintainability.

## External Dependencies
- **Biometric Devices (e.g. ZKTeco)**: Integrated for real-time attendance data fetching via UDP protocol, including smart retry mechanisms, diagnostics, and manual user/attendance management.
- **Bitrix24 CRM**: Integrates via webhooks for employee data synchronization (automatic and manual) and tracks sync history.
- **Crossway Consulting Auth**: Used for secure user authentication across multiple providers.
- **PostgreSQL**: Primary database for all application data.

