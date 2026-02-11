# Design Guidelines: HR & Accounting Data App with Time & Attendance Management

## Design Approach

**Selected Framework**: Enterprise Productivity Design System (Fluent Design + Carbon Design hybrid)

**Rationale**: This is a data-intensive enterprise application requiring clarity, efficiency, and professional polish. The design prioritizes information hierarchy, scannable data tables, streamlined workflows, and consistent interaction patterns for daily HR operations.

**Key Design Principles**:
- Data clarity over decoration
- Efficient task completion workflows
- Professional, trustworthy aesthetic
- Scalable component architecture
- Accessible information hierarchy

---

## Typography System

**Font Stack**: 
- Primary: 'Inter' (Google Fonts) - exceptional readability for data-dense interfaces
- Monospace: 'JetBrains Mono' (Google Fonts) - for employee IDs, timestamps, numerical data

**Hierarchy**:
- Page Titles: text-3xl font-semibold (30px)
- Section Headers: text-xl font-semibold (20px)
- Card Titles: text-lg font-medium (18px)
- Body Text: text-base font-normal (16px)
- Table Headers: text-sm font-semibold uppercase tracking-wide (14px)
- Table Data: text-sm font-normal (14px)
- Labels/Captions: text-xs font-medium uppercase tracking-wide (12px)
- Timestamps/Metadata: text-xs font-mono (12px)

---

## Layout System

**Spacing Primitives**: Use Tailwind units of **2, 4, 6, 8, 12, 16** for consistent rhythm
- Component padding: p-4, p-6, p-8
- Section margins: mb-6, mb-8, mb-12
- Grid gaps: gap-4, gap-6
- Card spacing: p-6 for content, p-4 for compact cards

**Grid Structure**:
- Dashboard: 12-column grid (grid-cols-12)
- Main content area: max-w-7xl mx-auto
- Sidebar navigation: Fixed 240px width (w-60)
- Data tables: Full width with horizontal scroll on overflow

**Container Strategy**:
- Application shell: Full viewport with fixed sidebar + scrollable main content
- Content sections: px-6 py-8 for desktop, px-4 py-6 for mobile
- Cards and panels: rounded-lg with consistent padding

---

## Component Library

### Navigation & Layout Components

**Sidebar Navigation**:
- Fixed left sidebar (240px width)
- Logo/branding at top (h-16 with p-4)
- Navigation items with icons (Heroicons) + labels
- Active state: Enhanced background with left border accent
- Collapsible sections for: Dashboard, Employees, Attendance, Reports, Integrations, Settings
- Bottom section for user profile + logout

**Top Bar**:
- Fixed header (h-16) spanning main content area
- Breadcrumb navigation (left)
- Global search bar (center, max-w-md)
- Notification bell + user avatar (right)
- Real-time connection status indicator for ZKTeco device

**Dashboard Cards**:
- Stats cards: 3-4 column grid (grid-cols-1 md:grid-cols-2 lg:grid-cols-4)
- Each card: Icon (top-left), label, large metric, trend indicator with percentage
- Minimum height: h-32
- Quick action buttons at card bottom

### Data Display Components

**Employee Data Table**:
- Sticky header with sortable columns
- Row actions (edit, view, delete) with icon buttons on hover
- Alternating row backgrounds for scannability
- Employee photo thumbnail (w-10 h-10 rounded-full)
- Status badges (Active/Inactive/On Leave) with rounded-full pills
- Pagination controls at bottom (showing "1-50 of 234 employees")
- Column resizing capability
- Bulk action checkbox column (left-most)

**Attendance Records Table**:
- Time-based layout with columns: Employee, Photo, Clock In, Clock Out, Duration, Biometric Status, Actions
- Biometric status badges: Success (green), Failed (red), Manual Entry (amber)
- Date filter toolbar above table (date range picker, employee filter dropdown, export button)
- Real-time indicator for today's active sessions
- Duration calculation display in HH:MM format

**Time Clock Interface**:
- Large employee photo preview (w-48 h-48 rounded-lg)
- Employee name and ID (centered, text-2xl)
- Current time display (text-6xl font-mono, updating every second)
- Clock In/Out button (large, w-full max-w-xs, h-16)
- Last action timestamp below button
- Biometric device connection status indicator

### Form Components

**Employee Management Form**:
- Two-column layout for desktop (grid-cols-2 gap-6)
- Sections: Personal Info, Employment Details, Access Control, Biometric Data
- Photo upload with preview (circular crop, 200x200px)
- Department/Position dropdowns with search
- Notification opt-in toggle with last sent timestamp (if available)
- Form actions: Save, Cancel (all right-aligned)

**Date Range Pickers**:
- Calendar dropdown with preset ranges (Today, This Week, This Month, Custom)
- Clear visual selection state
- Apply/Cancel buttons at bottom

### Reporting Components

**Report Dashboard**:
- Filter panel (left side or collapsible top): Date range, Department, Employee, Report type
- Chart area (2/3 width): Bar charts for daily attendance, line charts for trends
- Summary statistics cards (right sidebar): Total hours, Average duration, Late arrivals, Early departures
- Export options: PDF, Excel, CSV

**Charts & Visualizations**:
- Bar charts for attendance comparison (department/employee)
- Line charts for attendance trends over time
- Donut chart for attendance status breakdown (Present/Absent/Late/Leave)
- Heatmap calendar for monthly overview
- Chart legends positioned top-right or bottom-center
- Tooltips on hover with detailed data

### Integration Status Components

**WhatsApp Integration Panel**:
- Connection status card (Connected/Disconnected with green/red indicator)
- Last notification timestamp
- Test message button (primary action)
- Auto-notify toggle switch
- Delivery log table (scrollable, max-h-64): Timestamp, Recipient, Status, Template
- Configuration link to settings

**Biometric Device Monitor**:
- Device connection status (Online/Offline with pulsing indicator)
* Device info: Model, IP address, firmware version
- Real-time attendance feed (last 10 entries, auto-updating)
- Manual sync trigger button
- Device settings link

### Modal & Overlay Components

**Confirmation Dialogs**:
- Centered modal (max-w-md)
- Clear heading, descriptive message
- Icon representation (warning/info/success)
- Action buttons (Confirm + Cancel, right-aligned)

**Detail Views (Slide-overs)**:
- Right-side slide-over panel (w-96)
- Employee details, attendance history, device logs
- Close button (top-right)
- Scrollable content area
- Action buttons at bottom

---

## Icon System

**Library**: Heroicons (outline for navigation, solid for actions)

**Key Icons**:
- Dashboard: chart-bar
- Employees: users
- Attendance: clock
- Reports: document-report
- Integrations: plug
- Settings: cog
- Clock In/Out: fingerprint
- Export: download
- Sync: arrow-path
- Edit: pencil
- Delete: trash
- Search: magnifying-glass
- Filter: funnel
- Notifications: bell

---

## Responsive Strategy

**Breakpoints**:
- Mobile: Stacked layout, hidden sidebar (hamburger menu)
- Tablet (md): Two-column forms, visible sidebar
- Desktop (lg+): Full multi-column dashboard, expanded data tables

**Mobile Adaptations**:
- Sidebar converts to slide-out drawer
- Data tables show priority columns only with expandable rows
- Stats cards stack vertically
- Forms become single-column
- Charts resize/simplify for smaller screens

---

## Animation Guidelines

**Minimal, Purposeful Motion**:
- Page transitions: Fade-in (200ms)
- Modal/drawer entry: Slide-in (250ms) with backdrop fade
- Loading states: Skeleton screens (no spinners) for tables
- Success notifications: Slide-down from top (300ms), auto-dismiss after 3s
- Real-time updates: Subtle highlight flash on new attendance entries (500ms fade-out)

**No animations for**: Data table sorting, hover states, static page elements

---

## Images

**Hero Section**: Not applicable (enterprise dashboard application)

**Employee Photos**:
- Profile pages: Large circular photo (w-32 h-32)
- Tables: Small thumbnail (w-10 h-10 rounded-full)
- Clock interface: Large preview (w-48 h-48 rounded-lg)
- Upload placeholder: Icon representation with dashed border

**Empty States**:
- No employees: Illustration of people icons + "Add your first employee" CTA
- No attendance records: Calendar icon + "No attendance data for selected period"
- Device disconnected: Device icon + "Connect your biometric device to begin tracking"

---

## Accessibility Features

**Form Inputs**: Consistent labels (text-sm font-medium mb-2), help text below (text-xs), error states with red border + icon + message

**Focus States**: Visible focus rings (ring-2 ring-offset-2) on all interactive elements

**Color Independence**: Status communicated via icons + text, not color alone

**Keyboard Navigation**: Full tab order support, Escape to close modals, Enter to submit forms

---

This design system creates a professional, data-focused enterprise application with excellent usability for daily HR and attendance management workflows while seamlessly integrating biometric hardware and cloud CRM systems.
